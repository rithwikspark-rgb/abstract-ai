// Low-volume, authenticated check on an owned deployment. Supply a fresh,
// synthetic account. The account retains the three synthetic conversations.
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const base = process.env.QA_URL;
const account = process.env.QA_STUDENT_EMAIL,
  password = process.env.QA_STUDENT_PASSWORD;
if (
  !base ||
  !/^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(base) ||
  process.env.LIVE_QA !== 'synthetic' ||
  !account ||
  !password
)
  throw Error('Use an owned production alias, LIVE_QA=synthetic and a fresh synthetic account.');
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const {
  data: { session },
  error,
} = await db.auth.signInWithPassword({ email: account, password });
if (error || !session || session.user.is_anonymous) throw Error('Synthetic account sign-in failed');
const headers = { authorization: 'Bearer ' + session.access_token };
const tasks = ['linear algebra', 'creative writing', 'geography'].map((subject) => ({
  mode: 'general',
  sessionId: randomUUID(),
  newChat: true,
  questionId: randomUUID(),
  answerId: randomUUID(),
  adult: true,
  webSearch: false,
  text: 'Suggest two brief revision techniques for ' + subject + '.',
}));
const startedAt = new Date().toISOString();
const since = () => Math.round(performance.now());
async function profile() {
  const start = since();
  const response = await fetch(base + '/api/profile', {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  const data = await response.json();
  return {
    status: response.status,
    ok: response.ok && typeof data.auto_memory_enabled === 'boolean' && data.annual_budget_inr === null,
    ms: since() - start,
  };
}
async function chat(task) {
  const start = since();
  const response = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(task),
    redirect: 'error',
    signal: AbortSignal.timeout(175000),
  });
  const chunks = (await response.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const last = chunks.at(-1),
    chips = last.message?.followups?.length || 0;
  return {
    status: response.status,
    ok:
      response.ok &&
      last.type === 'done' &&
      last.saved === true &&
      !!last.message?.content &&
      chips >= 2 &&
      chips <= 3 &&
      chunks.some((chunk) => chunk.type === 'text'),
    model: last.message?.model,
    ms: since() - start,
  };
}
function summarize(wave) {
  const results = wave.map((r) =>
    r.status === 'fulfilled' ? r.value : { ok: false, status: 'connection error' },
  );
  const passed = results.filter((r) => r.ok);
  const timings = passed.map((r) => r.ms).sort((a, b) => a - b);
  return {
    requests: results.length,
    complete: passed.length,
    statuses: results.reduce((acc, v) => ({ ...acc, [v.status]: (acc[v.status] || 0) + 1 }), {}),
    medianMs: timings[Math.floor(timings.length / 2)],
    maxMs: timings.at(-1),
  };
}
const [profiles, chats] = await Promise.all([
  Promise.allSettled(Array.from({ length: 20 }, profile)),
  Promise.allSettled(tasks.map(chat)),
]);
const { data: rows, error: readError } = await db
  .from('chat_sessions')
  .select('id,user_id,message_count')
  .in(
    'id',
    tasks.map((t) => t.sessionId),
  );
const { data: messages, error: msgError } = await db
  .from('chat_messages')
  .select('id,session_id,user_id,role,followups,token_estimate')
  .in(
    'session_id',
    tasks.map((t) => t.sessionId),
  );
const report = {
  startedAt,
  scope:
    'One authenticated synthetic student, one simultaneous wave on the public Vercel alias with hosted Supabase and Gemini.',
  profiles: summarize(profiles),
  chats: summarize(chats),
  models: [...new Set(chats.map((r) => r.value?.model).filter(Boolean))],
  sessionPairs: rows?.filter((r) => r.message_count === 2 && r.user_id === session.user.id).length,
  verifiedMessages: messages?.filter(
    (m) =>
      m.user_id === session.user.id &&
      m.token_estimate > 0 &&
      tasks.some(
        (t) =>
          t.sessionId === m.session_id &&
          (m.role === 'user'
            ? t.questionId === m.id
            : m.role === 'assistant' && t.answerId === m.id && [2, 3].includes(m.followups?.length)),
      ),
  ).length,
  readbackErrors: Number(!!readError) + Number(!!msgError),
};
console.log(report);
mkdirSync('qa/private', { recursive: true });
writeFileSync('qa/private/hosted-readback.json', JSON.stringify(report, null, 2) + '\n');
assert.ok(
  report.profiles.complete === 20 &&
    report.chats.complete === 3 &&
    report.sessionPairs === 3 &&
    report.verifiedMessages === 6 &&
    !report.readbackErrors,
);
