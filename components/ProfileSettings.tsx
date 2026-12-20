'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Mail, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { Memory, Page, Profile } from '@/lib/types';
import { api, client, messageOf } from '@/lib/client';
import { profileSchema } from '@/lib/validation';
import { Dialog } from './Dialog';
import { Switch } from './widgets/FeeCalculatorWidget';

type Tab = 'profile' | 'memory' | 'account';
type Update = (data: Partial<Profile>) => Promise<void>;
const split = (s: string) => [
  ...new Set(
    s
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];

export default function ProfileSettings({
  profile,
  initial,
  onClose,
  onSave,
}: {
  profile: Profile;
  initial: Tab;
  onClose: () => void;
  onSave: Update;
}) {
  const [tab, setTab] = useState<Tab>(initial);
  const [student, setStudent] = useState(profile);
  const [interests, changeInterests] = useState(student.interests.join(', '));
  const [locations, changeLocations] = useState(student.preferred_locations.join(', '));
  const [scores, setScores] = useState(() =>
    Object.entries(student.exam_scores)
      .map(([test, result]) => [test, String(result)])
      .concat(Object.keys(student.exam_scores).length ? [] : [['', '']]),
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  function edit<K extends keyof Profile>(key: K, value: Profile[K]) {
    setStudent((s) => ({ ...s, [key]: value }));
  }
  function field(label: string, key: keyof Profile, placeholder: string, max = 100) {
    return (
      <label>
        {label}
        <input
          type="text"
          placeholder={placeholder}
          value={String(student[key] ?? '')}
          maxLength={max}
          onChange={(e) => edit(key, e.target.value || null)}
        />
      </label>
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const filled = scores.map(([k, v]) => [k.trim(), v.trim()]).filter(([k, v]) => k || v);
    if (
      filled.some(([k, v]) => !k || !v) ||
      new Set(filled.map(([k]) => k.toLowerCase())).size !== filled.length
    ) {
      setError('Enter a unique exam name and a score for each row, or remove the row.');
      return;
    }
    const result = profileSchema.safeParse({
      ...student,
      preferred_locations: split(locations),
      interests: split(interests),
      exam_scores: Object.fromEntries(filled),
      auto_memory_enabled: profile.auto_memory_enabled,
      personalized_mode: profile.personalized_mode,
      onboarding_complete: true,
    });
    if (!result.success) {
      setError('Please shorten your entries. Use at most 16 interests, locations and exam scores.');
      return;
    }
    setSaving(true);
    try {
      const patch = Object.fromEntries(
        Object.entries(result.data).filter(
          ([k, v]) =>
            !['auto_memory_enabled', 'personalized_mode'].includes(k) &&
            JSON.stringify(profile[k as keyof Profile]) !== JSON.stringify(v),
        ),
      );
      if (Object.keys(patch).length) await onSave(patch);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Dialog title="Profile settings" onClose={onClose}>
      <nav className="tabs" aria-label="Profile sections">
        {(
          [
            ['profile', 'Student profile'],
            ['memory', 'Memory & auto-personalisation'],
            ['account', 'Account'],
          ] as const
        ).map(([value, label]) => (
          <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'profile' && (
        <form className="profile-form" onSubmit={submit}>
          <p className="help">
            Share as much as you like for more relevant suggestions. Use example details in this demo.
            Leave out names, contact details and private documents.
          </p>
          <fieldset>
            <legend>Academic background</legend>
            <div className="form-grid">
              {field('Highest education', 'highest_education', 'e.g. 12th PCM or diploma', 120)}
              {field('Current city', 'current_city', 'e.g. Hyderabad')}
            </div>
            <div className="toggle-field">
              <span>Currently studying</span>
              <Switch
                label="Currently studying"
                checked={student.currently_studying}
                onChange={(v) => edit('currently_studying', v)}
              />
            </div>
            {student.currently_studying && (
              <div className="form-grid">
                {field('Current course', 'current_course', 'e.g. B.Sc. Mathematics', 150)}
                {field('Current year', 'current_year', 'e.g. Second year', 50)}
                {field('Current institution', 'current_institution', 'College or school', 180)}
              </div>
            )}
          </fieldset>
          <fieldset>
            <legend>What you want to study</legend>
            <div className="form-grid">
              {field('Target degree', 'target_degree', 'e.g. B.Tech AI', 150)}
              {field('Career goal', 'career_goal', 'e.g. Data scientist', 180)}
              <label>
                Interests
                <input
                  value={interests}
                  placeholder="Data science, design, finance"
                  onChange={(e) => changeInterests(e.target.value)}
                />
              </label>
              <label>
                Learning mode
                <select
                  value={student.learning_mode ?? ''}
                  onChange={(e) => edit('learning_mode', e.target.value || null)}
                >
                  <option value="">No preference</option>
                  {[...new Set(['On campus', 'Online', 'Hybrid', 'Part-time', student.learning_mode])]
                    .filter(Boolean)
                    .map((m) => (
                      <option key={m} value={m!}>
                        {m}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Preferred cities or regions
                <input
                  value={locations}
                  onChange={(e) => changeLocations(e.target.value)}
                  placeholder="Pune, Bengaluru"
                />
              </label>
              <label>
                Annual fee budget (₹)
                <input
                  type="number"
                  min="0"
                  max="50000000"
                  inputMode="numeric"
                  value={student.annual_budget_inr ?? ''}
                  onChange={(e) =>
                    edit('annual_budget_inr', e.target.value === '' ? null : Number(e.target.value))
                  }
                  placeholder="400000"
                />
              </label>
            </div>
          </fieldset>
          <fieldset>
            <legend>Exam scores</legend>
            {scores.map(([test, value], i) => (
              <div className="score-row" key={i}>
                <label>
                  Exam
                  <input
                    maxLength={60}
                    value={test}
                    placeholder="JEE, CAT or 12th"
                    onChange={(e) =>
                      setScores((prev) =>
                        prev.map((pair, j) => (i === j ? [e.target.value, value] : pair)),
                      )
                    }
                  />
                </label>
                <label>
                  Score or rank
                  <input
                    maxLength={70}
                    value={value}
                    placeholder="e.g. 92%"
                    onChange={(e) =>
                      setScores((prev) =>
                        prev.map((pair, j) => (i === j ? [test, e.target.value] : pair)),
                      )
                    }
                  />
                </label>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Remove score"
                  onClick={() => setScores((prev) => prev.filter((_, j) => i !== j))}
                >
                  <X size={17} />
                </button>
              </div>
            ))}
            {scores.length < 16 && (
              <button
                type="button"
                className="text-btn"
                onClick={() => setScores((s) => [...s, ['', '']])}
              >
                <Plus size={15} />
                Add exam
              </button>
            )}
          </fieldset>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" onClick={onClose} className="quiet-btn">
              Cancel
            </button>
            <button className="primary-btn" disabled={saving}>
              {saving ? 'Saving…' : 'Save profile'}
              <Check size={16} />
            </button>
          </div>
        </form>
      )}
      {tab === 'memory' && <MemorySettings enabled={profile.auto_memory_enabled} onSave={onSave} />}
      {tab === 'account' && <Account />}
    </Dialog>
  );
}

function MemorySettings({ enabled, onSave }: { enabled: boolean; onSave: Update }) {
  const [list, setList] = useState<Memory[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState(''),
    [confirm, setConfirm] = useState(false);
  async function load(after?: string) {
    setLoading(true);
    try {
      const p = await api<Page<Memory>>(
        'memories' + (after ? '?cursor=' + encodeURIComponent(after) : ''),
      );
      setList((prev) => (after ? [...prev, ...p.items] : p.items));
      setCursor(p.cursor);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function change(action: () => Promise<unknown>, refresh = true) {
    setError('');
    setBusy(true);
    try {
      await action();
      setEdit(null);
      setConfirm(false);
      if (refresh) await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="memory-settings">
      <div className="toggle-field">
        <strong>Automatically remember details about me from chats</strong>
        <Switch
          label="Automatically remember details about me from chats"
          checked={enabled}
          disabled={busy}
          onChange={(v) => change(() => onSave({ auto_memory_enabled: v }), false)}
        />
      </div>
      <p className="help">
        Only personalised chats can update your profile and memory. Turning this off stops new updates.
        Existing details can still be used in personalised chats.
      </p>
      <div className="row justify-between gap-3">
        <h3>Saved memories</h3>
        {(list.length > 0 || !loading) && (
          <button disabled={busy} className="text-btn danger" onClick={() => setConfirm(true)}>
            Clear all memories
          </button>
        )}
      </div>
      {confirm && (
        <div className="notice">
          <p>
            Clear every saved memory and past-chat summary? Your profile and chat transcripts will stay.
          </p>
          <div className="row gap-3">
            <button className="text-btn" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button
              disabled={busy}
              className="text-btn danger"
              onClick={() => change(() => api('memories', 'DELETE', { clear: true }))}
            >
              Yes, clear all
            </button>
          </div>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!loading && !list.length && !error && (
        <div className="empty-box">
          No memories yet. Share a goal or preference in a personalised chat to get started.
        </div>
      )}
      {list.map((m) => (
        <div className="memory-row" key={m.id}>
          <div>
            <small>{m.category.replaceAll('_', ' ')}</small>
            {edit?.id === m.id ? (
              <input
                aria-label="Edit memory"
                maxLength={300}
                autoFocus
                value={edit.text}
                onChange={(e) => setEdit({ id: m.id, text: e.target.value })}
              />
            ) : (
              <p>{m.fact_text}</p>
            )}
          </div>
          {edit?.id === m.id ? (
            <>
              <button
                className="icon-btn"
                aria-label="Save memory"
                disabled={busy || !edit.text.trim()}
                onClick={() =>
                  change(() => api('memories', 'PATCH', { id: m.id, fact_text: edit.text }))
                }
              >
                <Check size={16} />
              </button>
              <button className="icon-btn" aria-label="Cancel edit" onClick={() => setEdit(null)}>
                <X size={16} />
              </button>
            </>
          ) : (
            <>
              <button
                className="icon-btn"
                aria-label="Edit memory"
                disabled={busy}
                onClick={() => setEdit({ id: m.id, text: m.fact_text })}
              >
                <Pencil size={15} />
              </button>
              <button
                className="icon-btn danger"
                aria-label="Delete memory"
                disabled={busy}
                onClick={() => change(() => api('memories', 'DELETE', { id: m.id }))}
              >
                <Trash2 size={16} />
              </button>
            </>
          )}
        </div>
      ))}
      {loading ? (
        <p role="status">Loading memories…</p>
      ) : (
        cursor && (
          <button className="text-btn" onClick={() => load(cursor)}>
            Show more memories
          </button>
        )
      )}
      <p className="help">
        Editing or deleting a memory also clears past-chat summaries. You can update matching profile
        fields separately in Student profile.
      </p>
    </section>
  );
}

function Account() {
  const [email, setEmail] = useState(''),
    [linked, setLinked] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    client()
      .auth.getSession()
      .then(({ data }) => setLinked(data.session?.user.email ?? ''));
  }, []);
  async function connect(existing: boolean) {
    if (!email || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const auth = client().auth;
      const { error } = existing
        ? await auth.signInWithOtp({
            email,
            options: { shouldCreateUser: false, emailRedirectTo: location.origin },
          })
        : await auth.updateUser({ email }, { emailRedirectTo: location.origin });
      if (error) throw new Error('Couldn’t send a link. Check the address and try again later.');
      setNotice('Check your inbox. Open the confirmation link in this browser.');
    } catch (e) {
      setNotice(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="account">
      <h3>{linked ? 'Connected account' : 'Keep access to your chats'}</h3>
      {linked ? (
        <>
          <p>{linked}</p>
          <button
            className="quiet-btn"
            onClick={async () => {
              await client().auth.signOut({ scope: 'local' });
              location.reload();
            }}
          >
            Sign out on this device
          </button>
        </>
      ) : (
        <>
          <p className="help">
            This session belongs to this browser. Link an email before clearing site data to keep access
            on another device.
          </p>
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
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button type="submit" disabled={busy} className="primary-btn">
              <Mail size={16} />
              Link email
            </button>
          </form>
          <p className="help">
            Already linked an account? Signing in replaces this browser’s guest session. Guest chats
            won’t be merged.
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
          {notice && <p role="status">{notice}</p>}
        </>
      )}
    </section>
  );
}
