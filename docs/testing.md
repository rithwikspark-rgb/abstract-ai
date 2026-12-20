# Verification guide

See the [recorded release results](../qa/REPORT.md) for the expected evidence and the limits of the live demo.

Run `pnpm test` and `pnpm typecheck` without provider credentials. Unit tests cover partial streaming fences, malformed blocks, runtime isolation, the history budget, extraction, score merging, EMI, rate windows, cursor order and upload formats.

## Local integration

Use a disposable Supabase-compatible stack with Auth and PostgREST. Do not point the load harness at a hosted project. The recorded run used GoTrue v2.200.0, PostgREST v16.8 with a 15-connection pool and PostgreSQL 16. Auth and API roles must be configured as in a local Supabase installation. Apply the production migrations first.

1. Bind GoTrue and PostgREST to loopback ports 56199 and 56198, or set `QA_AUTH_PORT` and `QA_REST_PORT`. Enable anonymous sign-ins for the guest exclusion check. Enable email auth and auto-confirmation only on this local stack so the tests can register disposable accounts without mailing anyone. Allow enough signups for the run. Use isolated local signing keys.
2. Export `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:56195`, `GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:56196` and `QA_URL=http://127.0.0.1:3100`. Provide the local stack’s anon and service keys and a test-only Gemini placeholder. Never mix live secrets with the harness. Export `NEXT_PUBLIC_ENABLE_EMAIL_SIGNUP=true` for the disposable stack. Set `PGHOST=127.0.0.1`, `PGPORT`, `PGDATABASE`, `PGUSER` and `PGPASSWORD` for readback and `PGRST_DB_POOL` for reporting.
3. Run `node scripts/qa-gateway.mjs`. This local adapter forwards Auth and REST calls to their respective services and provides a deterministic Gemini-compatible SSE stream. The fixture intentionally splits a machine fence. The gateway and model simulator are excluded from deployments.
4. In the same test environment run `pnpm build`, then `pnpm start -H 127.0.0.1 -p 3100`. Run `pnpm test:db`, `pnpm exec playwright install chromium` and `pnpm test:browser`. A preinstalled executable can be selected with `PW_EXECUTABLE_PATH`.
5. Run `pnpm load 500`. The harness creates distinct signed-in email accounts in small batches. It starts one wave of 500 profile reads followed by a wave of 500 concurrent chat requests. Each actor represents a separate loopback student. It parses completed streams, checks chips and verifies saved ownership and counters directly in PostgreSQL. The report in `qa/private/` excludes credentials and row identifiers. The measured peak of simultaneous synthetic streams can be lower than the number of outstanding HTTP requests.
6. For the longer stream test, start the gateway with `QA_CHUNK_MS=1950`. Use `pnpm load 600` for a cold run or `QA_WARM_HTTP=1 pnpm load 600` for a run that first requests the public icon on an individual connection for each student. The harness samples PostgREST transaction activity during generation. The gateway-wide stream peak includes earlier runs. Use the per-run samples to check overlap.
7. Run `pnpm exec tsx scripts/context-test.ts` to seed a synthetic conversation of 250 messages totalling one million estimated tokens. It checks that both the saved and temporary routes can refer to a marker outside the most recent 40 rows and announce trimming.
8. Stop the loopback services and rebuild with app credentials before switching back to interactive use. Next.js public settings are compiled into the build.

## Live checks

Use disposable browser contexts on the actual deployment. Supply only synthetic profile data, documents and photos. Check both the visible UI and persisted rows, particularly after reloading, switching modes or accepting an automatic update. Compare source notices with the generation route’s final `sourceMode`. Only `google` proves native Search grounding. The `official` fallback uses a known institutional URL and `unavailable` indicates no live source.

Never commit browser storage, test identities, raw provider logs or credentials. Treat model capacity failures separately from the controlled database tests.

Run the live browser suite only with permission for the target deployment and sufficient API quota. Each group starts with a fresh browser context and uses synthetic data. For each suite provide credentials for a separate empty synthetic account through QA_STUDENT_EMAIL and QA_STUDENT_PASSWORD. Its expected name defaults to Demo Student and can be set through QA_DISPLAY_NAME. Supply these from a private environment and never commit them. Its results, screenshots and test row identifiers stay in the ignored local QA directory.

```sh
export QA_URL=https://your-deployment.vercel.app
export LIVE_QA=synthetic
node scripts/live-qa.mjs sources
# Repeat for profile, attachments, guidance, recall and memory with fresh accounts.
```

The sources suite exits unsuccessfully if either required grounded question lacks a real Google citation. Check the other steps in the same run to distinguish a provider quota failure from a rendering or persistence problem. The loopback suite separately simulates the Google metadata format so it can exercise source links, the suggestion frame, reloading, renaming and deletion without spending API quota.

For one small live concurrency check, set the same QA variables with a fresh synthetic identity. Provide the two public Supabase variables for that deployment. Run `node scripts/hosted-smoke.mjs`. It sends 20 profile reads and 3 short questions in one wave. The script checks the final stream events and reads back the three session pairs with the student's own JWT. It writes aggregate timings and counts to `qa/private/hosted-readback.json`. The three sample conversations remain under the test identity. Reserve high-volume tests for the local harness.

For a Google end-to-end check, use a dedicated demo account and a private window. Confirm that only the landing page appears before login. Open the sign-up dialog and choose Google. Verify the Google name on the sidebar and in Student Profile. Save a synthetic conversation, then sign out on this device. Open the returning-user sign-in path, select the same Google account and confirm that the conversation returns. Verify that the final address contains no callback parameters. Avoid screenshots showing a real account or contact details.
