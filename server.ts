import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import Stripe from 'stripe';
import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ── Stripe ────────────────────────────────────────────────────────────────────
// SDK v22 bundles its own API version (2026-03-25.dahlia). Do NOT pass a custom
// apiVersion — it will be rejected if it doesn't match the SDK's type list.
const stripeSecretKey = process.env.STRIPE_SECRET_KEY || '';
console.log(
  '[Stripe] Initializing — secret key:',
  stripeSecretKey.startsWith('sk_') ? `present (${stripeSecretKey.slice(0, 8)}…)` : 'MISSING'
);
const stripe = new Stripe(stripeSecretKey);

// ── Supabase Admin (service role — bypasses RLS) ──────────────────────────────
const supabaseAdmin = createClient(
  process.env.VITE_SUPABASE_URL || '',
  process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  { auth: { autoRefreshToken: false, persistSession: false } }
);

// ── Auth helper ───────────────────────────────────────────────────────────────
async function requireAuth(
  req: express.Request,
  res: express.Response
): Promise<{ id: string; email?: string } | null> {
  const token = req.headers.authorization?.replace('Bearer ', '').trim();
  if (!token) { res.status(401).json({ error: 'Unauthorized — missing token' }); return null; }
  const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) { res.status(401).json({ error: 'Unauthorized — invalid token' }); return null; }
  return user;
}

// ── Helper: get provider + available unlinked pending payments ────────────────
async function getProviderAndAvailable(userId: string) {
  const { data: provider } = await supabaseAdmin
    .from('provider_profiles')
    .select('id, stripe_account_id, stripe_payouts_enabled, stripe_charges_enabled, stripe_onboarding_complete')
    .eq('user_id', userId)
    .single();

  if (!provider) return { provider: null, pendingPayments: [], totalAvailable: 0 };

  const { data: pendingPayments } = await supabaseAdmin
    .from('payments')
    .select('id, provider_payout')
    .eq('provider_id', provider.id)
    .eq('status', 'pending')
    .is('payout_request_id', null); // only unlinked (not already in a request)

  const totalAvailable = (pendingPayments || []).reduce(
    (s, p) => s + (p.provider_payout || 0), 0
  );

  return { provider, pendingPayments: pendingPayments || [], totalAvailable };
}

