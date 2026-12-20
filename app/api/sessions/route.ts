import { z } from 'zod';
import { body, cursorFilter, databaseError, page, response, route } from '@/lib/server/http';

export const GET = route(async (req, { uid, db }) => {
  const params = new URL(req.url).searchParams;
  const id = params.get('id'),
    cursor = cursorFilter(params.get('cursor'));
  if (id) {
    const query = db
      .from('chat_messages')
      .select(
        'id,role,content,created_at,web_search_used,personalized_used,attachments_meta,sources,followups,widgets_payload,grounding_entry,model,warning',
      )
      .eq('user_id', uid)
      .eq('session_id', z.uuid().parse(id))
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(40);
    if (cursor) query.or(cursor);
    const { data, error } = await query;
    databaseError(error);
    const result = page(data ?? [], 40);
    result.items.reverse();
    return response(result);
  }
  const query = db
    .from('chat_sessions')
    .select('id,title,created_at,updated_at,message_count')
    .eq('user_id', uid)
    .is('deleted_at', null)
    .eq('is_archived', false)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(25);
  if (cursor) query.or(cursor);
  const { data, error } = await query;
  databaseError(error);
  return response(page(data ?? [], 25));
});
export const PATCH = route(async (req, { uid, db }) => {
  const { id, title } = await body(
    req,
    z.object({ id: z.uuid(), title: z.string().trim().min(1).max(200) }),
  );
  const { error } = await db
    .from('chat_sessions')
    .update({ title })
    .eq('user_id', uid)
    .eq('id', id)
    .select('id')
    .single();
  databaseError(error);
  return response({ ok: true });
});
export const DELETE = route(async (req, { uid, db }) => {
  const { id } = await body(req, z.object({ id: z.uuid() }));
  const { error } = await db
    .from('chat_sessions')
    .delete()
    .eq('user_id', uid)
    .eq('id', id)
    .select('id')
    .single();
  databaseError(error);
  return response({ ok: true });
});
