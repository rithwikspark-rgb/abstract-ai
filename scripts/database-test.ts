// Integration checks for a disposable local Supabase stack.
import { strict as assert } from 'node:assert';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { contextFor } from '../lib/server/context';
import { inputSchema } from '../lib/validation';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
async function enroll() {
  const db = createClient(url!, key!, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await db.auth.signUp({
    email: 'student-' + randomUUID() + '@example.com',
    password: randomUUID() + 'Aa1!',
    options: { data: { full_name: 'Sample Student' } },
  });
  assert.equal(error, null);
  assert.ok(data.user && data.session && data.user.is_anonymous === false);
  return { db, uid: data.user.id };
}
async function verify() {
  assert.ok(key && url && /^http:\/\/127\.0\.0\.1:\d+$/.test(url), 'Run only on local Supabase');
  const guest = createClient(url!, key!, { auth: { autoRefreshToken: false, persistSession: false } });
  const sessionGuest = await guest.auth.signInAnonymously();
  assert.ok(sessionGuest.data.user?.is_anonymous);
  for (const table of [
    'user_profiles',
    'chat_sessions',
    'saved_student_tools',
    'user_memories',
    'chat_messages',
  ]) {
    const { data, error } = await guest.from(table).select('user_id');
    assert.equal(error, null);
    assert.deepEqual(data, []);
  }
  const blocked = await guest
    .from('chat_sessions')
    .insert({ user_id: sessionGuest.data.user.id, title: 'No guest access' });
  assert.equal(blocked.error?.code, '42501');
  if (process.env.QA_URL === 'http://127.0.0.1:3100') {
    for (const endpoint of ['profile', 'sessions', 'tools', 'memories', 'chat']) {
      const response: Response = await fetch(process.env.QA_URL + '/api/' + endpoint, {
        method: endpoint === 'chat' ? 'POST' : 'GET',
        redirect: 'error',
        headers: { authorization: 'Bearer ' + sessionGuest.data.session!.access_token },
      });
      assert.equal(response.status, 401);
    }
  }
  const [a, b] = await Promise.all([enroll(), enroll()]);
  assert.notEqual(a.uid, b.uid);
  const db = a.db;
  const readProfile = async () => {
    const { data, error } = await db.from('user_profiles').select().single();
    assert.equal(error, null);
    return data;
  };
  const initial = await readProfile();
  assert.equal(initial.user_id, a.uid);
  assert.equal(initial.auto_memory_enabled, true);
  const session = randomUUID();
  const args = (expected: number) => ({
    p_new: expected === 0,
    p_session: session,
    p_expected: expected,
    p_title: 'Local synthetic check',
    p_personalized: true,
    p_question: {
      id: randomUUID(),
      content: 'Question ' + expected,
      token_estimate: 4,
      attachments_meta: [],
    },
    p_answer: {
      id: randomUUID(),
      content: 'Answer ' + (expected + 1),
      token_estimate: 3,
      sources: [],
      followups: ['What comes next?', 'Where do I apply?'],
      widgets_payload: [],
      web_search_used: false,
      warning: 'Check official pages first.',
    },
    p_version: initial.updated_at,
    p_summary: 'Discussed engineering.',
    p_facts: [{ memory_key: 'subject', category: 'academics', fact_text: 'Engineering' }],
    p_patch: { current_course: '12th PCM', target_degree: null, annual_budget_inr: 350000 },
  });
  const first = args(0);
  const r = await db.rpc('save_chat_turn', first);
  assert.equal(r.error, null);
  assert.equal(r.data.updated, true);
  const replay = await db.rpc('save_chat_turn', first);
  assert.equal(replay.data?.duplicate, true);
  assert.equal((await readProfile()).annual_budget_inr, 350000);
  const sessionRow = async () => {
    const { data, error } = await db.from('chat_sessions').select().eq('id', session).single();
    assert.equal(error, null);
    return data;
  };
  const row = await sessionRow();
  assert.equal(row.message_count, 2);
  assert.equal(row.total_tokens_est, 7);
  assert.equal(row.rolling_summary, 'Discussed engineering.');
  const { data: answer } = await db
    .from('chat_messages')
    .select('warning,followups')
    .eq('role', 'assistant')
    .single();
  assert.equal(answer?.warning, first.p_answer.warning);
  assert.deepEqual(answer?.followups, first.p_answer.followups);
  const tool = await db.from('saved_student_tools').insert({
    user_id: a.uid,
    label: 'Sample',
    tool_type: 'fee_calculator',
    payload: { type: 'fee_calculator', defaults: {} },
  });
  assert.equal(tool.error, null);
  for (const table of [
    'chat_messages',
    'chat_sessions',
    'user_memories',
    'user_profiles',
    'saved_student_tools',
  ]) {
    const mine = await db.from(table).select('user_id');
    const theirs = await b.db.from(table).select('user_id');
    assert.equal(mine.error, null);
    assert.equal(theirs.error, null);
    assert.ok(mine.data?.length && mine.data.every((r) => r.user_id === a.uid));
    assert.equal(theirs.data?.length, table === 'user_profiles' ? 1 : 0);
    assert.ok(theirs.data?.every((r) => r.user_id === b.uid));
  }
  const readInput = (id: string) =>
    inputSchema.parse({
      mode: 'personal',
      text: 'What did we discuss?',
      webSearch: false,
      sessionId: id,
      questionId: randomUUID(),
      answerId: randomUUID(),
      newChat: id !== session,
      adult: true,
    });
  const across = await contextFor(a, readInput(randomUUID()), 10);
  assert.equal(across.runtime.summaries?.length, 1);
  assert.equal(across.runtime.memories?.length, 1);
  const active = await contextFor(a, readInput(session), 10);
  assert.equal(active.runtime.summaries?.length, 0);
  assert.equal(active.active.history.length, 2);
  assert.ok(active.version);
  const updates = await db
    .from('user_profiles')
    .update({ annual_budget_inr: 251000 })
    .eq('user_id', a.uid);
  assert.equal(updates.error, null);
  const stale = await db.rpc('save_chat_turn', { ...args(2), p_version: active.version });
  assert.equal(stale.error, null);
  assert.equal(stale.data.updated, false);
  assert.equal((await readProfile()).annual_budget_inr, 251000);
  const simultaneous = await Promise.all([
    db.rpc('save_chat_turn', args(4)),
    db.rpc('save_chat_turn', args(4)),
  ]);
  assert.equal(simultaneous.filter((r) => !r.error).length, 1);
  assert.equal(simultaneous.find((r) => r.error)?.error?.code, 'PT409');
  const many = Array.from({ length: 210 }, (_, i) => ({
    session_id: session,
    user_id: a.uid,
    content: 'Text ' + i,
    role: i % 2 ? 'assistant' : 'user',
    token_estimate: 3,
    created_at: new Date(Date.now() + 5000 + i).toISOString(),
  }));
  assert.equal((await db.from('chat_messages').insert(many)).error, null);
  const packed = await contextFor(a, readInput(session), 10);
  assert.equal(packed.active.history.length, 216);
  assert.equal(packed.active.history[0].content, 'Question 0');
  assert.equal(packed.active.history.at(-1)?.content, 'Text 209');
  assert.equal((await db.rpc('manage_student_memory', { p_action: 'clear' })).error, null);
  assert.equal((await sessionRow()).rolling_summary, null);
  assert.equal((await db.from('user_memories').select()).data?.length, 0);
  assert.equal((await db.from('chat_sessions').delete().eq('id', session)).error, null);
  assert.equal((await db.from('chat_messages').select()).data?.length, 0);
  console.log(
    'Passed account signup, guest exclusion, five-table RLS isolation, replay, counters, source notices, version checks, concurrent save, 216-message context, summary and deletion checks.',
  );
}
verify().catch((e) => {
  console.error('Database check failed', e instanceof Error ? e.message : 'check database settings');
  process.exitCode = 1;
});
