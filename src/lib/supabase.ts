import { createBrowserClient } from "@supabase/ssr";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// null when the env variables are missing, so the public pages still work.
// The publishable key is meant for the browser; Row Level Security protects the data.
export const supabase = () => (url && key ? createBrowserClient(url, key) : null);
