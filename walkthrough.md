# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Prototype Pollution & Mass Assignment | `server.ts` | 129 | Request payloads could carry special object keys (`__proto__`, `constructor`, `prototype`) and raw bodies were spread directly into stored profiles, posts, chats, notes, and reports. | High | Fixed | Added recursive key sanitization (`stripUnsafeObjectKeys`) across Express and serverless JSON parsers and replaced object spreads with explicit allowlisted field validation. |
| Private Chat & Report Exposure | `server.ts` | 1258 | `/api/bootstrap` returned private DM threads, notifications, and moderation reports to any requester, and database row policies on `chats` and `chat_messages` allowed broad read access. | High | Fixed | Filtered `/api/bootstrap` chats and notifications to the signed-in participant, restricted moderation queues to moderators/Founder, and tightened database row policies in `supabase/schema.sql` (lines 846 and 898). |
| Unauthenticated Call Signaling | `server/api-handler.ts` | 1918 | The call signaling mailbox accepted unauthenticated posts, trusted caller-supplied sender IDs, and allowed reading signals for arbitrary user IDs. | High | Fixed | Enforced authenticated session checks on both runtimes, verified sender identity against the signed-in session, validated allowed WebRTC signal types, and restricted mailbox reads to the caller's own signals. |
| Missing Authorization on Deletions & Reads | `server/api-handler.ts` | 3027 | Deleting chat messages in serverless mode lacked participant/author verification, and Express routes for highlight deletion and read state lacked participant or owner scoping. | High | Fixed | Enforced caller authentication plus author, participant, or active moderator/Founder checks before deleting messages (`server/api-handler.ts:3027`) or highlights (`server.ts:2194`), and scoped chat/notification read routes (`server.ts:2680`). |
| Unrestricted Moderation Shutdown | `server.ts` | 2712 | Any authenticated user could trigger `/api/sentinela/shutdown` with an arbitrary target user ID to freeze a room or suspend an account. | High | Fixed | Required either active moderator/Founder privileges or independent server-side confirmation (`detectCsamContentServer`) plus uploader ownership verification before freezing rooms or suspending accounts. |
| Rate Limiting & Suspended Moderator Block | `server.ts` | 760 | Authentication, admin moderation, call signaling, and public market endpoints lacked request throttling, and suspended moderators could still hit admin endpoints in serverless mode. | Medium | Fixed | Added IP-based rate limiters across login, registration, admin actions, call signaling, and public endpoints (`server.ts:886`, `server/api-handler.ts:1614`), failed-login lockouts, audit logging, and explicit blocks on suspended/banned moderators (`server/api-handler.ts:2557`). |
| OAuth Callback Origin & External URLs | `server.ts` | 902 | Spotify OAuth popup callback posted authorization codes to wildcard target origin (`'*'`), and external links needed uniform scheme sanitization. | Medium | Fixed | Validated host/protocol headers, locked `postMessage` to the exact app origin (`server.ts:943`, `server/api-handler.ts:1889`, `src/services/spotify.ts`), and enforced `sanitizeExternalUrl` on profile, Spotify, and DexScreener links. |
| Missing Browser Security Headers | `server.ts` | 866 | HTTP responses did not emit hardening headers against MIME sniffing, unexpected framing, or dangerous object embeds. | Low | Fixed | Configured `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`, and `Content-Security-Policy` middleware across Express and serverless responses. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts` | Gemini, Spotify client secrets, and Supabase service role credentials are read exclusively on the backend (`process.env`) and never bundled into client assets. |
| Addon Stream Probing | `server/cinema-engine.ts` | Outbound HTTP probes in `probeCinemaAddonStreams` strictly enforce `https:` and check hostnames against `ALLOWED_ADDON_PROBE_HOSTS` (line 2683) to prevent server-side request forgery. |
| Safe UI Rendering | `src/components/CinemaView.tsx` | All user-generated text, titles, chat messages, and URLs are rendered through safe React bindings and `sanitizeExternalUrl` without raw HTML injection. |

## PoC Verification

### Unauthenticated & Cross-User Access on Call Signaling
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication & Cross-User Signal Interception |
| Impact | High |
| Affected File | `server/api-handler.ts:1918` / `server.ts:983` |
| Test Scenario | `GET /api/calls/signal?userId=<victim_id>` without a Bearer token, or `POST /api/calls/signal` claiming `fromId: "<victim_id>"` while authenticated as another user |

#### How It Was Fixed
Both the Express server and serverless API handler now require a valid session token, reject requests targeting another user's inbox, overwrite `fromId` with the authenticated session user ID, and restrict `type` to an allowlisted WebRTC signal set.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `/api/calls/signal` (`server.ts:983` / `server/api-handler.ts:1918`) | Enters rate limiter (`callSignalRateLimit` / `checkApiRateLimit`) |
| 2 | `resolveCallerOrSupabase(req)` or `fetchSupabaseUser(token)` checks session (`server.ts:984`, `server/api-handler.ts:1924`) | Unauthenticated requests receive HTTP `401` |
| 3 | For `POST`, `ALLOWED_CALL_SIGNAL_TYPES.has(type)` runs (`server.ts:999`, `server/api-handler.ts:1933`) and `fromId` is forced to the caller's session ID (`server.ts:1018`, `server/api-handler.ts:1944`) | Spoofed sender IDs or unknown signal types are rejected or neutralized |
| 4 | For `GET`, `requestedUserId !== caller.id` is checked (`server.ts:1050`, `server/api-handler.ts:1955`) and returned rows filter on `caller.id` | Cross-user polling returns HTTP `403` (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Call signaling signals can only be sent by an authenticated active user as themselves and read only by the sender or intended recipient.

---

### Private DM & Notification Leakage in Bootstrap and Database Policies
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-User Data Exposure |
| Impact | High |
| Affected File | `server.ts:1258` / `supabase/schema.sql:846` |
| Test Scenario | Calling `GET /api/bootstrap` unauthenticated or as User B to inspect private DMs between User A and User C, or querying `chats` / `chat_messages` directly |

#### How It Was Fixed
The bootstrap endpoint now scopes all non-official chats and notifications strictly to the authenticated caller and restricts moderation arrays to moderators/Founder, while Supabase row-level security policies require participant or owner membership.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `GET /api/bootstrap` arrives (`server.ts:1258`) and resolves `caller` via `getRequestAuth(req)` (`server.ts:1260`) | Caller identity determined |
| 2 | `filterChatsForCaller(db.chats, caller?.id)` runs (`server.ts:1313`) and `visibleNotifications` checks `recipientId === caller.id` (`server.ts:1315`) | Only official channels and caller-owned/participating DMs remain; reports/Sentinela alerts are cleared for non-moderators (`server.ts:1331,1335`) |
| 3 | Direct database queries hit `public.chats` (`supabase/schema.sql:846`) and `public.chat_messages` (`supabase/schema.sql:898`) policies | Rows without `is_official = true`, `owner_id = auth.uid()`, or `participant_ids @> auth.uid()` are denied (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Private conversations, notifications, and moderation queues are no longer exposed across accounts or to anonymous callers.

---

### Arbitrary Account Suspension via Sentinela Shutdown
#### Summary
| Field | Value |
|---|---|
| Issue Type | Broken Authorization / Arbitrary Account Freeze |
| Impact | High |
| Affected File | `server.ts:2712` |
| Test Scenario | Non-moderator sends `POST /api/sentinela/shutdown` with `{ "offendingLink": "https://example.com/safe", "uploader": { "uid": "<victim_uid>" }, "freezeUploader": true }` |

#### How It Was Fixed
The handler no longer trusts client claims alone; non-moderators cannot shut down arbitrary rooms or freeze another account unless independent server-side inspection confirms a violation matching the room owner or uploader.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `POST /api/sentinela/shutdown` behind `requireAuth` (`server.ts:2712`) | Caller authenticated |
| 2 | Server checks `isModeratorOrFounderCaller` (`server.ts:2715`) and `detectCsamContentServer(...)` (`server.ts:2724`) | Non-moderator + clean link fails both checks |
| 3 | Guard at `server.ts:2731` evaluates `!callerCanMod && !serverConfirmedCsam && !isSelfOrRoomShutdown` | Returns HTTP `403` without modifying any room or account (`canSuspendUploader` at `server.ts:2770` also blocks target freeze) (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Regular users cannot abuse the safety shutdown endpoint to suspend arbitrary third-party accounts.

---

### Prototype Pollution & Serverless Message Deletion Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Prototype Pollution & Missing Delete Authorization |
| Impact | High |
| Affected File | `server.ts:129` / `server/api-handler.ts:3027` |
| Test Scenario | Sending `{"__proto__": {"isOfficial": true}}` to `/api/profiles/:id` or `DELETE /api/chats/<dm_id>/messages/<msg_id>` without participant ownership |

#### How It Was Fixed
All incoming JSON bodies are recursively sanitized to strip `__proto__`, `constructor`, and `prototype` keys, and serverless message deletion verifies caller session, message authorship, or chat participant membership before deleting.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | JSON payload hits `stripUnsafeObjectKeys` (`server.ts:129,881`, `server/api-handler.ts:1594,1655`) | `__proto__`, `constructor`, and `prototype` keys are dropped immediately |
| 2 | `DELETE /api/chats/:chatId/messages/:msgId` validates `Bearer` token (`server/api-handler.ts:3031`) | Unauthenticated requests get HTTP `401` |
| 3 | Handler fetches message sender and chat participants (`server/api-handler.ts:3058`) and evaluates `canDelete` (`server/api-handler.ts:3089`) | Non-author/non-participant/non-mod callers receive HTTP `403` (**Handled Safely**) |

#### Conclusion
**Fix Verified** - Prototype pollution keys are stripped before any handler executes and message deletion enforces strict participant or moderator authorization.
