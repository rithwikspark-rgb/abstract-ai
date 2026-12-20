// Local end-to-end test of the context boundary. No hosted requests.
import { createClient } from '@supabase/supabase-js';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { contextFor } from '../lib/server/context';
import { estimateTokens } from '../lib/context';
import { inputSchema } from '../lib/validation';

async function verify() {
  const {
    NEXT_PUBLIC_SUPABASE_URL: url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: key,
    GOOGLE_GEMINI_BASE_URL: provider,
    QA_URL: app,
  } = process.env;
  assert.equal(url, 'http://127.0.0.1:56195');
  assert.equal(provider, 'http://127.0.0.1:56196');
  assert.equal(app, 'http://127.0.0.1:3100');
  const status = async () => (await fetch(provider + '/status', { redirect: 'error' })).json();
  const start = await status();
  assert.equal(start.transport, 'synthetic-loopback');
  const db = createClient(url!, key!, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await db.auth.signUp({
    email: 'student-' + randomUUID() + '@example.com',
    password: randomUUID() + 'Aa1!',
    options: { data: { full_name: 'Sample Student' } },
  });
  assert.equal(error, null);
  assert.ok(data.session && data.user?.is_anonymous === false);
  const uid = data.user.id;
  const headers = { Authorization: 'Bearer ' + data.session.access_token };
  const sessionId = randomUUID(),
    temporaryId = randomUUID();
  const seeded = await db
    .from('chat_sessions')
    .insert({ id: sessionId, user_id: uid, title: 'Synthetic boundary test' });
  assert.equal(seeded.error, null);
  const history = Array.from({ length: 250 }, (_, i) => {
    const role = i % 2 ? 'assistant' : 'user';
    const content = (String(i) + (i === 30 ? ' violet notebook' : '') + ' ').padEnd(16_000, 'study ');
    return { role, content };
  });
  for (let offset = 0; offset < history.length; offset += 25) {
    const rows = history.slice(offset, offset + 25).map(({ role, content }, i) => ({
      role,
      content,
      session_id: sessionId,
      user_id: uid,
      token_estimate: estimateTokens(content),
      created_at: new Date(1_700_000_000_000 + offset + i).toISOString(),
    }));
    const saved = await db.from('chat_messages').insert(rows);
    assert.equal(saved.error, null);
  }
  const read = async () => {
    const { data, error } = await db
      .from('chat_sessions')
      .select('message_count,total_tokens_est')
      .eq('id', sessionId)
      .single();
    assert.equal(error, null);
    return data!;
  };
  const first = await read();
  assert.equal(first.total_tokens_est, 1_000_000);
  const input = inputSchema.parse({
    mode: 'general',
    newChat: false,
    text: 'What did I use?',
    adult: true,
    sessionId,
    questionId: randomUUID(),
    answerId: randomUUID(),
    webSearch: false,
  });
  const { active } = await contextFor({ db, uid }, input, estimateTokens(input.text));
  assert.equal(active.count, 250);
  assert.equal(active.tokens, 896_000);
  assert.equal(active.history.length, 224);
  assert.equal(active.history[0].content, history[26].content);
  assert.ok(active.trimmed);
  const visible = await fetch(app + '/api/sessions?id=' + sessionId, { headers, redirect: 'error' });
  assert.ok(visible.ok);
  const { items, cursor } = await visible.json();
  assert.equal(items.length, 40);
  assert.ok(cursor && items.every((v: { content: string }) => !v.content.includes('violet notebook')));
  async function chat(temp: boolean) {
    const payload = JSON.stringify(
      temp
        ? {
            ...input,
            mode: 'temporary',
            newChat: true,
            sessionId: temporaryId,
            questionId: randomUUID(),
            answerId: randomUUID(),
            messages: history,
          }
        : input,
    );
    const res = await fetch(app + '/api/chat', {
      method: 'POST',
      redirect: 'error',
      headers: { ...headers, 'Content-Type': temp ? 'application/gzip' : 'application/json' },
      body: temp ? new Uint8Array(gzipSync(payload)) : payload,
      signal: AbortSignal.timeout(90000),
    });
    assert.equal(res.status, 200);
    const last = JSON.parse((await res.text()).trim().split('\n').at(-1)!);
    assert.equal(last.type, 'done');
    assert.equal(last.saved, !temp);
    assert.match(last.message.content, /violet notebook/);
    assert.match(last.message.warning, /context limit/);
    return { saved: last.saved, recalledOutsideUI: true, clippingNotice: true };
  }
  const general = await chat(false);
  const after = await read();
  assert.equal(after.message_count, 252);
  const temporary = await chat(true);
  assert.deepEqual(await read(), after);
  const absent = await db.from('chat_sessions').select('id').eq('id', temporaryId);
  assert.equal(absent.error, null);
  assert.deepEqual(absent.data, []);
  const final = await status();
  assert.ok(final.counts >= start.counts + 2);
  const report = {
    observedAt: new Date().toISOString(),
    scope:
      'Local Next.js, real Auth and PostgREST, synthetic model and token counter. No hosted inference.',
    seededMessages: first.message_count,
    estimatedHistoryTokens: first.total_tokens_est,
    displayed: items.length,
    packed: active.history.length,
    packedEstimate: active.tokens,
    general,
    temporary,
    temporarySessionRows: absent.data!.length,
    tokenCountCalls: final.counts - start.counts,
  };
  mkdirSync('qa/private', { recursive: true });
  writeFileSync('qa/private/local-context.json', JSON.stringify(report, null, 2) + '\n');
  console.log(report);
}
verify().catch((e) => {
  console.error(e instanceof Error ? e.message.slice(0, 240) : 'Context check failed');
  process.exitCode = 1;
});
