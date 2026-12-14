import { createClient } from '@supabase/supabase-js';
import config from '../config/config';
import { onLoginEnded, tabStorage } from './tabLogin';

const supabaseUrl = config.SUPABASE_URL;
const supabaseKey = config.SUPABASE_KEY;

// Each tab keeps its own login (see tabLogin.js). The name is new on every page
// load: tabs with the same name would tell each other about every sign-in.
const ref = String(supabaseUrl || "").replace(/^https?:\/\//, "").split(".")[0];
const storageKey = `sb-${ref}-tab-${Math.random().toString(36).slice(2)}`;

export const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { storageKey, storage: tabStorage(storageKey, `sb-${ref}-auth-token`) },
});

onLoginEnded(() => { supabase.auth.signOut({ scope: "local" }).catch(() => null); });
