import { createClient } from '@supabase/supabase-js';

let supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Auto-fix: If the user only provided the project ID, turn it into a full URL
if (supabaseUrl && !supabaseUrl.startsWith('http')) {
  console.log('Detected project ID instead of URL, auto-fixing...');
  supabaseUrl = `https://${supabaseUrl}.supabase.co`;
}

console.log('Initializing Supabase with URL:', supabaseUrl ? `${supabaseUrl.substring(0, 15)}...` : 'MISSING');

if (!supabaseUrl || supabaseUrl.includes('your-project-id') || !supabaseAnonKey || supabaseAnonKey === 'your-anon-key') {
  console.error('CRITICAL: Supabase credentials are missing or using placeholders! Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Settings > Secrets.');
}

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder',
  {
    auth: {
      storageKey: 'opencare-auth',
      storage: window.localStorage,
      persistSession: true,
      detectSessionInUrl: true,
      autoRefreshToken: true,
    }
  }
);
