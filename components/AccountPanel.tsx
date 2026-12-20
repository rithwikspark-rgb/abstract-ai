'use client';

import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, LogOut, Mail } from 'lucide-react';
import { client, messageOf } from '@/lib/client';
import { beginGoogle, type GoogleAction } from '@/lib/account';

export default function AccountPanel({
  hasGuestData,
  callbackNotice,
}: {
  hasGuestData: boolean;
  callbackNotice?: string;
}) {
  const [email, setEmail] = useState('');
  const [account, setAccount] = useState<{ email: string; google: boolean } | null | undefined>();
  const [notice, setNotice] = useState(callbackNotice ?? '');
  const [busy, setBusy] = useState(false);
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    let mounted = true;
    client()
      .auth.getSession()
      .then(({ data }) => {
        const user = data.session?.user;
        if (mounted)
          setAccount(
            user && !user.is_anonymous
              ? {
                  email: user.email ?? 'Signed in',
                  google: !!user.identities?.some((i) => i.provider === 'google'),
                }
              : null,
          );
      })
      .catch(() => {
        if (mounted) setAccount(null);
      });
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener('pageshow', onShow);
    return () => {
      mounted = false;
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  async function google(action: GoogleAction) {
    if (busy) return;
    setNotice('');
    if (action === 'signin' && hasGuestData && !switching) {
      setSwitching(true);
      return;
    }
    setBusy(true);
    try {
      await beginGoogle(action);
    } catch (e) {
      setNotice(messageOf(e));
      setBusy(false);
    }
  }
  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      const auth = client().auth;
      const {
        data: { session },
      } = await auth.getSession();
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) throw error;
      if (session)
        try {
          localStorage.removeItem('abstract.profile.' + session.user.id);
        } catch {}
      location.replace('/');
    } catch {
      setNotice('Couldn’t sign out. Check your connection and try again.');
      setBusy(false);
    }
  }
  async function connect(existing: boolean) {
    if (!email || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const auth = client().auth;
      const { error } = existing
        ? await auth.signInWithOtp({
            email,
            options: { shouldCreateUser: false, emailRedirectTo: location.origin + '/' },
          })
        : await auth.updateUser({ email }, { emailRedirectTo: location.origin + '/' });
      if (error) throw new Error('Couldn’t send a link. Check the address and try again later.');
      setNotice('Check your inbox. Open the confirmation link in this browser.');
    } catch (e) {
      setNotice(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  const googleButton = (action: GoogleAction) => (
    <button type="button" className="google-button" disabled={busy} onClick={() => void google(action)}>
      <img src="/google-mark.png" alt="" width="20" height="20" />
      {action === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}
    </button>
  );
  if (account === undefined)
    return (
      <p className="help" role="status">
        Checking your account…
      </p>
    );
  return (
    <section className="account" aria-label="Your account">
      {account ? (
        <>
          <div className="account-connected">
            <CheckCircle2 aria-hidden size={21} />
            <h3>{account.google ? 'Signed in with Google' : 'Connected account'}</h3>
          </div>
          <p className="account-address">{account.email}</p>
          <p className="help">
            Open this account on another device to see your saved chats, profile and tools.
          </p>
          <button type="button" className="quiet-btn" disabled={busy} onClick={signOut}>
            <LogOut size={16} />
            Sign out on this device
          </button>
        </>
      ) : switching ? (
        <div>
          <h3>Open a different workspace?</h3>
          <p className="help">
            Signing in opens the chats saved to your Google account. You’ll lose access to the guest
            workspace on this device. To keep your guest chats, sign up with a new Google account
            instead.
          </p>
          <div className="account-actions">
            {googleButton('signin')}
            <button
              type="button"
              className="quiet-btn"
              disabled={busy}
              onClick={() => setSwitching(false)}
            >
              Go back
            </button>
          </div>
        </div>
      ) : (
        <>
          <h3>Keep your chats on any device</h3>
          <p className="help">
            New here? Sign up to keep your guest chats, profile and saved tools. Already have an account?
            Sign in to return to it.
          </p>
          <div className="account-actions">
            {googleButton('signup')}
            {googleButton('signin')}
          </div>
          <p className="account-info">
            Google shares your email and basic profile for sign-in. This demo is for adults aged 18 and
            over.{' '}
            <a href="/privacy" target="_blank" rel="noopener noreferrer">
              Privacy details
            </a>
          </p>
          <details className="email-account">
            <summary>
              <Mail size={16} />
              Use an email link
            </summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connect(false);
              }}
            >
              <label>
                Email address
                <input
                  type="email"
                  required
                  placeholder="you@example.com"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <button type="submit" disabled={busy} className="primary-btn">
                Link email
              </button>
            </form>
            <p className="help">
              Already linked an email? Signing in will replace your guest session. Your guest chats won’t
              be merged.
            </p>
            <button
              type="button"
              disabled={busy || !email}
              className="text-btn"
              onClick={() => connect(true)}
            >
              Send sign-in link
              <ArrowRight size={16} />
            </button>
          </details>
        </>
      )}
      {(notice || busy) && <p role="status">{busy ? 'Connecting…' : notice}</p>}
    </section>
  );
}
