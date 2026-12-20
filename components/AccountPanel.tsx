'use client';

import { useState } from 'react';
import { CheckCircle2, LogOut } from 'lucide-react';
import type { Account } from '@/lib/account';
import { client } from '@/lib/client';

export default function AccountPanel({ account }: { account: Account }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  async function signOut() {
    if (busy) return;
    setBusy(true);
    try {
      const { error } = await client().auth.signOut({ scope: 'local' });
      if (error) throw error;
      try {
        localStorage.removeItem('abstract.profile.' + account.id);
      } catch {}
      // Entry handles SIGNED_OUT synchronously in every open tab. A second
      // navigation here could interrupt the next account's sign-in.
    } catch {
      setNotice('Couldn’t sign out. Check your connection and try again.');
      setBusy(false);
    }
  }
  return (
    <section className="account" aria-label="Your account">
      <div className="account-connected">
        <CheckCircle2 aria-hidden size={21} />
        <h3>{account.google ? 'Signed in with Google' : 'Signed in with email'}</h3>
      </div>
      <p className="account-address">
        <strong>{account.name}</strong>
        <br />
        {account.email}
      </p>
      <p className="help">
        Your profile, saved chats and tools are available when you sign in on another device.
      </p>
      <button type="button" className="quiet-btn" disabled={busy} onClick={signOut}>
        <LogOut size={16} />
        Sign out on this device
      </button>
      {notice && <p role="alert">{notice}</p>}
    </section>
  );
}
