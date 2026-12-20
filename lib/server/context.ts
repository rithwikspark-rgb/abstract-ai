import { type Identity, ApiError, databaseError, cursorFilter } from './http';
import { profileSchema, type ChatInput } from '../validation';
import { ACTIVE_BUDGET, packHistory, costOf, type HistoryTurn } from '../context';
import type { Runtime } from '../prompts/abstractSystemPrompt';

async function remembered({ db, uid }: Identity, sessionId: string) {
  const [student, memories, sessions] = await Promise.all([
    db.from('user_profiles').select('*').eq('user_id', uid).single(),
    db
      .from('user_memories')
      .select('memory_key,category,fact_text')
      .eq('user_id', uid)
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(50),
    db
      .from('chat_sessions')
      .select('title,rolling_summary')
      .eq('user_id', uid)
      .neq('id', sessionId)
      .is('deleted_at', null)
      .eq('is_archived', false)
      .not('rolling_summary', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(15),
  ]);
  [student, memories, sessions].forEach((r) => databaseError(r.error));
  const profile = profileSchema.parse(student.data);
  if (!profile.personalized_mode)
    throw new ApiError(409, 'Your personalisation setting changed. Refresh to continue.');
  return {
    profile,
    memories: memories.data ?? [],
    summaries: sessions.data ?? [],
    version: profile.auto_memory_enabled ? (student.data.updated_at as string) : null,
  };
}

async function sessionHistory(identity: Identity, input: ChatInput, budget: number) {
  if (input.mode === 'temporary' || input.newChat) {
    return {
      ...packHistory(input.mode === 'temporary' ? input.messages : [], budget),
      count: 0,
      summary: null,
    };
  }
  const { uid, db } = identity;
  const personal = input.mode === 'personal';
  const session = await db
    .from('chat_sessions')
    .select(personal ? 'message_count,rolling_summary' : 'message_count')
    .eq('user_id', uid)
    .eq('id', input.sessionId)
    .is('deleted_at', null)
    .single();
  databaseError(session.error);
  const { message_count, rolling_summary } = session.data as unknown as {
    message_count: number;
    rolling_summary?: string;
  };
  const history: HistoryTurn[] = [];
  let left = budget,
    cursor: string | undefined;
  // UI pagination is intentionally separate. Use 200-row projections with
  // keyset pagination so no growing OFFSET or chat-wide JSON payload is needed.
  outer: while (history.length < message_count) {
    const query = db
      .from('chat_messages')
      .select('id,role,content,attachments_meta,token_estimate,created_at')
      .eq('user_id', uid)
      .eq('session_id', input.sessionId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(200);
    if (cursor) query.or(cursor);
    const { data, error } = await query;
    databaseError(error);
    if (!data?.length) break;
    for (const row of data) {
      const n = costOf(row);
      if (n > left) break outer;
      history.push(row);
      left -= n;
    }
    const last = data.at(-1)!;
    cursor = cursorFilter(last.created_at + '|' + last.id);
    if (data.length < 200) break;
  }
  const packed = packHistory(history.reverse(), budget);
  return {
    ...packed,
    trimmed: packed.history.length < message_count,
    count: message_count,
    summary: rolling_summary ?? null,
  };
}

export async function contextFor(identity: Identity, input: ChatInput, questionTokens: number) {
  const personal = input.mode === 'personal';
  const [active, details] = await Promise.all([
    sessionHistory(identity, input, ACTIVE_BUDGET - questionTokens),
    personal ? remembered(identity, input.sessionId) : null,
  ]);
  const runtime: Runtime = {
    mode: input.mode,
    search: false,
    profile: details?.profile,
    memories: details?.memories,
    summaries: details?.summaries,
    previousSummary: active.trimmed ? active.summary : null,
    updateSummary: active.count === 0 || (active.count + 2) % 4 === 0,
  };
  return { active, version: details?.version ?? null, runtime };
}
