'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { accountOf, authReturn, cleanAuthReturn, returnNotice, type Account } from '@/lib/account';
import { client } from '@/lib/client';
import Landing from './Landing';
import Mark from './Mark';

function Loading() {
  return (
    <main className="entry-loading" role="status">
      <Mark size={39} />
      Opening Abstract AI…
    </main>
  );
}
const Advisor = dynamic(() => import('./Advisor'), { loading: Loading, ssr: false });

export default function Entry() {
  const [account, setAccount] = useState<Account | null | undefined>();
  const [notice, setNotice] = useState('');
  const [legacy, setLegacy] = useState(false);

  useEffect(() => {
    let mounted = true,
      revision = 0,
      cachedID = '';
    let unsubscribe: (() => void) | undefined;
    const incoming = authReturn();
    let pending = incoming.callback;
    function reset() {
      if (cachedID) {
        try {
          localStorage.removeItem('abstract.profile.' + cachedID);
          localStorage.removeItem('abstract.adult-demo.' + cachedID);
        } catch {}
      }
      cachedID = '';
      setLegacy(false);
      setAccount(null);
    }
    try {
      const auth = client().auth;
      async function restore() {
        const rev = ++revision;
        const current = () => mounted && rev === revision;
        try {
          const { data, error } = await auth.getSession();
          if (!current()) return;
          const candidate = data.session?.user;
          if (pending) {
            pending = false;
            cleanAuthReturn();
            setNotice(
              returnNotice(incoming.errorCode, incoming.google, !candidate || !!candidate.is_anonymous),
            );
          }
          if (error) throw error;
          if (!candidate || candidate.is_anonymous) {
            reset();
            setLegacy(!!candidate);
            return;
          }
          // Only open the workspace for a user verified by Supabase Auth.
          // Local browser state alone never grants access to the data API.
          const { data: verified, error: failure } = await auth.getUser();
          if (!current()) return;
          if (
            failure ||
            !verified.user ||
            verified.user.id !== candidate.id ||
            verified.user.is_anonymous !== false
          )
            throw new Error('Session unavailable');
          cachedID = verified.user.id;
          setNotice('');
          setLegacy(false);
          setAccount(accountOf(verified.user));
        } catch {
          if (current()) {
            reset();
            setNotice('We couldn’t verify your session. Check your connection and sign in again.');
          }
        }
      }
      const { data } = auth.onAuthStateChange((event, session) => {
        if (!mounted || event === 'INITIAL_SESSION') return;
        if (event === 'SIGNED_OUT') {
          ++revision;
          reset();
          setNotice('');
          return;
        }
        if (
          event === 'USER_UPDATED' ||
          (event === 'SIGNED_IN' && session && session.user.id !== cachedID)
        ) {
          if (cachedID && session?.user.id !== cachedID) reset();
          // Run only after Supabase releases its auth lock.
          setTimeout(() => {
            if (mounted) void restore();
          }, 0);
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
      void restore();
    } catch {
      setAccount(null);
      setNotice('Sign-in isn’t configured for this deployment yet.');
    }
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) location.reload();
    };
    window.addEventListener('pageshow', restored);
    return () => {
      mounted = false;
      unsubscribe?.();
      window.removeEventListener('pageshow', restored);
    };
  }, []);

  if (account) return <Advisor key={account.id} account={account} />;
  return <Landing checking={account === undefined} notice={notice} legacy={legacy} />;
}
