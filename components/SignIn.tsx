'use client';

import { useState } from 'react';
import { ArrowRight, Mail, Eye, EyeOff } from 'lucide-react';
import { beginGoogle, type GoogleAction } from '@/lib/account';
import { client, messageOf } from '@/lib/client';
import { Dialog } from './Dialog';

// Supabase's default mail delivery only reaches project team members.
// Offer public email registration after an SMTP provider is configured.
const emailDelivery = process.env.NEXT_PUBLIC_ENABLE_EMAIL_SIGNUP === 'true';

export function GoogleButton({
  action,
  disabled,
  onClick,
}: {
  action: GoogleAction;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="google-button" disabled={disabled} onClick={onClick}>
      <img src="/google-mark.png" alt="" width="20" height="20" />
      {action === 'signup' ? 'Sign up with Google' : 'Sign in with Google'}
    </button>
  );
}

export default function SignIn({
  initial,
  legacy,
  onClose,
}: {
  initial: GoogleAction;
  legacy: boolean;
  onClose: () => void;
}) {
  const [action, change] = useState<GoogleAction | 'link'>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [reveal, setReveal] = useState(false);
  const signup = action === 'signup',
    magic = action === 'link';
  const switchTo = (value: typeof action) => {
    setPassword('');
    setReveal(false);
    setError('');
    setNotice('');
    change(value);
  };
  const google = async () => {
    if (busy || action === 'link') return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await beginGoogle(action);
    } catch (e) {
      setBusy(false);
      setError(messageOf(e));
    }
  };
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    const address = email.trim();
    const emailRedirectTo = location.origin + '/';
    try {
      const auth = client().auth;
      if (magic) {
        const { error } = await auth.signInWithOtp({
          email: address,
          options: { shouldCreateUser: false, emailRedirectTo },
        });
        if (error) throw error;
        setNotice(
          'If you have an account, check your inbox for a sign-in link. Open it in this browser.',
        );
      } else if (signup) {
        if (!name.trim()) {
          setError('Enter the name you’d like to see on your profile.');
          return;
        }
        const { error, data } = await auth.signUp({
          email: address,
          password,
          options: { emailRedirectTo, data: { full_name: name.trim() } },
        });
        if (error) throw error;
        if (!data.session) {
          setPassword('');
          setNotice(
            'Check your inbox for a confirmation link and open it in this browser. If you already have an account, sign in.',
          );
        }
      } else {
        const { error } = await auth.signInWithPassword({ email: address, password });
        if (error) throw error;
      }
    } catch (e) {
      const status = e && typeof e === 'object' && 'status' in e ? e.status : 0;
      setError(
        status === 429
          ? 'Too many attempts. Please wait a moment before trying again.'
          : magic
            ? 'Couldn’t send a link. Check the address and try again later.'
            : signup
              ? 'Couldn’t create an account. Check your email and password or use Google.'
              : 'Couldn’t sign in. Check your email and password or use Google.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      small
      title={magic ? 'Email sign-in link' : signup ? 'Create your account' : 'Welcome back'}
      onClose={onClose}
    >
      <div className="auth-content">
        {legacy && (
          <p className="legacy-note">
            This browser has an earlier guest session. Sign up with a new Google account to keep those
            chats. Signing in to an existing account opens its own workspace.
          </p>
        )}
        {signup && !emailDelivery && (
          <p className="signup-intro">
            Save your college shortlist, fee estimates and conversations in one place. Use your Google
            account to get started.
          </p>
        )}
        {!magic && <GoogleButton action={action} disabled={busy} onClick={google} />}
        {!magic && (!signup || emailDelivery) && <div className="or-line">or use email</div>}
        {(!signup || emailDelivery) && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {signup && (
              <label>
                Full name
                <input
                  type="text"
                  autoComplete="name"
                  required
                  maxLength={100}
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                required
                maxLength={254}
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            {!magic && (
              <div className="secret-field">
                <label htmlFor="login-secret">Password</label>
                <div>
                  <input
                    id="login-secret"
                    autoComplete={signup ? 'new-password' : 'current-password'}
                    required
                    type={reveal ? 'text' : 'password'}
                    minLength={signup ? 10 : 1}
                    maxLength={256}
                    placeholder={signup ? 'At least 10 characters' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={reveal ? 'Hide password' : 'Show password'}
                    onClick={() => setReveal(!reveal)}
                  >
                    {reveal ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}
            {emailDelivery && !signup && !magic && (
              <button
                type="button"
                className="text-btn email-link"
                disabled={busy}
                onClick={() => switchTo('link')}
              >
                Email me a sign-in link
              </button>
            )}
            {error && (
              <p className="auth-error" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p className="auth-notice" role="status">
                {notice}
              </p>
            )}
            <button type="submit" className="primary-btn" disabled={busy}>
              {magic && <Mail size={17} />}
              {busy
                ? 'Please wait…'
                : magic
                  ? 'Send sign-in link'
                  : signup
                    ? 'Sign up with email'
                    : 'Sign in with email'}
              <ArrowRight size={16} />
            </button>
          </form>
        )}
        {signup && !emailDelivery && error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <p className="auth-switch">
          {signup ? 'Already have an account?' : magic ? 'Know your password?' : 'New to Abstract AI?'}{' '}
          <button
            disabled={busy}
            type="button"
            className="text-btn"
            onClick={() => switchTo(signup || magic ? 'signin' : 'signup')}
          >
            {signup || magic ? 'Sign in' : 'Sign up'}
          </button>
        </p>
        <p className="account-info">
          For adults aged 18 and over. Google sign-in shares your email and basic profile.{' '}
          <a href="/privacy" target="_blank" rel="noopener noreferrer">
            Privacy details
          </a>
        </p>
      </div>
    </Dialog>
  );
}
