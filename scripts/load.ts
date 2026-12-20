// This test is intentionally limited to loopback. Never point it at a hosted
// Supabase project or paid model API. Each virtual student has a real permanent Auth JWT.
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Agent, request } from 'node:http';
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
const rampMs = Number(process.env.QA_RAMP_MS || 0);
const warm = process.env.QA_WARM_HTTP === '1';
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
  const { data, error } = await client.auth.signUp({
    email: 'load-' + randomUUID() + '@example.com',
    password: randomUUID() + 'Aa1!',
  });
  if (error || !data.session || data.user?.is_anonymous !== false)
    throw new Error('Local GoTrue failed with ' + error?.status);
  return {
    uid: data.session.user.id,
    sessionId: randomUUID(),
    agent: new Agent({ keepAlive: true, maxSockets: 1 }),
    headers: {
      authorization: 'Bearer ' + data.session.access_token,
      'Content-Type': 'application/json',
      // Distinct loopback source identities emulate separate clients behind the local proxy.
      'x-forwarded-for': '127.1.' + Math.floor(i / 254) + '.' + (1 + (i % 254)),
    },
  };
}
type Actor = Awaited<ReturnType<typeof signIn>>;
// One connection per user. Test both a cold connection burst and a wave
// from students who already loaded the site. No application request retries.
function send(actor: Actor, path: string, body?: string) {
  return new Promise<{ reused: boolean; status: number; text: string }>((resolve, reject) => {
    const req = request(
      app + path,
      {
        agent: actor.agent,
        signal: AbortSignal.timeout(60000),
        method: body ? 'POST' : 'GET',
        headers: path.startsWith('/api/') ? actor.headers : {},
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (s) => {
          text += s;
        });
        res.on('error', reject);
        res.on('end', () => resolve({ reused: req.reusedSocket, status: res.statusCode ?? 0, text }));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
async function wave(actors: Actor[], route: 'profile' | 'chat') {
  const started = performance.now();
  const statuses: Record<string, number> = {};
  let complete = 0,
    reusedConnections = 0;
  const times = await Promise.all(
    actors.map(async (actor, i) => {
      if (rampMs)
        await new Promise((resolve) => setTimeout(resolve, Math.floor((i * rampMs) / actors.length)));
      const t = performance.now();
      let code = 'unknown';
      try {
        const res = await send(
          actor,
          '/api/' + route,
          route === 'chat'
            ? JSON.stringify({
                mode: 'personal',
                sessionId: actor.sessionId,
                newChat: true,
                questionId: randomUUID(),
                answerId: randomUUID(),
                text: 'Make a study plan ' + run + ' ' + i,
                adult: true,
                webSearch: false,
              })
            : undefined,
        );
        if (res.reused) reusedConnections++;
        code = String(res.status);
        const body = res.text;
        if (res.status === 200) {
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
        const cause = e instanceof Error ? (e.cause ?? e) : null;
        code =
          cause && typeof cause === 'object' && 'code' in cause
            ? String(cause.code)
            : e instanceof Error
              ? e.name
              : 'transport-error';
      }
      statuses[code] = (statuses[code] ?? 0) + 1;
      return performance.now() - t;
    }),
  );
  const result = {
    requests: actors.length,
    complete,
    reusedConnections,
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
  assert.ok(Number.isInteger(rampMs) && rampMs >= 0 && rampMs <= 5000);
  const status = async () => await (await fetch(provider + '/status', { redirect: 'error' })).json();
  const initial = await status();
  assert.equal(initial.transport, 'synthetic-loopback');
  const db = new Client();
  await db.connect();
  const actors: Actor[] = [];
  try {
    for (let i = 0; i < n; i += 16) {
      actors.push(
        ...(await Promise.all(Array.from({ length: Math.min(16, n - i) }, (_, j) => signIn(i + j)))),
      );
    }
    const identities = new Set(actors.map((a) => a.uid)).size;
    assert.equal(identities, n);
    console.log('Signed-in students', identities);
    if (warm) {
      for (let i = 0; i < actors.length; i += 40) {
        const responses = await Promise.all(actors.slice(i, i + 40).map((a) => send(a, '/icon.svg')));
        assert.ok(responses.every((r) => r.status === 200));
      }
    }
    const profile = await wave(actors, 'profile');
    // Check the pool during generation itself. A successful HTTP response
    // alone cannot show whether a database transaction spanned the stream.
    let streaming = true;
    const samples: { streams: number; transactions: number; idleInTransaction: number }[] = [];
    const measure = async () => {
      while (streaming) {
        const { active } = await status();
        if (active > 0) {
          const { rows } = await db.query(`select
            count(*) filter (where xact_start is not null)::int transactions,
            count(*) filter (where state like 'idle in transaction%')::int as "idleInTransaction"
            from pg_stat_activity where datname=current_database() and application_name like 'PostgREST%'`);
          samples.push({ streams: active, ...rows[0] });
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    };
    const [chat] = await Promise.all([
      wave(actors, 'chat').finally(() => {
        streaming = false;
      }),
      measure(),
    ]);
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
        'Two concurrent request waves against a local production build. Real GoTrue, PostgREST and PostgreSQL. Synthetic Gemini SSE. No hosted load.',
      waveRampMs: rampMs,
      preloadIcon: warm,
      identities,
      accountType: 'email',
      postgrestPool: Number(process.env.PGRST_DB_POOL) || null,
      profile,
      chat,
      counts,
      syntheticCalls: final.calls - initial.calls,
      streamPeakSinceGatewayStart: final.peak,
      streamingSamples: samples.length,
      withAllStreamsOpen: samples.filter((s) => s.streams === n).length,
      withAllStreamsOpenAndNoTransactions: samples.filter((s) => s.streams === n && s.transactions === 0)
        .length,
      maxIdleInTransaction: samples.length ? Math.max(...samples.map((s) => s.idleInTransaction)) : null,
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
    actors.forEach((actor) => actor.agent.destroy());
    await db.end();
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : 'Load test failed');
  process.exitCode = 1;
});
