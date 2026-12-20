import { body, databaseError, response, route } from '@/lib/server/http';
import { profileSchema } from '@/lib/validation';

export const GET = route(async (_, { uid, db }) => {
  const { data, error } = await db.from('user_profiles').select('*').eq('user_id', uid).single();
  databaseError(error);
  return response(profileSchema.parse(data));
});

export const PATCH = route(async (req, { uid, db }) => {
  const patch = await body(
    req,
    profileSchema
      .partial()
      .strict()
      .refine((p) => Object.keys(p).length > 0),
  );
  const { data, error } = await db
    .from('user_profiles')
    .update(patch)
    .eq('user_id', uid)
    .select()
    .single();
  databaseError(error);
  return response(profileSchema.parse(data));
});
export const POST = PATCH;
