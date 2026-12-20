# Verification guide

Run `pnpm test` and `pnpm typecheck` without provider credentials. Unit tests cover partial streaming fences, malformed blocks, runtime isolation, the history budget, extraction, score merging, EMI, rate windows, cursor order and upload formats.

## Local integration

Use a disposable Supabase-compatible stack with Auth and PostgREST. Do not point the load harness at a hosted project. The recorded run used GoTrue v2.200.0, PostgREST v16.8 with a 15-connection pool and PostgreSQL 16. Auth and API roles must be configured as in a local Supabase installation. Apply the production migrations first.

1. Bind GoTrue and PostgREST to loopback ports 56199 and 56198, or set `QA_AUTH_PORT` and `QA_REST_PORT`. Enable anonymous sign-ins. The local Auth rate limit must allow enough disposable users for the run. Use isolated local signing keys.
2. Export `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:56195`, `GOOGLE_GEMINI_BASE_URL=http://127.0.0.1:56196` and `QA_URL=http://127.0.0.1:3100`. Provide the local stack’s anon and service keys and a test-only Gemini placeholder. Never mix live secrets with the harness. Set `PGHOST=127.0.0.1`, `PGPORT`, `PGDATABASE`, `PGUSER` and `PGPASSWORD` for readback and `PGRST_DB_POOL` for reporting.
3. Run `node scripts/qa-gateway.mjs`. This local adapter forwards Auth and REST calls to their respective services and provides a deterministic Gemini-compatible SSE stream. The fixture intentionally splits a machine fence. The gateway and model simulator are excluded from deployments.
4. In the same test environment run `pnpm build`, then `pnpm start -H 127.0.0.1 -p 3100`. Run `pnpm test:db`, `pnpm exec playwright install chromium` and `pnpm test:browser`. A preinstalled executable can be selected with `PW_EXECUTABLE_PATH`.
5. Run `pnpm load 500`. The harness creates distinct real anonymous sessions in small batches. It starts one wave of 500 profile reads followed by a wave of 500 concurrent chat requests. Each actor represents a separate loopback student. It parses completed streams, checks chips and verifies saved ownership and counters directly in PostgreSQL. The report in `qa/private/` excludes credentials and row identifiers. The measured peak of simultaneous synthetic streams can be lower than the number of outstanding HTTP requests.
6. Stop the loopback services and rebuild with app credentials before switching back to interactive use. Next.js public settings are compiled into the build.

## Live checks

Use disposable browser contexts on the actual deployment. Supply only synthetic profile data, documents and photos. Check both the visible UI and persisted rows, particularly after reloading, switching modes or accepting an automatic update. Compare source notices with the generation route’s final `sourceMode`. Only `google` proves native Search grounding. The `official` fallback uses a known institutional URL and `unavailable` indicates no live source.

Never commit browser storage, test identities, raw provider logs or credentials. Treat model capacity failures separately from the controlled database tests.

Run the live browser suite only with permission for the target deployment and sufficient API quota. Each group starts with a fresh browser context and uses synthetic data. Its results, screenshots and test row identifiers stay in the ignored local QA directory.

```sh
export QA_URL=https://your-deployment.vercel.app
export LIVE_QA=synthetic
for suite in sources profile attachments guidance recall memory
do
  node scripts/live-qa.mjs "$suite"
done
```

For a Google end-to-end check, use a dedicated demo account and a private window. Start with a synthetic guest chat, sign up with Google, reload that chat, then sign out. Verify that a new guest has a blank workspace. Sign back in with the same Google account and verify that only the original saved data returns. Check that the final address contains no callback parameters. The automated suite covers the Google buttons, cancellation, preservation of guest state and the switch warning. It does not automate third-party consent or hold any account credentials.
