import { createHash, randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { ApiError, quotaClient, databaseError } from './http';

const WINDOW = 60_000,
  LIMIT = 20;

export class MemoryWindow {
  private buckets = new Map<string, number[]>();
  admit(keys: string[], now = Date.now()) {
    if (this.buckets.size > 2048)
      for (const [key, hits] of this.buckets) if (hits.at(-1)! <= now - WINDOW) this.buckets.delete(key);
    if (this.buckets.size >= 50000) return 60;
    const windows = keys.map((k) => (this.buckets.get(k) ?? []).filter((t) => t > now - WINDOW));
    const wait = Math.max(0, ...windows.map((w) => (w.length >= LIMIT ? w[0] + WINDOW - now : 0)));
    if (wait) return Math.ceil(wait / 1000);
    keys.forEach((k, i) => this.buckets.set(k, [...windows[i], now]));
    return 0;
  }
}
const memory = new MemoryWindow();
const digest = (v: string) => createHash('sha256').update(v).digest('hex');

// A shared Redis window is optional. Only opaque counters with 60s TTL leave
// the process. No prompts, IP strings, profile data or chat IDs are sent.
const lua = `local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
local wait=0
for _,key in ipairs(KEYS) do
 redis.call('ZREMRANGEBYSCORE',key,0,now-60000)
 if redis.call('ZCARD',key)>=20 then
  wait=math.max(wait,redis.call('ZRANGE',key,0,0,'WITHSCORES')[2]+60000-now)
 end
end
if wait>0 then return math.ceil(wait/1000) end
for _,key in ipairs(KEYS) do
 redis.call('ZADD',key,now,ARGV[1])
 redis.call('PEXPIRE',key,60000)
end
return 0`;
export async function admit(req: Request, uid: string, temporary: boolean) {
  const header = process.env.VERCEL ? 'x-vercel-forwarded-for' : 'x-forwarded-for';
  const forwarded = req.headers.get(header)?.split(',')[0].trim();
  const ip = forwarded && isIP(forwarded) ? forwarded : 'unavailable';
  const keys = ['u:' + digest(uid), 'i:' + digest(ip)];
  const url = process.env.KV_REST_API_URL,
    token = process.env.KV_REST_API_TOKEN;
  let wait: number;
  if (url && token) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', lua, '2', ...keys, randomUUID()]),
      signal: AbortSignal.timeout(3500),
      cache: 'no-store',
    });
    wait = (await resp.json()).result;
    if (!resp.ok || !Number.isInteger(wait))
      throw new ApiError(503, 'Traffic checks are temporarily unavailable.');
  } else {
    // No PostgREST writes of any kind for temporary chat. The local window
    // covers all three modes. Standard chat also has a cross-instance window.
    wait = memory.admit(keys);
    if (!temporary && !wait) {
      const { data, error } = await quotaClient().rpc('admit_chat', { p_user: keys[0], p_ip: keys[1] });
      databaseError(error);
      wait = data;
    }
  }
  if (wait > 0)
    throw new ApiError(
      429,
      `You’ve reached 20 requests in a minute. Try again in ${wait} seconds.`,
      wait,
    );
}
