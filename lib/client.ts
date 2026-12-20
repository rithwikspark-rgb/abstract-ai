'use client';

import { createClient, type SupabaseClient, type Session } from '@supabase/supabase-js';
import { profileSchema, type ChatInput } from './validation';
import type { Message, Profile } from './types';

let authClient: SupabaseClient | undefined;
let signingIn: Promise<Session> | undefined;
export function client() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key)
    throw new Error('Supabase isn’t configured. Add the public project URL and key to connect.');
  return (authClient ??= createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  }));
}

async function signIn(): Promise<Session> {
  const auth = client().auth;
  const {
    data: { session },
    error,
  } = await auth.getSession();
  if (session?.user.is_anonymous === false) return session;
  if (error) throw new Error('We couldn’t restore your session. Check your connection and retry.');
  throw new Error('Sign in to open your student workspace.');
}
export function authenticate() {
  return (signingIn ??= signIn().finally(() => {
    signingIn = undefined;
  }));
}
export const defaults: Profile = {
  display_name: null,
  highest_education: null,
  currently_studying: false,
  current_course: null,
  current_institution: null,
  current_year: null,
  current_city: null,
  career_goal: null,
  learning_mode: null,
  target_degree: null,
  interests: [],
  preferred_locations: [],
  annual_budget_inr: null,
  exam_scores: {},
  personalized_mode: true,
  onboarding_complete: false,
  auto_memory_enabled: true,
};
export function cachedProfile(id: string) {
  try {
    const cached = localStorage.getItem('abstract.profile.' + id);
    if (cached) return profileSchema.parse(JSON.parse(cached));
  } catch {}
  return null;
}
export function cacheProfile(id: string, profile: Profile) {
  try {
    localStorage.setItem('abstract.profile.' + id, JSON.stringify(profile));
  } catch {}
}
export function messageOf(e: unknown) {
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}
async function request(path: string, method: string, data?: unknown, signal?: AbortSignal) {
  const session = await authenticate();
  let raw: BodyInit | undefined = data == null ? undefined : JSON.stringify(data);
  let type = 'application/json';
  if (raw && new Blob([raw]).size > 4_300_000) {
    if (typeof CompressionStream !== 'undefined') {
      raw = await new Response(
        new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip')),
      ).blob();
      type = 'application/gzip';
    }
    if (new Blob([raw]).size > 4_300_000)
      throw new Error('Conversation and files exceed the upload limit. Try a smaller attachment.');
  }
  const send = () =>
    fetch('/api/' + path, {
      method,
      cache: 'no-store',
      signal,
      headers: { Authorization: 'Bearer ' + session.access_token, 'Content-Type': type },
      body: raw,
    });
  // A connection reset on an initial profile/history read is safe to retry.
  // Never replay a chat, tool save or any other write automatically.
  const read = async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await send();
        if (attempt >= 2 || ![502, 503, 504].includes(result.status)) return result;
        await result.body?.cancel();
      } catch (e) {
        if (attempt >= 2 || signal?.aborted || !(e instanceof TypeError)) throw e;
      }
      await new Promise((resolve) => setTimeout(resolve, (220 + Math.random() * 290) * 2 ** attempt));
    }
  };
  const res = await (method === 'GET' ? read() : send());
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new Error(payload?.error || 'Unable to reach the service. Please try again.');
  }
  return res;
}
export async function api<T = unknown>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await request(path, method, data);
  return response.json();
}
export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'status'; message: string }
  | { type: 'preparing' }
  | { type: 'ping' }
  | { type: 'error'; message: string; checkHistory?: boolean; content?: string }
  | { type: 'done'; message: Message; saved: boolean };
export async function streamChat(
  input: ChatInput,
  signal: AbortSignal,
  receive: (e: StreamEvent) => void,
) {
  const res = await request('chat', 'POST', input, signal);
  if (!res.body) throw new Error('The answer stream is unavailable. Try again.');
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '',
    finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        const event = JSON.parse(line) as StreamEvent;
        if (event.type === 'done' || event.type === 'error') finished = true;
        if (!signal.aborted) receive(event);
      }
    }
    if (!finished && !signal.aborted)
      throw new Error('The answer stopped unexpectedly. Reopen the chat to check what was saved.');
  } finally {
    reader.releaseLock();
  }
}
