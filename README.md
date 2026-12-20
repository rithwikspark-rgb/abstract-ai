# Abstract AI

[Open the live demo](https://abstract-ai-seven.vercel.app) · [Privacy](https://abstract-ai-seven.vercel.app/privacy) · [24-scenario report](qa/REPORT.md) · [Verification guide](docs/testing.md)

A college advisor for adult learners, with streamed answers, side-by-side comparisons, an editable cost and loan calculator, and optional cross-chat memory. The interface is designed around Indian programmes, rupee fees and packages in lakh per annum.

![The interactive Abstract AI landing page](qa/landing.png)

## Try it

- Start on the public landing page. Pick an interest, sort two example colleges or move a scholarship slider. These are interactive examples and use no model calls.
- **Sign up with Google** creates an Abstract AI account through Supabase. **Sign in** restores an existing Google or confirmed email account. Your name and initials appear in the sidebar and student profile. Sign out from **Profile settings → Account**.
- Ask about courses, admissions or a campus. Web Search requests native Gemini grounding for the current turn. Time-sensitive topics request it automatically.
- Compare two to four colleges, sort the result and use **Calculate total cost** to load a college’s figures into the calculator. Change tuition, duration, hostel, scholarship and loan inputs to see an instant estimate. Payback uses gross annual salary. Verify fees, aid and salaries independently.
- Use **Student profile** to edit the questionnaire, control automatic learning and manage individual memories.
- Use the plus menu for camera, photo, PDF, text and DOCX uploads, up to four files and 3 MB total. Use voice input in browsers supporting speech recognition.

This is an 18+ demo. Use synthetic examples. Google processes messages and uploads, including temporary ones, and may review free-tier inputs. Avoid personal identifiers and confidential documents. Web Speech may use a browser vendor’s transcription service.

Google Search grounding requires [eligible API quota](https://aistudio.google.com/docs/pricing). The free deployment labels directly fetched official sources separately and warns you if it could not verify current details. On the calculator, use one college’s offer at a time. When the model combines two institutions in an estimate, the calculator clears the combined figures and prompts you for your own.

![Signed-in workspace with a fictional student profile](qa/workspace.png)

| Mode           | Current conversation | Profile and previous chats                          | History and learning                                                          |
| -------------- | -------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------- |
| Personalised   | Yes                  | Profile, 50 active memories and 15 recent summaries | History saved. Learning follows the profile toggle.                           |
| Unpersonalized | Yes                  | Excluded from generation                            | History saved. No automatic learning.                                         |
| Temporary      | Browser memory only  | Excluded from generation                            | No chat, tool, summary, memory or profile writes. Cleared on refresh or exit. |

The chat workspace requires a permanent Supabase account. Guest sessions cannot open it, call its APIs or access its tables. A temporary turn uses the JWT for admission, with no chat database queries. Changing personalisation starts a fresh conversation. Profile fields, saved memories and visible transcripts are separate records. Editing or deleting a memory clears old summaries so they cannot immediately reintroduce it. Remove any related profile fields and chats separately. A questionnaire snapshot is cached on this device by user ID. Use a private browser on shared devices.

## Run locally

Use Node 22.13 or newer in the 22.x line and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
cp .env.example .env.local
```

1. Create a Supabase project, enable Google sign-in and apply all files in [supabase/migrations](supabase/migrations) in numerical order on a fresh project. Set the Auth site URL and any allowed redirect URLs for OAuth and email confirmations. Existing installations must apply `006_signed_in_workspaces.sql` when upgrading to account-only access.
2. Set the variables below in `.env.local`. Use only the application credentials for this project. Keep local secrets out of version control.
3. Run `pnpm dev` and open [the local app](http://127.0.0.1:3000). Run `pnpm build` and `pnpm start` to check an optimized build.

| Variable                                   | Purpose                                                                                  |
| ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`                 | Project API URL                                                                          |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY`            | Browser-safe publishable or legacy anon key                                              |
| `SUPABASE_SERVICE_ROLE_KEY`                | Server-only secret or legacy service role key, used only to call the shared rate limiter |
| `GEMINI_API_KEY`                           | Server-only Gemini key with model and search quota                                       |
| `GEMINI_MODEL` and `GEMINI_FALLBACK_MODEL` | Optional overrides for `gemini-4-hydrogen` and `gemini-3.5-flash-lite`                   |
| `KV_REST_API_URL` and `KV_REST_API_TOKEN`  | Optional Redis REST pair for shared 60-second rate counters across all modes             |

Keep `NEXT_PUBLIC_ENABLE_EMAIL_SIGNUP` off unless [custom email delivery](https://supabase.com/docs/guides/auth/auth-smtp) is available. With it off, the site offers Google registration and lets existing email users sign in with a password. Enable it to add email registration and sign-in links.

For Vercel, import this repository with the Next.js preset, set the four required variables for production and deploy. Rebuild after changing any public variable. Keep preview builds isolated from production data and secrets. The default function region is Mumbai. Commercial use, real student data and public scale require appropriate provider plans, consent and operational controls.

## Google accounts

Set up a Google web application client following the [Supabase Google guide](https://supabase.com/docs/guides/auth/social-login/auth-google). Set the JavaScript origin to your site and use the exact Supabase Auth callback address shown by your own project. Enable Google and manual identity linking under **Authentication → Sign In / Providers**. Save the Google OAuth client secret only in Supabase. Keep nonce checks and email verification enabled. The app uses the default basic identity scopes, a same-origin return and PKCE. The [Google sign-in mark](https://developers.google.com/identity/branding-guidelines) belongs to Google.

The site verifies the current user before loading the advisor. Every API endpoint verifies the signed JWT and rejects anonymous identities. Restrictive RLS policies combine the permanent account requirement with each ownership check. Earlier guest records stay in place for students linking a new Google identity on the same browser. The account name comes from Google or the verified account profile, stays separate from academic details and is excluded from the model prompt. The browser must finish the redirect in the same session.

## How it works

- **Next.js App Router and TypeScript.** React renders safe Markdown with GFM tables, buttons and interactive widgets. Only validated display data reaches the browser. The server buffers machine blocks and removes partial fences from the stream. The hidden profile patch stays server-side.
- **Context.** Both requested models advertise 1,048,576 input tokens. The server paginates active messages independently of the UI and packs a chronological suffix up to 900,000 estimated tokens. Long sessions request provider token counts above 32,000 tokens. The model can reuse stable prefixes via [implicit caching](https://aistudio.google.com/docs/caching). Cache hits and latency depend on the provider. A turn stores attachment names, sizes and media types. Original bytes are sent only for the current request.
- **Persistence.** Supabase JS uses HTTPS PostgREST with the visitor’s JWT. The service key never reads or writes student records. A completed standard turn uses one RPC and one two-row insert, with a session version check, ownership constraints and an atomic memory update. No transaction spans generation. The sidebar pages by 25 and message history by 40 with timestamp and ID cursors.
- **Learning.** The [system prompt](lib/prompts/abstractSystemPrompt.ts) receives mode flags, profile context and summaries. New facts are checked against the latest user statement and null patches are dropped. The first summary seeds a new chat and updates every second turn while learning is enabled. A newer manual profile edit wins over a pending extraction.
- **Resilience.** A sliding window limits chat to 20 requests per minute per user and IP. The default shared Postgres window covers standard chats. Temporary requests use an in-process window to avoid database writes. Configure the Redis pair for a strict cross-instance limit in temporary mode. The model client backs off and retries before streaming starts. If [Google Search](https://aistudio.google.com/docs/pricing) is unavailable, the app can retrieve a bounded selection of [official institution pages](lib/server/sources.ts). A notice distinguishes this fallback and signals unanswered live verification.
- **Load.** Auth rate limits, model quota, function concurrency and provider connection capacity are independent. For high traffic, size each one, configure bot protection, monitor error rates and define a data retention policy.

## Verification

```sh
pnpm typecheck
pnpm test
pnpm build
```

[Local integration instructions](docs/testing.md) cover Auth, RLS, pagination, browser and concurrency tests. The [500-student](qa/local-load-500.json) and [600-student](qa/local-load-600.json) runs used a synthetic model stream on a local production build. The [small hosted test](qa/hosted-readback.json) used real inference. See the [full report](qa/REPORT.md) for the limits of each result.
