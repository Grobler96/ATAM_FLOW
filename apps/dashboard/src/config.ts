// The publishable key is designed to be public: what a signed-in person can see is decided by row-level security in the database.
export const SUPABASE_URL = 'https://aobosyvlhgkxhjxkfzlz.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_4Ii8Z8bGgQ5OrSKB2at_GA_GubBsWC1';
export const N8N_BASE = 'https://atamcpi.app.n8n.cloud/webhook/atam-flow';
export const REFRESH_MS = 60_000;
export const STALE_AFTER_MIN = 90;   // warn if the detector has not run for this long
export const TUTORIAL_BUCKET = 'tutorials';   // private Storage bucket holding the how-to videos as <id>.mp4 (see docs/how-to-videos.md)
// Danbot, the assistant (a Cloudflare Worker). The page sends the signed-in person's login with every question, so Danbot can only see and do what that person can.
export const DANBOT_URL = 'https://danbotv2.grobleroliver.workers.dev';
