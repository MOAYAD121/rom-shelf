/* Build-time defaults for the optional admin backend (Supabase free plan).
   scripts/vercel-build.mjs writes the deployed project's URL and anon key.
   These values are public browser credentials protected by RLS; the service
   role key is never shipped to the client. */
window.ROM_SHELF_ADMIN_DEFAULTS = window.ROM_SHELF_ADMIN_DEFAULTS || { url: "", key: "" };
