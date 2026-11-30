import { createClient } from "@supabase/supabase-js";

// Publishable key — предназначен для использования в браузере.
// Доступ к данным ограничивается политиками RLS в Supabase.
const SUPABASE_URL = "https://tqpbemeafcuoihgojdwq.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_jOB3_mhIv04b6M78opq5mg_rBcrc0tE";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
