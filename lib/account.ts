'use client';

import { client } from './client';
import type { User } from '@supabase/supabase-js';

export interface Account {
  id: string;
  name: string;
  initials: string;
  email: string;
  google: boolean;
}

// The name is presentation data only. Never use it for permission checks or
// as a system prompt field, and don't load third-party profile images.
type DisplayUser = Pick<User, 'id' | 'email' | 'user_metadata'> & {
  identities?: Pick<NonNullable<User['identities']>[number], 'provider' | 'identity_data'>[];
};
export function accountOf(user: DisplayUser): Account {
  const identity = user.identities?.find((item) => item.provider === 'google');
  const meta = user.user_metadata ?? {};
  const google = identity?.identity_data;
  const explicit = [google?.full_name, google?.name, meta.full_name, meta.name, meta.display_name].find(
    (value) => typeof value === 'string' && value.trim(),
  );
  const fallback = user.email
    ?.split('@')[0]
    .split('+')[0]
    .replace(/[._-]+/g, ' ')
    .replace(/\b\p{L}/gu, (s) => s.toUpperCase());
  const name = String(explicit || fallback || 'Student')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  const parts = name.split(' ').filter((s) => /[\p{L}\p{N}]/u.test(s));
  const initials =
    (parts.length > 1 ? [parts[0], parts.at(-1)!] : parts)
      .map((word) => Array.from(word)[0])
      .join('')
      .toLocaleUpperCase() || 'S';
  return { id: user.id, name, initials, email: user.email ?? '', google: !!identity };
}

export type GoogleAction = 'signup' | 'signin';
const pendingKey = 'abstract.pending-google';

export function googleOptions(origin: string) {
  return {
    provider: 'google' as const,
    options: {
      redirectTo: origin + '/',
      queryParams: { prompt: 'select_account' },
    },
  };
}

export async function beginGoogle(action: GoogleAction) {
  const auth = client().auth;
  const {
    data: { session },
    error,
  } = await auth.getSession();
  if (error) throw new Error('Please refresh this page to check your session.');
  const request = googleOptions(window.location.origin);
  const link = action === 'signup' && !!session?.user.is_anonymous;
  try {
    sessionStorage.setItem(pendingKey, action);
    // Linking keeps the guest UUID so Postgres ownership remains unchanged.
    // Signing in restores the selected account without copying guest data.
    const result = link ? await auth.linkIdentity(request) : await auth.signInWithOAuth(request);
    if (result.error || !result.data.url) throw new Error('redirect unavailable');
  } catch {
    try {
      sessionStorage.removeItem(pendingKey);
    } catch {}
    throw new Error(
      'Couldn’t open Google. Check your connection and allow site storage before trying again.',
    );
  }
}

export function authReturn() {
  const url = new URL(location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const errorCode =
    url.searchParams.get('error_code') ||
    hash.get('error_code') ||
    url.searchParams.get('error') ||
    hash.get('error');
  const callback = !!(errorCode || url.searchParams.has('code'));
  let google: string | null = null;
  try {
    google = sessionStorage.getItem(pendingKey);
  } catch {}
  return { callback, google, errorCode };
}

// Call only after Supabase has finished its PKCE session exchange.
export function cleanAuthReturn() {
  const url = new URL(location.href);
  for (const field of ['code', 'error', 'error_code', 'error_description', 'sb_flow_id'])
    url.searchParams.delete(field);
  if (/(?:^#|&)(?:error|error_code|error_description)=/.test(url.hash)) url.hash = '';
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  try {
    sessionStorage.removeItem(pendingKey);
  } catch {}
}

export function returnNotice(code: string | null, google: string | null, isGuest: boolean) {
  if (code === 'identity_already_exists' || code === 'email_exists')
    return 'This Google account is already linked. Choose Sign in with Google to open its saved chats.';
  if (code === 'access_denied') return 'Sign-in canceled. You can try again when you’re ready.';
  if (code || (google && isGuest)) return 'Sign-in didn’t finish. Try again in the same browser.';
  return '';
}