async function startServer() {
  const app = express();
  const PORT = 3007;

  // ── Stripe Webhook (raw body — must be before express.json()) ────────────────
  app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    const sig = req.headers['stripe-signature'];
    const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

    let event: Stripe.Event;
    try {
      if (!sig || !endpointSecret) throw new Error('Missing webhook signature or STRIPE_WEBHOOK_SECRET');
      event = stripe.webhooks.constructEvent(req.body, sig as string, endpointSecret);
    } catch (err: any) {
      console.error(`[Webhook] Signature error: ${err.message}`);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    try {
      switch (event.type) {

        // ── Stripe Checkout completed (patient card payment) ──────────────────
        case 'checkout.session.completed': {
          const session = event.data.object as Stripe.Checkout.Session;
          const paymentId   = session.metadata?.paymentId;
          const appointmentId = session.metadata?.appointmentId;
          if (!paymentId) { console.warn('[Webhook] checkout.session.completed: no paymentId'); break; }

          const gross         = (session.amount_total ?? 0) / 100;
          const stripeFee     = parseFloat((gross * 0.029 + 0.30).toFixed(2));
          const platformFee   = parseFloat((gross * 0.19).toFixed(2));
          const providerPayout = parseFloat((gross - platformFee).toFixed(2));

          const { error } = await supabaseAdmin.from('payments').update({
            stripe_payment_intent_id: session.payment_intent as string ?? null,
            stripe_fee: stripeFee,
            platform_fee: platformFee,
            provider_payout: providerPayout,
            // status stays 'pending' — means received from patient, not yet paid out to provider
          }).eq('id', paymentId);

          if (error) console.error('[Webhook] checkout.session.completed update failed:', error);
          else console.log(`[Webhook] Checkout complete: $${gross} → payment ${paymentId} (apt ${appointmentId})`);
          break;
        }

        // ── Patient payment succeeded ─────────────────────────────────────────
        case 'payment_intent.succeeded': {
          const pi = event.data.object as Stripe.PaymentIntent;
          const appointmentId = pi.metadata?.appointmentId;
          if (!appointmentId) { console.warn('[Webhook] payment_intent.succeeded: no appointmentId'); break; }

          const { data: existing } = await supabaseAdmin
            .from('payments').select('id').eq('stripe_payment_intent_id', pi.id).maybeSingle();
          if (existing) { console.log(`[Webhook] Payment for ${pi.id} already recorded`); break; }

          const { data: appt } = await supabaseAdmin
            .from('appointments').select('patient_id, provider_id').eq('id', appointmentId).single();
          if (!appt) { console.error(`[Webhook] Appointment ${appointmentId} not found`); break; }

          // Internal fee breakdown — never surfaced to providers
          const gross      = pi.amount / 100;
          const stripeFee  = parseFloat((gross * 0.029 + 0.30).toFixed(2));
          const platformFee = parseFloat((gross * 0.19).toFixed(2));
          const providerPayout = parseFloat((gross - platformFee).toFixed(2));

          const { error } = await supabaseAdmin.from('payments').insert({
            appointment_id: appointmentId,
            patient_id: appt.patient_id,
            provider_id: appt.provider_id,
            gross_amount: gross,
            stripe_fee: stripeFee,
            platform_fee: platformFee,
            provider_payout: providerPayout,
            stripe_payment_intent_id: pi.id,
            status: 'pending',
          });

          if (error) console.error('[Webhook] Insert payment failed:', error);
          else console.log(`[Webhook] Payment recorded: $${gross} gross → $${providerPayout} to provider`);
          break;
        }

        // ── Stripe Connect account updated ────────────────────────────────────
        case 'account.updated': {
          const account = event.data.object as Stripe.Account;
          const providerId = account.metadata?.providerId;
          if (!providerId) { console.warn('[Webhook] account.updated: no providerId'); break; }

          const { error } = await supabaseAdmin
            .from('provider_profiles')
            .update({
              stripe_account_id: account.id,
              stripe_payouts_enabled: account.payouts_enabled ?? false,
              stripe_charges_enabled: account.charges_enabled ?? false,
              stripe_onboarding_complete: (account.details_submitted ?? false),
            })
            .eq('id', providerId);

          if (error) console.error('[Webhook] Update provider Stripe status failed:', error);
          else console.log(`[Webhook] Provider ${providerId}: payouts=${account.payouts_enabled}, charges=${account.charges_enabled}`);
          break;
        }

        default:
          console.log(`[Webhook] Unhandled event: ${event.type}`);
      }
    } catch (err: any) {
      console.error('[Webhook] Handler error:', err);
    }

    res.json({ received: true });
  });

  app.use(express.json());

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

  // ── Create PaymentIntent (patient booking) ────────────────────────────────
  app.post('/api/stripe/create-payment-intent', async (req, res) => {
    const { amount, appointmentId } = req.body;
    try {
      const pi = await stripe.paymentIntents.create({
        amount: Math.round(amount * 100),
        currency: 'cad',
        automatic_payment_methods: { enabled: true },
        metadata: { appointmentId },
      });
      res.json({ clientSecret: pi.client_secret });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ── Stripe Connect: create / resume Express onboarding ────────────────────
  app.post('/api/stripe/create-connect-account', async (req, res) => {
    const { email, providerId, existingAccountId } = req.body;

    console.log('[Connect] Start — providerId:', providerId, '| email:', email, '| existing:', existingAccountId || 'none');
    console.log('[Connect] Secret key:', stripeSecretKey.startsWith('sk_') ? `present (${stripeSecretKey.slice(0, 8)}…)` : 'MISSING');
    console.log('[Connect] APP_URL:', process.env.APP_URL || 'NOT SET');

    try {
      if (!stripeSecretKey.startsWith('sk_')) throw new Error('STRIPE_SECRET_KEY not configured');

      let accountId: string = existingAccountId;

      if (!accountId) {
        console.log('[Connect] Creating new Stripe Express account...');
        const account = await stripe.accounts.create({
          type: 'express',
          email,
          capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
          metadata: { providerId },
        });
        accountId = account.id;
        console.log(`[Connect] Account created: ${accountId} | charges=${account.charges_enabled} | payouts=${account.payouts_enabled}`);
      } else {
        console.log(`[Connect] Resuming existing account: ${accountId}`);
      }

      const returnUrl  = `${process.env.APP_URL}/provider/earnings?stripe_success=true`;
      const refreshUrl = `${process.env.APP_URL}/provider/earnings?stripe_refresh=true`;

      const link = await stripe.accountLinks.create({
        account: accountId,
        return_url: returnUrl,
        refresh_url: refreshUrl,
        type: 'account_onboarding',
      });

      console.log(`[Connect] Account link created: ${link.url.slice(0, 70)}…`);
      res.json({ url: link.url, accountId });
    } catch (err: any) {
      console.error('[Connect] Error:', err.message, err.type ? `(${err.type})` : '');
      res.status(400).json({ error: err.message });
    }
  });

  // ── Stripe Connect: sync live account status ──────────────────────────────
  app.get('/api/stripe/connect-status', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { data: provider } = await supabaseAdmin
      .from('provider_profiles').select('stripe_account_id').eq('user_id', user.id).single();

    if (!provider?.stripe_account_id) return res.json({ connected: false, payoutsEnabled: false });

    try {
      const account = await stripe.accounts.retrieve(provider.stripe_account_id);
      await supabaseAdmin.from('provider_profiles').update({
        stripe_payouts_enabled: account.payouts_enabled ?? false,
        stripe_charges_enabled: account.charges_enabled ?? false,
        stripe_onboarding_complete: account.details_submitted ?? false,
      }).eq('user_id', user.id);

      res.json({
        connected: true,
        payoutsEnabled: account.payouts_enabled,
        chargesEnabled: account.charges_enabled,
        onboardingComplete: account.details_submitted,
        accountId: account.id,
      });
    } catch (err: any) {
      console.error('[connect-status] Error:', err.message);
      res.json({ connected: false, payoutsEnabled: false, error: err.message });
    }
  });

  // ── Stripe Cash Out ───────────────────────────────────────────────────────
  // Creates a Stripe Transfer from platform → provider Express account.
  // Records in payout_requests. The DB trigger auto-completes linked payments.
  app.post('/api/stripe/payout', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { provider, pendingPayments, totalAvailable } = await getProviderAndAvailable(user.id);

    if (!provider) return res.status(404).json({ error: 'Provider profile not found' });
    if (!provider.stripe_account_id) return res.status(400).json({ error: 'Stripe account not connected. Please connect Stripe first.' });
    if (!provider.stripe_payouts_enabled) return res.status(400).json({ error: 'Stripe onboarding is not complete. Please finish account setup.' });
    if (totalAvailable < 1) return res.status(400).json({ error: `No available balance (minimum $1.00). Current: $${totalAvailable.toFixed(2)}` });

    // 1. Create payout_request record (status: processing)
    const { data: payoutReq, error: reqErr } = await supabaseAdmin
      .from('payout_requests')
      .insert({
        provider_id: provider.id,
        amount: totalAvailable,
        payout_method: 'stripe',
        payout_status: 'processing',
      })
      .select()
      .single();

    if (reqErr || !payoutReq) {
      console.error('[Payout/Stripe] Failed to create payout_request:', reqErr);
      return res.status(500).json({ error: 'Failed to initiate payout' });
    }

    // 2. Link pending payments to this request
    const paymentIds = pendingPayments.map(p => p.id);
    if (paymentIds.length > 0) {
      await supabaseAdmin.from('payments').update({ payout_request_id: payoutReq.id }).in('id', paymentIds);
    }

    // 3. Create Stripe Transfer
    try {
      const transfer = await stripe.transfers.create({
        amount: Math.round(totalAvailable * 100),
        currency: 'cad',
        destination: provider.stripe_account_id,
        metadata: { providerId: provider.id, payoutRequestId: payoutReq.id },
      });

      // 4. Mark payout_request paid → DB trigger marks payments completed
      await supabaseAdmin.from('payout_requests').update({
        payout_status: 'paid',
        stripe_transfer_id: transfer.id,
        payout_details: { stripe_transfer_id: transfer.id },
        processed_at: new Date().toISOString(),
      }).eq('id', payoutReq.id);

      console.log(`[Payout/Stripe] $${totalAvailable.toFixed(2)} CAD → ${provider.stripe_account_id} (${transfer.id})`);
      res.json({ success: true, amount: totalAvailable, transferId: transfer.id });
    } catch (err: any) {
      // Stripe failed — mark request failed → DB trigger unlinks payments
      await supabaseAdmin.from('payout_requests').update({ payout_status: 'failed' }).eq('id', payoutReq.id);
      console.error('[Payout/Stripe] Transfer error:', err.message);
      res.status(400).json({ error: err.message });
    }
  });

  // ── Manual Payout Request ─────────────────────────────────────────────────
  // Provider submits a manual payout request (Interac / Bank Transfer).
  // Admin reviews and marks paid via the admin dashboard.
  app.post('/api/payouts/manual', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { method, payoutDetails } = req.body;

    if (!['interac', 'bank_transfer'].includes(method)) {
      return res.status(400).json({ error: 'Invalid payout method. Must be interac or bank_transfer.' });
    }

    // Basic validation for required fields
    if (method === 'interac' && !payoutDetails?.interac_email) {
      return res.status(400).json({ error: 'Interac e-Transfer email is required.' });
    }
    if (method === 'bank_transfer' && (!payoutDetails?.bank_name || !payoutDetails?.transit_number)) {
      return res.status(400).json({ error: 'Bank name and transit number are required for bank transfer.' });
    }

    const { provider, pendingPayments, totalAvailable } = await getProviderAndAvailable(user.id);

    if (!provider) return res.status(404).json({ error: 'Provider profile not found' });
    if (totalAvailable < 1) return res.status(400).json({ error: `No available balance (minimum $1.00). Current: $${totalAvailable.toFixed(2)}` });

    // Create payout_request
    const { data: payoutReq, error: reqErr } = await supabaseAdmin
      .from('payout_requests')
      .insert({
        provider_id: provider.id,
        amount: totalAvailable,
        payout_method: method,
        payout_status: 'pending',
        payout_details: payoutDetails,
      })
      .select()
      .single();

    if (reqErr || !payoutReq) {
      console.error('[Payout/Manual] Failed to create payout_request:', reqErr);
      return res.status(500).json({ error: 'Failed to submit payout request' });
    }

    // Link pending payments to this request
    const paymentIds = pendingPayments.map(p => p.id);
    if (paymentIds.length > 0) {
      await supabaseAdmin.from('payments').update({ payout_request_id: payoutReq.id }).in('id', paymentIds);
    }

    console.log(`[Payout/Manual] ${method} request: $${totalAvailable.toFixed(2)} CAD by provider ${provider.id}`);
    res.json({ success: true, requestId: payoutReq.id, amount: totalAvailable });
  });

  // ── Patient: create Stripe Checkout Session ──────────────────────────────
  // Creates a Stripe Checkout Session for a pending patient payment.
  // On success Stripe fires checkout.session.completed which records the PI id.
  app.post('/api/payments/create-checkout-session', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { paymentId } = req.body;
    if (!paymentId) return res.status(400).json({ error: 'paymentId is required' });

    const { data: patient } = await supabaseAdmin
      .from('patient_profiles').select('id').eq('user_id', user.id).single();
    if (!patient) return res.status(404).json({ error: 'Patient profile not found' });

    const { data: payment } = await supabaseAdmin
      .from('payments')
      .select('id, patient_id, gross_amount, status, payment_method, appointment_id, appointments(id, provider_profiles(full_name))')
      .eq('id', paymentId)
      .single();

    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    if (payment.patient_id !== patient.id) return res.status(403).json({ error: 'Access denied' });
    if (payment.payment_method !== 'stripe') return res.status(400).json({ error: 'Not a Stripe payment' });
    if (payment.status !== 'pending') return res.status(400).json({ error: 'Payment is not in pending state' });

    const appBase = process.env.APP_URL || 'http://localhost:3007';
    const providerName = (payment.appointments as any)?.provider_profiles?.full_name ?? 'Provider';

    try {
      const session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        mode: 'payment',
        line_items: [{
          price_data: {
            currency: 'cad',
            product_data: { name: `Medical Consultation with ${providerName}` },
            unit_amount: Math.round(payment.gross_amount * 100),
          },
          quantity: 1,
        }],
        metadata: {
          paymentId: payment.id,
          appointmentId: payment.appointment_id ?? '',
        },
        success_url: `${appBase}/patient/payments?payment_success=true&payment_id=${payment.id}`,
        cancel_url:  `${appBase}/patient/payments?payment_cancelled=true`,
      });

      console.log(`[Checkout] Session created for payment ${paymentId}: ${session.url?.slice(0, 60)}…`);
      res.json({ checkoutUrl: session.url });
    } catch (err: any) {
      console.error('[Checkout] Session creation failed:', err.message);
      res.status(400).json({ error: err.message });
    }
  });

  // ── Patient: submit manual payment reference ─────────────────────────────
  // Allows the patient to record the reference number they used for an
  // Interac or bank transfer. Admin then verifies and marks status='completed'.
  // Only touches `transaction_reference` — status/amounts are never changed here.
  app.post('/api/payments/submit-reference', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;

    const { paymentId, transactionReference, proofUrl } = req.body;

    if (!paymentId || !transactionReference?.trim()) {
      return res.status(400).json({ error: 'paymentId and transactionReference are required' });
    }

    // Resolve the patient profile id
    const { data: patient } = await supabaseAdmin
      .from('patient_profiles').select('id').eq('user_id', user.id).single();
    if (!patient) return res.status(404).json({ error: 'Patient profile not found' });

    // Fetch payment and verify ownership + method
    const { data: payment } = await supabaseAdmin
      .from('payments')
      .select('id, patient_id, payment_method, status')
      .eq('id', paymentId)
      .single();

    if (!payment) return res.status(404).json({ error: 'Payment not found' });
    if (payment.patient_id !== patient.id) return res.status(403).json({ error: 'Access denied' });
    if (payment.payment_method !== 'manual') return res.status(400).json({ error: 'Only manual payments accept a reference' });

    const updatePayload: Record<string, string> = {
      transaction_reference: transactionReference.trim(),
    };
    if (proofUrl && typeof proofUrl === 'string') {
      updatePayload.proof_url = proofUrl;
    }

    const { error } = await supabaseAdmin
      .from('payments')
      .update(updatePayload)
      .eq('id', paymentId);

    if (error) {
      console.error('[submit-reference] DB error:', error);
      return res.status(500).json({ error: 'Failed to save reference' });
    }

    console.log(`[submit-reference] Payment ${paymentId}: reference saved by patient ${user.id}`);
    res.json({ success: true });
  });

  // ── Daily.co: create video room ───────────────────────────────────────────
  app.post('/api/daily/create-room', async (req, res) => {
    const { appointmentId } = req.body;
    try {
      if (!process.env.DAILY_API_KEY) throw new Error('DAILY_API_KEY is not configured');

      const roomRes = await fetch('https://api.daily.co/v1/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DAILY_API_KEY}` },
        body: JSON.stringify({
          name: `appointment-${appointmentId}-${Math.random().toString(36).substring(7)}`,
          privacy: 'private',
          properties: { enable_chat: true, start_video_off: false, start_audio_off: false, exp: Math.floor(Date.now() / 1000) + 3600 },
        }),
      });
      const room = await roomRes.json();

      const makeToken = (isOwner: boolean, name: string) =>
        fetch('https://api.daily.co/v1/meeting-tokens', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.DAILY_API_KEY}` },
          body: JSON.stringify({ properties: { room_name: room.name, is_owner: isOwner, user_name: name } }),
        }).then(r => r.json());

      const [pt, pvt] = await Promise.all([makeToken(false, 'Patient'), makeToken(true, 'Provider')]);
      res.json({ url: room.url, patientToken: pt.token, providerToken: pvt.token });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // ── Vite dev / static serving ─────────────────────────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
  }

  app.listen(PORT, '0.0.0.0', () => console.log(`Server running on http://localhost:${PORT}`));
}

startServer();
