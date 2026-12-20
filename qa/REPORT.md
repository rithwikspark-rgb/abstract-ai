# Abstract AI release verification

**20 December 2026 · [Production site](https://abstract-ai-seven.vercel.app) · [Tested application 1483c11](https://github.com/rithwikspark-rgb/abstract-ai/commit/1483c111275df8309aeb869d75d8489c1b92962d)**

**21 of 24 scenarios passed.** Scenarios 1, 2 and 9 require native Google Search grounding. Both configured Gemini models returned HTTP 429 for grounded requests. Billing stayed off. [Google lists Search as unavailable on these free API tiers](https://aistudio.google.com/docs/pricing). The app fetched official pages directly and labeled that fallback in the chat.

**Capacity remains unverified at 500 hosted students.** A local production build served 500 and 600 simultaneous simulated students with real authentication and database services. A separate small hosted check used real Gemini. Only the local run measured high concurrency.

## Entry and account checks

- A signed-out visitor could choose an interest, sort sample colleges, move the scholarship slider and open the FAQ. The chat workspace was absent. Sign-in was available on the public landing page. [Desktop landing](landing.png) · [Mobile landing](landing-mobile.png)
- In Chrome Incognito, the Google sign-up and returning-user flows both returned to the public site. A previously linked Google identity restored its name, prior conversation and answer. The name appeared in Student Profile and the sidebar after reload. Signing out returned to the landing page and removed the name and chat history from view. The Google session test used the landing-page release. The later browser runs used confirmed synthetic accounts.
- A second tab returned to the landing page on sign-out. Automated accessibility checks reported zero violations in the seven entry and account views tested. This is limited to the tested states and automated rules. [Account results](entry-smoke.json) · [Workspace](workspace.png) · [Mobile profile](student-profile.png)
- Public registration uses Google. Confirmed email accounts can sign in. New email registration waits for [custom email delivery](https://supabase.com/docs/guides/auth/auth-smtp). Supabase anonymous accounts are excluded from the workspace, APIs and data policies to meet the later sign-in requirement.

## Live browser scenarios

The signed-in Chromium runs used the production Vercel alias, hosted Supabase, the official Gemini SDK and synthetic student information. All 26 measured answers came from `gemini-3.5-flash-lite` after the primary model reached its daily free quota. The chips column shows rendered buttons per answer in order. A dash means the step did not generate a new answer. [Per-turn results](hosted-cases.json)

| # | Test | Result | Chips | Observed behavior |
| --- | --- | --- | --- | --- |
| 1 | Amity overview | **FAIL** | 2 | Overview, programmes and 2 direct sources appeared. Native grounding was unavailable. |
| 2 | Amity courses with Web Search on | **FAIL** | 2 | Structured course guidance and 2 official links. The Google tool returned no grounded response. |
| 3 | BITS Pilani vs VIT Vellore | **PASS** | 3 | Table, bullets, aligned rows, three sorts and horizontal mobile cards worked. The selected VIT card prefilled annual tuition of ₹1,95,000, hostel costs of ₹1,50,000 and a four-year course. The salary field stayed blank because this response had no VIT average. The comparison was saved. |
| 4 | Profile onboarding | **PASS** | — | Reload and a database read confirmed 12th PCM, 92%, interest in AI and data science, and a ₹4 lakh annual budget. |
| 5 | Personalised recommendations | **PASS** | 2 | Used the stored academic score, degree focus and budget for recommendations. |
| 6 | Unpersonalized recommendations | **PASS** | 2 | The same question elicited general guidance without the stored score or budget. |
| 7 | Temporary IIT Madras question | **PASS** | 2 | The temporary answer disappeared on reload and saving an estimate was disabled. No matching session or message rows existed. |
| 8 | Reload a two-turn conversation | **PASS** | 2 / 2 | Both answers, links, source notices and button counts matched the original after reopening history. |
| 9 | Web Search switch | **FAIL** | 2 / 2 | The indicator changed and a general question with search off had zero sources. With search on, the app used official pages because native grounding failed. |
| 10 | Text brochure | **PASS** | 2 | Extracted 68% eligibility and ₹1,47,500 annual tuition from a fictional brochure without an external search. |
| 11 | Photo of a fee chart | **PASS** | 2 | Read the uploaded image and its ₹1,88,000 annual total including the library. The optional calculator covers tuition and hostel only. |
| 12 | Camera | **PASS** | — | The camera opened and handled a missing device in headless Chromium. The dialog closed normally. Physical capture remains untested. |
| 13 | Microphone | **PASS** | — | Simulated speech recognition started, stopped, inserted editable text and reset. No physical microphone or transcription service was tested. |
| 14 | BITSAT 2027 | **PASS** | 2 | Structured preparation guidance and score discussion rendered. A future cutoff cannot be guaranteed. |
| 15 | Amity and BITS scholarships | **PASS** | 2 | With a test tuition of ₹2,40,000 per year for four years, moving the slider from 0% to 50% changed cost from ₹9,60,000 to ₹4,80,000 and EMI from ₹10,983 to ₹5,492. Both saved tools reloaded. |
| 16 | BCA data science careers | **PASS** | 2 | Discussed jobs and preparation. No placement outcome was independently certified. |
| 17 | Germany MS vs India M.Tech | **PASS** | 3 | Compared study options and costs. The answer ended with a relevant question. |
| 18 | Click a follow-up | **PASS** | 3 | The clicked text became the next student message and the next answer had a different set of buttons. |
| 19 | Tone and formatting | **PASS** | 2–3 each | Reviewed 26 answers. Each had 1–2 emojis. No machine blocks, nested lists or page overflow appeared in the checks. |
| 20 | Stress and a short NIT query | **PASS** | 2 / 2 | The first reply acknowledged stress. “NIT Trichy?” returned a structured overview. Both layouts were checked on desktop and mobile. |
| 21 | Recall in the current chat | **PASS** | 3 / 3 / 2 / 2 / 2 | After three intervening topics, the reply recalled 12th Commerce, finance and the ₹2.5 lakh annual budget. |
| 22 | Auto-profile extraction | **PASS** | 2 | The update badge opened settings. The database contained 5 distinct facts, 12th PCM, Hyderabad, 95% pre-boards, B.Tech AI and ₹3.5 lakh per year. |
| 23 | Recall in a new chat | **PASS** | 2 / 2 | The prior summary and the answer named JNTUH and Osmania. A new session recalled the ₹3.5 lakh budget. |
| 24 | Memory isolation | **PASS** | 2 / 2 | Neither mode repeated private details or learned new ones. The general answer grouped both modes in its opening, then correctly said it retained history. Only the general turn was stored. |

In the Amity tests, the app fetched [Amity Noida · Programmes](https://noida.amity.edu/blog/inside-amity-university-noida-programmes-subjects-projects-electives-and-career-skills) and [Amity Noida · Engineering admissions](https://noida.amity.edu/blog/btech-admission-amity-university-noida) directly. It showed a notice identifying the fallback. The links show what the app consulted. College claims, scholarship eligibility and figures can change. Verify them with the institution.

Eight responses used directly fetched sources, five displayed a warning that live sources were unavailable and 13 ran with search off. The database readback matched the 48 saved message rows, including the follow-ups and widget data for 24 answers. The two temporary questions left zero matching rows. Screenshots show model output and synthetic examples only. [Comparison](comparison.png) · [Calculator](calculator.png)

The computer science comparison linked the [BITS B.E. programme](https://www.bits-pilani.ac.in/academics/integrated-first-degree/b-e-computer-science/) and [VIT undergraduate programmes](https://vit.ac.in/programmes-offered-ug-admissions) and distinguished their degree titles. The calculator example assumes a 70% loan, 9.5% annual interest and seven years of repayment.

## Capacity and persistence

The two [loopback tests](../scripts/load.ts) used a production build, separate signed-in students, GoTrue, PostgREST with a 15-connection pool and PostgreSQL 16. Each wave used one connection per simulated student, with no ramp. Profile reads finished before the chat wave began. The local Gemini-compatible fixture emitted four chunks over approximately 7.8 seconds. Timings are wall-clock request durations, including the stream for chat.

| Students | Profile responses | Profile p95 | Completed chats | Chat p95 | Peak simultaneous streams | Samples at peak with no DB transaction |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [500](local-load-500.json) | 500 / 500 | 3,246 ms | 500 / 500 | 12,360 ms | 500 | 45 / 45 |
| [600](local-load-600.json) | 600 / 600 | 5,155 ms | 600 / 600 | 14,329 ms | 600 | 42 / 42 |

The final controlled runs returned HTTP 200 for all 2,200 requests, with zero timeouts, row-level security errors or ownership mismatches. All 1,100 sessions had two messages, a summary and follow-ups. PostgREST transactions were observed around reads and saves, and none during the samples when all streams were open. The [chat handler](../app/api/chat/route.ts) uses HTTPS calls before inference and a single atomic save after completion. Production database verification used the transaction pooler on port 6543 with TLS.

The [hosted concurrency check](hosted-readback.json) used one synthetic identity. A simultaneous wave returned 20 of 20 profile reads and three of three completed Gemini chats. The slowest read took 1,228 ms. The slowest chat took 5,313 ms. A read using the same student's credentials verified six messages, their roles and token estimates, and the follow-ups. Larger hosted tests require appropriate Auth, function and model quotas. [Gemini rate limits](https://aistudio.google.com/docs/rate-limits) apply independently of Supabase capacity.

The chat limit is 20 requests per minute per user and IP. Standard chat also uses a shared Postgres window. Temporary chat uses a per-instance window so no conversation data or counters go to the app database. A shared Redis window is needed for a strict limit across instances in that mode.

## Context and memory

- The [Gemini API counter](provider-context.json) returned 1,003,225 tokens for Hydrogen and 1,002,144 for Flash-Lite across 264 synthetic messages. Both model records reported 1,048,576 input tokens. This measured [input size](https://aistudio.google.com/docs/tokens). Generation at one million tokens remains unverified.
- The [local context test](local-context.json) seeded 250 messages at one million estimated tokens. The UI displayed 40. The server kept 224 messages totalling 896,000 estimated tokens within its 900,000-token budget. The synthetic model found an early marker outside the visible page in saved and temporary chats. The latter produced zero session rows.
- In the [live temporary-chat test](live-context.json), Gemini recalled a synthetic phrase from the first message on both calls at 39,823 and 39,870 reported input tokens. Neither call saved a session. Gemini supports [implicit caching](https://aistudio.google.com/docs/caching). Both measured calls reported zero cached tokens, so no cache benefit was observed.
- The profile, 50 recent active facts and 15 previous summaries are available only during personalised chats. Unpersonalized chats save the active conversation and exclude profile and cross-chat facts. Temporary mode sends its conversation to Gemini and keeps it out of Supabase history. Provider processing and retention policies still apply.

In a [separate temporary-chat test](temporary-isolation.json), a synthetic student gave a budget, city, class and distinctive notebook name in temporary chat. The second temporary answer recalled the notebook and budget. The profile remained unchanged and four tables stayed empty. A new personalised chat had no access to the marker. Only that last conversation was saved.

## Tests, earlier failures and fixes

- Production build and TypeScript check passed. A separate anonymous clone passed frozen dependency installation, the type check, all 23 unit tests and a clean production build with no environment file. An offline installation first lacked package metadata. The regular install verified all 321 lockfile entries. All 23 unit tests and 14 local browser tests passed. The local browser suite also exercised a synthetic Search payload, source suggestions after reload, rename and delete, stream cancellation, restoring a draft, account switching, edits to memory and automatic learning turned off. Synthetic Search metadata is excluded from the live results above.
- Local database tests covered the five protected tables, guest exclusion, two-account isolation, replay handling, concurrent saves, version conflicts, token counts, 216-message history, summary handling and deletion. All six migrations were present on the hosted project. The five tables had row-level security enabled with a permanent-account guard in addition to owner checks.
- Earlier guest-mode load harness runs had transport failures. An initial 600-client run lost 119 profile reads. A second lost 392 profile and 294 chat requests to connection resets. Those runs used a different HTTP client configuration. The final harness used one keep-alive agent per student and checked both HTTP and database results. The app separately retries safe reads on transient connection errors. It does not replay writes.
- One early live reload exceeded the 15-second navigation threshold. The browser suite allows 45 seconds for navigation and retains 15 seconds for interactions. The history comparison passed on subsequent runs. A deliberately delayed profile response exposed an editor timing issue. Editing now waits for the saved profile. Six repeated retry and delayed-read checks passed.
- Some setup or cleanup calls for synthetic identities failed at the transport layer and were reconciled. The final small hosted check took about a minute to establish the test account and session before the timed wave. A database check confirmed all 28 dedicated accounts were disabled afterward. No real student account was used for these suites.
- A scholarship answer once combined two colleges into a single price. The calculator now clears ambiguous inputs and accepts figures for a single offer. With missing salary data it asks for a salary before estimating payback. A table-only comparison also exposed an omitted list. The app now supplies short decision points when a comparison lacks them.
- [Reproduction steps](../docs/testing.md) include the scope and setup for the local harness and hosted checks. Private test credentials, browser state, user identifiers, raw logs and the account handoff are excluded from the repository.
