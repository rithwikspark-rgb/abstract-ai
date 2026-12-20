import { z } from 'zod';
import { body, cursorFilter, databaseError, page, response, route } from '@/lib/server/http';
import { widgetSchema } from '@/lib/validation';

export const GET = route(async (req, { db, uid }) => {
  const cursor = cursorFilter(new URL(req.url).searchParams.get('cursor'));
  const query = db
    .from('saved_student_tools')
    .select('id,label,payload,created_at')
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(25);
  if (cursor) query.or(cursor);
  const { data, error } = await query;
  databaseError(error);
  const result = page(data ?? [], 25);
  // Direct Data API clients may have saved older or invalid widget shapes.
  result.items = result.items.flatMap((row) => {
    const parsed = widgetSchema.safeParse(row.payload);
    return parsed.success ? [{ ...row, payload: parsed.data }] : [];
  });
  return response(result);
});
export const POST = route(async (req, { uid, db }) => {
  const widget = await body(req, widgetSchema, 31000);
  const label =
    widget.type === 'college_comparison'
      ? widget.colleges.map((c) => c.name).join(' vs ')
      : widget.defaults.college_name || widget.defaults.course_name || widget.title;
  const { data, error } = await db
    .from('saved_student_tools')
    .insert({ user_id: uid, label: label.slice(0, 180), payload: widget, tool_type: widget.type })
    .select('id')
    .single();
  databaseError(error);
  return response(data, 201);
});
export const DELETE = route(async (req, { uid, db }) => {
  const { id } = await body(req, z.object({ id: z.uuid() }));
  const { error } = await db
    .from('saved_student_tools')
    .delete()
    .eq('user_id', uid)
    .eq('id', id)
    .select('id')
    .single();
  databaseError(error);
  return response({ ok: true });
});
