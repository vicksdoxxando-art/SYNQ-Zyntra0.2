# Security & Architecture Summary

- **Reviewed Files & Architecture Scope:** Audited Supabase SQL/RLS definitions (`supabase/schema.sql`), serverless and Express API handlers (`server/api-handler.ts`, `server.ts`, `api/index.mjs`), frontend authentication/sync (`src/components/LoginView.tsx`, `src/services/cloudSync.ts`, `src/services/callSignaling.ts`), media views (`src/components/ReelsView.tsx`, `src/utils/sanitize.ts`), and build manifests (`package.json`, `vercel.json`, `vite.config.ts`).
- **Supabase Row-Level Security (RLS) & Field-Guard Triggers:** Added `public.is_founder_or_mod()`, `public.resolve_login_email(text)`, and `BEFORE UPDATE` field-guard triggers across `posts`, `comments`, `stories`, and `community_requests` so non-author users can only toggle reaction/bookmark/view/vote arrays without altering post content, author IDs, or request statuses. Enforced `reporter_id` and `status = 'open'` on `reports` inserts and `actor_id = auth.uid()::text` (or Founder/Mod) on `notifications` inserts. Dropped legacy Cinema/Watch Party tables (`watch_party_rooms`, `cinema_state`, `user_addons`).
- **Server-Side AI Quota & Rate Limiting:** Hardened `POST /api/crypto/ai-analyze` in both `server/api-handler.ts` and `server.ts` with a strict `10 req/min` per-IP and per-user rate limit, payload capping (max 20 sanitized assets), and 5-minute (`300s`) shared response caching.
- **Auth Resilience & Dependency Hygiene:** Updated `LoginView.tsx` and `cloudSync.ts` to translate `"provider is not enabled"` OAuth responses, read URL OAuth error callbacks, and always clear OAuth busy state on redirect errors, page focus/back navigation, or timeout so email/password buttons never freeze. Upgraded `esbuild` in `package.json` to `^0.28.0` to resolve the Vite 8 / `tsx` peer dependency conflict during Vercel `npm install`.

## Verification

1. **Vercel `npm install`, TypeScript & Production Bundle Verification:**
   - Verified `npm install --dry-run --no-audit --no-fund` exits with code `0` and zero peer dependency conflicts.
   - Verified `tsc --noEmit` (`lint_applet`) and Vite + esbuild production build (`compile_applet`, rebuilding `dist/` and `api/index.mjs`) pass cleanly.
2. **Crypto Gemini AI Quota & Rate-Limit Protection:**
   - `POST /api/crypto/ai-analyze` enforces rate limiting (`429`) before Gemini invocation and caches responses (`300s`).
3. **Standalone PWA/TWA Compliance & Removal of Legacy Cinema Module:**
   - Removed all Cinema, Watch Party, Stremio, and WebTorrent modules, API endpoints, database tables, and UI navigation, keeping Feed, Takes, Chat (E2EE + Supabase Realtime), Calls (WebRTC), Crypto, Official Channel, and Profile intact.
