import { z } from 'zod';
import { body, cursorFilter, databaseError, page, response, route } from '@/lib/server/http';
import { memorySchema } from '@/lib/validation';

export const GET = route(async (req, { db, uid }) => {
  const cursor = cursorFilter(new URL(req.url).searchParams.get('cursor'));
  const query = db
    .from('user_memories')
    .select('id,memory_key,category,fact_text,updated_at,created_at')
    .eq('user_id', uid)
    .eq('is_active', true)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(50);
  if (cursor) query.or(cursor);
  const { data, error } = await query;
  databaseError(error);
  return response(page(data ?? [], 50));
});
export const PATCH = route(async (req, { db }) => {
  const { id, fact_text } = await body(
    req,
    memorySchema.pick({ fact_text: true }).extend({ id: z.uuid() }),
  );
  const { error } = await db.rpc('manage_student_memory', {
    p_action: 'edit',
    p_id: id,
    p_text: fact_text,
  });
  databaseError(error);
  return response({ ok: true });
});
export const DELETE = route(async (req, { db }) => {
  const p = await body(
    req,
    z.union([z.object({ id: z.uuid() }).strict(), z.object({ clear: z.literal(true) }).strict()]),
  );
  const { error } = await db.rpc(
    'manage_student_memory',
    'id' in p ? { p_action: 'delete', p_id: p.id } : { p_action: 'clear' },
  );
  databaseError(error);
  return response({ ok: true });
});
