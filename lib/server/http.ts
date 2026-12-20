import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}
export const noCache = { 'Cache-Control': 'private, no-store, max-age=0', Vary: 'Authorization' };
export function response(data: unknown, status = 200) {
  return Response.json(data, { status, headers: noCache });
}
export function handleError(error: unknown) {
  if (error instanceof z.ZodError || error instanceof SyntaxError)
    return response({ error: 'Please check the request and try again.' }, 400);
  if (error instanceof ApiError)
    return Response.json(
      { error: error.message },
      {
        status: error.status,
        headers: {
          ...noCache,
          ...(error.retryAfter ? { 'Retry-After': String(error.retryAfter) } : {}),
        },
      },
    );
  return response({ error: 'The service could not finish this request. Try again in a moment.' }, 503);
}
export async function body<T>(req: Request, schema: z.ZodType<T>, limit = 65536): Promise<T> {
  const compressed = req.headers.get('content-type') === 'application/gzip';
  if (!compressed && !req.headers.get('content-type')?.startsWith('application/json'))
    throw new ApiError(415, 'A JSON request is required.');
  const maxWire = Math.min(4_400_000, limit);
  const tooBig = new ApiError(413, 'This request is too large. Try fewer or smaller files.');
  if (Number(req.headers.get('content-length')) > maxWire) throw tooBig;
  const reader = req.body?.getReader();
  if (!reader) throw new ApiError(400, 'Request body is missing.');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxWire) {
      await reader.cancel();
      throw tooBig;
    }
    chunks.push(value);
  }
  let data: Uint8Array = Buffer.concat(chunks);
  if (compressed) {
    try {
      data = gunzipSync(data, { maxOutputLength: limit });
    } catch {
      throw new ApiError(400, 'Unable to read the compressed conversation.');
    }
  }
  return schema.parse(JSON.parse(new TextDecoder().decode(data)));
}

const config = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
let verifier: SupabaseClient | undefined, limiter: SupabaseClient | undefined;
export function quotaClient() {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new ApiError(503, 'The traffic limiter is not configured.');
  return (limiter ??= createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, secret, { auth: config }));
}
export type Identity = { uid: string; db: SupabaseClient };
export async function identify(req: Request): Promise<Identity> {
  const token = req.headers.get('authorization')?.match(/^Bearer ([\w.-]+)$/i)?.[1];
  if (!token || token.length > 8500)
    throw new ApiError(401, 'Please reopen the app to start a session.');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new ApiError(503, 'Supabase is not configured.');
  verifier ??= createClient(url, key, { auth: config });
  const { data, error } = await verifier.auth.getClaims(token);
  const claims = data?.claims;
  if (
    error ||
    claims?.role !== 'authenticated' ||
    claims.is_anonymous !== false ||
    !z.uuid().safeParse(claims.sub).success
  )
    throw new ApiError(401, 'Your session expired. Refresh to sign in again.');
  // Bind this request's JWT on every Data API call so that Postgres RLS applies.
  const db = createClient(url, key, { auth: config, accessToken: async () => token });
  return { uid: claims.sub, db };
}
export function databaseError(err: { code?: string } | null) {
  if (!err) return;
  if (err.code === 'PGRST116' || err.code === 'PT404')
    throw new ApiError(404, 'This item is no longer available.');
  if (err.code === '42501') throw new ApiError(403, 'This conversation is unavailable.');
  if (err.code === 'PT409' || err.code === '23505')
    throw new ApiError(409, 'This chat changed. Reopen it before sending your next message.');
  if (err.code?.startsWith('22') || err.code === '23514')
    throw new ApiError(400, 'A value is too large or invalid. Please check your entries.');
  throw new ApiError(503, 'Could not reach your saved data. Please try again.');
}
export function route(handler: (req: Request, identity: Identity) => Promise<Response>) {
  return async function (req: Request) {
    try {
      return await handler(req, await identify(req));
    } catch (e) {
      return handleError(e);
    }
  };
}

export function cursorFilter(value: string | null) {
  if (!value) return undefined;
  const match = value.match(
    /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d))\|([0-9a-f-]{36})$/i,
  );
  if (!match || !Number.isFinite(Date.parse(match[1])) || !z.uuid().safeParse(match[2]).success)
    throw new ApiError(400, 'This page link has expired.');
  return `created_at.lt.${match[1]},and(created_at.eq.${match[1]},id.lt.${match[2]})`;
}
export function page<T extends { created_at: string; id: string }>(items: T[], limit: number) {
  const tail = items.at(-1);
  return { items, cursor: items.length === limit && tail ? tail.created_at + '|' + tail.id : null };
}
