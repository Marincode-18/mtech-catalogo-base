// js/supabaseClient.js
const SUPABASE_URL = 'https://iuqntysktseiyewwlqto.supabase.co';
const SUPABASE_KEY = 'sb_publishable_zLwd7kfD1w0VqQwmedUowg_3tM4dsJi';

export const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);