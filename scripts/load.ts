// This test is intentionally limited to loopback. Never point it at a hosted
// Supabase project or paid model API. Each virtual student has a real Auth JWT.
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { strict as assert } from 'node:assert';
import { Client } from 'pg';
const {
  NEXT_PUBLIC_SUPABASE_URL: dbUrl,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
  GOOGLE_GEMINI_BASE_URL: provider,
  QA_URL: app,
} = process.env;
const n = Number(process.argv[2] || 500);
const base = 'http://127.0.0.1:';
const run = randomUUID().slice(0, 12);
const durations = (times: number[]) => {
  const sorted = times.sort((a, b) => a - b);
  const pct = (p: number) => Math.round(sorted[Math.ceil(times.length * p) - 1]);
  return { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: pct(1) };
};
async function signIn(i: number) {
  const client = createClient(dbUrl!, anon!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.session) throw new Error('Local GoTrue failed with ' + error?.status);
  return {
    uid: data.session.user.id,
    sessionId: randomUUID(),
    headers: {
      authorization: 'Bearer ' + data.session.access_token,
      'Content-Type': 'application/json',
      // Distinct loopback source identities emulate separate clients behind the local proxy.
      'x-forwarded-for': '127.1.' + Math.floor(i / 254) + '.' + (1 + (i % 254)),
    },
  };
}
type Actor = Awaited<ReturnType<typeof signIn>>;
async function wave(actors: Actor[], route: 'profile' | 'chat') {
  const started = performance.now();
  const statuses: Record<string, number> = {};
  let complete = 0;
  const times = await Promise.all(
    actors.map(async ({ headers, sessionId }, i) => {
      const t = performance.now();
      let code = 'unknown';
      try {
        const res = await fetch(app + '/api/' + route, {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(60000),
          ...(route === 'chat'
            ? {
                method: 'POST',
                body: JSON.stringify({
                  mode: 'personal',
                  sessionId,
                  newChat: true,
                  questionId: randomUUID(),
                  answerId: randomUUID(),
                  text: 'Make a study plan ' + run + ' ' + i,
                  adult: true,
                  webSearch: false,
                }),
              }
            : {}),
        });
        code = String(res.status);
        const body = await res.text();
        if (res.ok) {
          if (route === 'profile') {
            if (JSON.parse(body).personalized_mode === true) complete++;
            else code = 'wrong-profile';
          } else {
            const events = body
              .trim()
              .split('\n')
              .map((e) => JSON.parse(e));
            const last = events.at(-1);
            if (
              last.type === 'done' &&
              last.saved &&
              last.message.followups.length === 3 &&
              events.some((e) => e.type === 'text') &&
              !events.some((e) => e.type === 'text' && e.text.includes('abstract-'))
            )
              complete++;
            else code = 'stream-' + (last?.type || 'unknown');
          }
        }
      } catch (e) {
        code = e instanceof Error ? e.name : 'transport-error';
      }
      statuses[code] = (statuses[code] ?? 0) + 1;
      return performance.now() - t;
    }),
  );
  const result = {
    requests: actors.length,
    complete,
    statuses,
    durationMs: Math.round(performance.now() - started),
    latencyMs: durations(times),
  };
  console.log(route, result);
  return result;
}
async function main() {
  assert.equal(dbUrl, base + 56195);
  assert.equal(app, base + 3100);
  assert.equal(provider, base + 56196);
  assert.equal(process.env.PGHOST, '127.0.0.1');
  assert.ok(Number.isInteger(n) && n >= 1 && n <= 1000);
  const status = async () => await (await fetch(provider + '/status', { redirect: 'error' })).json();
  const initial = await status();
  assert.equal(initial.transport, 'synthetic-loopback');
  const db = new Client();
  await db.connect();
  try {
    const actors: Actor[] = [];
    for (let i = 0; i < n; i += 16) {
      actors.push(
        ...(await Promise.all(Array.from({ length: Math.min(16, n - i) }, (_, j) => signIn(i + j)))),
      );
    }
    const identities = new Set(actors.map((a) => a.uid)).size;
    assert.equal(identities, n);
    console.log('Anonymous students', identities);
    const profile = await wave(actors, 'profile');
    const chat = await wave(actors, 'chat');
    const counted = await db.query(
      `select count(distinct s.id)::int sessions,count(m.id)::int messages,
  count(distinct s.id) filter(where s.message_count=2 and s.total_tokens_est>0 and s.rolling_summary is not null)::int summarized,
  count(m.id) filter(where m.user_id<>expected.uid or s.user_id<>expected.uid)::int owner_mismatches,
  count(m.id) filter(where m.role='assistant' and cardinality(m.followups)=3)::int with_chips
  from unnest($1::uuid[],$2::uuid[]) expected(id,uid) join public.chat_sessions s on s.id=expected.id
  join public.chat_messages m on m.session_id=s.id`,
      [actors.map((a) => a.sessionId), actors.map((a) => a.uid)],
    );
    const counts = counted.rows[0],
      final = await status();
    const report = {
      observedAt: new Date().toISOString(),
      scope:
        'Two simultaneous-request waves against a local production build. Real GoTrue, PostgREST and PostgreSQL. Synthetic Gemini SSE. No hosted load.',
      identities,
      postgrestPool: Number(process.env.PGRST_DB_POOL) || null,
      profile,
      chat,
      counts,
      syntheticCalls: final.calls - initial.calls,
      streamPeakSinceGatewayStart: final.peak,
    };
    console.log(counts, 'provider calls', report.syntheticCalls);
    mkdirSync('qa/private', { recursive: true });
    writeFileSync('qa/private/local-load-' + n + '.json', JSON.stringify(report, null, 2) + '\n');
    assert.equal(profile.complete, n);
    assert.equal(chat.complete, n);
    assert.equal(report.syntheticCalls, n);
    assert.deepEqual(counts, {
      sessions: n,
      messages: n * 2,
      summarized: n,
      owner_mismatches: 0,
      with_chips: n,
    });
  } finally {
    await db.end();
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : 'Load test failed');
  process.exitCode = 1;
});
