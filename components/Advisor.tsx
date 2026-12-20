'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  Calculator,
  Check,
  ChevronUp,
  Globe2,
  Menu,
  MessageCircleDashed,
  PanelLeftOpen,
  Sparkles,
  X,
} from 'lucide-react';
import {
  api,
  authenticate,
  client,
  cacheProfile,
  cachedProfile,
  defaults,
  messageOf,
  streamChat,
} from '@/lib/client';
import { authReturn, cleanAuthReturn, returnNotice } from '@/lib/account';
import { packHistory } from '@/lib/context';
import type { Attachment, Estimate, Message, Mode, Page, Profile, Session, Widget } from '@/lib/types';
import { defaultEstimate } from '@/lib/finance';
import { widgetSchema } from '@/lib/validation';
import Sidebar from './Sidebar';
import Composer from './Composer';
import MessageView from './MessageView';
import Welcome from './Welcome';
import ProfileSettings from './ProfileSettings';
import SavedTools from './SavedTools';
import FeeCalculatorWidget from './widgets/FeeCalculatorWidget';
import Mark from './Mark';
import { Dialog } from './Dialog';

type Conversation = {
  id?: string;
  messages: Message[];
  cursor?: string | null;
  draft: string;
  files: Attachment[];
  web: boolean;
};
const blank = (): Conversation => ({ messages: [], draft: '', files: [], web: false });
const mobile = () => matchMedia('(max-width: 820px)').matches;
const mergeSessions = (a: Session[], b: Session[]) => [
  ...new Map([...a, ...b].map((s) => [s.id, s])).values(),
];
const normalize = (m: Message): Message => ({
  ...m,
  widgets_payload: (Array.isArray(m.widgets_payload) ? m.widgets_payload : []).flatMap((w) => {
    const parsed = widgetSchema.safeParse(w);
    return parsed.success ? [parsed.data] : [];
  }),
  sources: Array.isArray(m.sources)
    ? m.sources.filter((s) => s && typeof s.title === 'string' && typeof s.url === 'string')
    : [],
  attachments_meta: Array.isArray(m.attachments_meta)
    ? m.attachments_meta.filter((f) => f && typeof f.name === 'string')
    : [],
});

export default function Advisor() {
  const [sidebar, setSidebar] = useState(true);
  const [narrow, setNarrow] = useState(false);
  const [initialized, init] = useState(false),
    [online, setOnline] = useState(false);
  const [connection, setConnection] = useState(''),
    [error, setError] = useState('');
  const [profile, setProfile] = useState<Profile>(defaults),
    [mode, setMode] = useState<Mode>('personal');
  const [history, setHistory] = useState<Session[]>([]),
    [cursor, setCursor] = useState<string | null>(null);
  const [chat, setChat] = useState<Conversation>(blank);
  const previous = useRef<Conversation | null>(null);
  const uid = useRef('');
  const [streaming, setStreaming] = useState(false),
    [loading, setLoading] = useState(false);
  const busy = streaming || loading;
  const [status, setStatus] = useState('');
  const [settings, openSettings] = useState<'profile' | 'memory' | 'account' | null>(null);
  const [linked, setLinked] = useState(false);
  const [accountNotice, setAccountNotice] = useState('');
  const [calculator, calculate] = useState<Estimate | null>(null),
    [saved, showSaved] = useState(false);
  const [manage, setManage] = useState<{ session: Session; action: 'rename' | 'delete' } | null>(null);
  const [rename, setRename] = useState('');
  const [actionError, setActionError] = useState('');
  const [pending, setPending] = useState<{ text: string; direct: boolean } | null>(null);
  const agreed = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const scroll = useRef<HTMLDivElement>(null),
    autoscroll = useRef(true);
  const [showDown, setDown] = useState(false);
  const [retry, setRetry] = useState<{ text: string; files: Attachment[] } | null>(null);
  const temporary = mode === 'temporary';
  const closeSidebar = useCallback(() => setSidebar(false), []);
  const closeSmall = () => {
    if (mobile()) setSidebar(false);
  };
  const update = (p: Partial<Conversation>) => setChat((prev) => ({ ...prev, ...p }));
  const toBottom = useCallback(() => {
    const el = scroll.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      autoscroll.current = true;
      setDown(false);
    }
  }, []);
  const reset = () => {
    setError('');
    setRetry(null);
    autoscroll.current = true;
    setDown(false);
    closeSmall();
  };
  function useProfile(p: Profile) {
    setProfile(p);
    if (uid.current) cacheProfile(uid.current, p);
  }
  const bootId = useRef(0);
  const bootstrap = useCallback(async () => {
    const id = ++bootId.current;
    setConnection('');
    init(false);
    try {
      const incoming = authReturn();
      const session = await authenticate();
      if (id !== bootId.current) return;
      uid.current = session.user.id;
      setLinked(!session.user.is_anonymous);
      if (incoming.callback) {
        cleanAuthReturn();
        const notice = returnNotice(incoming.errorCode, incoming.google, !!session.user.is_anonymous);
        if (notice) {
          setAccountNotice(notice);
          openSettings('account');
        }
      }
      const old = cachedProfile(uid.current);
      if (old) {
        setProfile(old);
        setMode(old.personalized_mode ? 'personal' : 'general');
      }
      const [p, h] = await Promise.all([api<Profile>('profile'), api<Page<Session>>('sessions')]);
      if (id !== bootId.current) return;
      cacheProfile(uid.current, p);
      setProfile(p);
      setMode(p.personalized_mode ? 'personal' : 'general');
      setHistory(h.items);
      setCursor(h.cursor);
      setOnline(true);
    } catch (e) {
      if (id === bootId.current) {
        setConnection(messageOf(e));
        setOnline(false);
      }
    } finally {
      if (id === bootId.current) init(true);
    }
  }, []);
  useEffect(() => {
    const resize = () => {
      setNarrow(mobile());
      setSidebar(!mobile());
    };
    const media = matchMedia('(max-width: 820px)');
    resize();
    media.addEventListener('change', resize);
    try {
      agreed.current = localStorage.getItem('abstract.adult-demo') === 'yes';
    } catch {}
    void bootstrap();
    // A sign-in, sign-out or email confirmation in another tab must not
    // leave one student’s chat on screen under a different account.
    let unsubscribe: (() => void) | undefined;
    try {
      const { data } = client().auth.onAuthStateChange((event, session) => {
        if (!uid.current || event === 'INITIAL_SESSION') return;
        if (event === 'SIGNED_OUT' || (session && session.user.id !== uid.current)) {
          try {
            localStorage.removeItem('abstract.profile.' + uid.current);
          } catch {}
          uid.current = '';
          abort.current?.abort();
          location.replace('/');
        } else if (session) setLinked(!session.user.is_anonymous);
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {}
    return () => {
      unsubscribe?.();
      bootId.current++;
      media.removeEventListener('change', resize);
      abort.current?.abort();
    };
  }, [bootstrap]);
  useEffect(() => {
    if (chat.messages.length && autoscroll.current) toBottom();
    else if (!chat.messages.length && scroll.current) scroll.current.scrollTop = 0;
  }, [chat.messages, status, toBottom]);
  useEffect(() => {
    if (!scroll.current || !chat.messages.length) return;
    const obs = new ResizeObserver(() => {
      if (autoscroll.current) toBottom();
    });
    const thread = scroll.current.firstElementChild;
    if (thread) obs.observe(thread);
    return () => obs.disconnect();
  }, [!!chat.messages.length, toBottom]);
  async function saveProfile(patch: Partial<Profile>) {
    if (temporary) throw new Error('Profile changes are disabled in temporary chat.');
    const next = await api<Profile>('profile', 'PATCH', patch);
    useProfile(next);
  }
  async function selectMode(next: Mode) {
    if (next === mode || busy || !initialized) return;
    if (next === 'temporary') {
      previous.current = chat;
      setChat(blank());
      setMode(next);
      reset();
      return;
    }
    if (temporary) {
      setMode(profile.personalized_mode ? 'personal' : 'general');
      setChat(previous.current ?? blank());
      previous.current = null;
      reset();
      return;
    }
    setLoading(true);
    setError('');
    try {
      await saveProfile({ personalized_mode: next === 'personal' });
      setMode(next);
      setChat({ ...blank(), draft: chat.draft, files: chat.files, web: chat.web });
      reset();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }
  async function moreHistory() {
    if (!cursor) return;
    setLoading(true);
    try {
      const h = await api<Page<Session>>('sessions?cursor=' + encodeURIComponent(cursor));
      setHistory((v) => mergeSessions(v, h.items));
      setCursor(h.cursor);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }
  async function loadChat(session: Session, older = false) {
    if (busy || temporary) return;
    setLoading(true);
    setError('');
    const el = scroll.current;
    const before = el ? el.scrollHeight - el.scrollTop : 0;
    try {
      const p = await api<Page<Message>>(
        `sessions?id=${session.id}${older && chat.cursor ? '&cursor=' + encodeURIComponent(chat.cursor) : ''}`,
      );
      const items = p.items.map(normalize);
      if (older) {
        autoscroll.current = false;
        update({ cursor: p.cursor, messages: [...items, ...chat.messages] });
        requestAnimationFrame(() => {
          if (el) el.scrollTop = el.scrollHeight - before;
        });
      } else {
        reset();
        setChat({ ...blank(), id: session.id, messages: items, cursor: p.cursor });
      }
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }
  async function manageChat() {
    if (!manage || busy || temporary) return;
    const { session, action } = manage;
    setLoading(true);
    setActionError('');
    try {
      if (action === 'rename') {
        await api('sessions', 'PATCH', { id: session.id, title: rename.trim() });
        setHistory((h) => h.map((s) => (s.id === session.id ? { ...s, title: rename.trim() } : s)));
      } else {
        await api('sessions', 'DELETE', { id: session.id });
        setHistory((h) => h.filter((s) => s.id !== session.id));
        if (chat.id === session.id) setChat(blank());
      }
      setManage(null);
    } catch (e) {
      setActionError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }
  const controls = {
    temporary,
    personalized: mode === 'personal',
    onCalculate: (e: Estimate) => calculate(e),
    onSave: async (widget: Widget) => {
      if (temporary) throw new Error('Tools can’t be saved in temporary chat.');
      await api('tools', 'POST', widget);
    },
  };
  function start(text = chat.draft, direct = false) {
    if (busy || abort.current || (!text.trim() && (!chat.files.length || direct))) return;
    if (!online) {
      setError(connection || 'Please connect before sending.');
      return;
    }
    if (!agreed.current) {
      setPending({ text, direct });
      return;
    }
    void send(text, direct);
  }
  async function send(value: string, direct: boolean) {
    if (abort.current) return;
    const controller = new AbortController();
    abort.current = controller;
    const attachments = direct ? [] : chat.files;
    const text =
      value.trim() || 'Please explain the attached material and summarise its important details.';
    const id = chat.id ?? crypto.randomUUID(),
      questionId = crypto.randomUUID(),
      answerId = crypto.randomUUID();
    const question: Message = {
      id: questionId,
      role: 'user',
      content: text,
      attachments_meta: attachments.map(({ name, size, type }) => ({ name, size, type })),
    };
    const answer: Message = { id: answerId, role: 'assistant', content: '' };
    const previousMessages = chat.messages.filter((m) => !m.interrupted);
    const tempContext = temporary
      ? packHistory(previousMessages.map(({ role, content }) => ({ role, content }))).history
      : [];
    const streamed = [...previousMessages, question, answer];
    update({ messages: streamed, ...(direct ? {} : { draft: '', files: [] }) });
    reset();
    setStatus('Thinking…');
    setStreaming(true);
    const changeAnswer = (fn: (v: Message) => Message) =>
      setChat((p) => ({ ...p, messages: p.messages.map((m) => (m.id === answerId ? fn(m) : m)) }));
    let complete = false;
    function failure(message: string, unknown = false, content?: string) {
      setError(message);
      if (!unknown) setRetry({ text, files: attachments });
      setChat((p) => ({
        ...p,
        messages: p.messages.map((m) =>
          m.id === answerId
            ? { ...m, content: content || m.content, interrupted: true }
            : m.id === questionId
              ? { ...m, interrupted: true }
              : m,
        ),
      }));
    }
    try {
      await streamChat(
        {
          mode,
          text,
          sessionId: id,
          questionId,
          answerId,
          newChat: !chat.id,
          webSearch: chat.web,
          adult: true,
          attachments,
          messages: tempContext,
        },
        controller.signal,
        (event) => {
          if (event.type === 'status') setStatus(event.message);
          else if (event.type === 'preparing') setStatus('Preparing interactive tools…');
          else if (event.type === 'text')
            changeAnswer((m) => ({ ...m, content: m.content + event.text }));
          else if (event.type === 'error') {
            complete = true;
            failure(event.message, event.checkHistory, event.content);
          } else if (event.type === 'done') {
            complete = true;
            changeAnswer(() => event.message);
            if (event.saved && !temporary) {
              update({ id });
              const now = new Date().toISOString();
              setHistory((prev) => {
                const old = prev.find((s) => s.id === id);
                const fresh = {
                  id,
                  title: old?.title ?? text.replace(/\s+/g, ' ').slice(0, 82),
                  created_at: old?.created_at ?? now,
                  updated_at: now,
                  message_count: (old?.message_count ?? 0) + 2,
                };
                return [fresh, ...prev.filter((s) => s.id !== id)];
              });
              if (event.message.updated)
                void api<Profile>('profile')
                  .then(useProfile)
                  .catch(() => setError('Your profile changed. Refresh to view your latest details.'));
            }
          }
        },
      );
    } catch (e) {
      if (!complete) failure(controller.signal.aborted ? '' : messageOf(e));
    } finally {
      if (!complete && controller.signal.aborted) setRetry({ text, files: attachments });
      abort.current = null;
      setStreaming(false);
      setStatus('');
    }
  }
  const openProfile = () => {
    closeSmall();
    openSettings('profile');
  };
  const showCalculator = () => {
    closeSmall();
    calculate(defaultEstimate);
  };
  return (
    <div className={`shell ${sidebar ? 'with-side' : 'without-side'} ${temporary ? 'temporary' : ''}`}>
      {sidebar && narrow && (
        <button className="scrim" aria-label="Close navigation" onClick={closeSidebar} />
      )}
      <Sidebar
        visible={sidebar}
        close={closeSidebar}
        profileReady={profile.onboarding_complete || !!profile.target_degree}
        name={profile.display_name}
        onNew={() => {
          reset();
          setChat(blank());
        }}
        onManage={(session, action) => {
          setManage({ session, action });
          setRename(session.title);
          setActionError('');
        }}
        onOpen={(s) => loadChat(s)}
        history={history}
        current={chat.id}
        busy={busy}
        temporary={temporary}
        onProfile={openProfile}
        linked={linked}
        onAccount={() => {
          closeSmall();
          openSettings('account');
        }}
        onCalculator={showCalculator}
        onSaved={() => {
          closeSmall();
          showSaved(true);
        }}
        more={!!cursor}
        onMore={moreHistory}
      />
      <main inert={narrow && sidebar}>
        <header className="topbar">
          <div className="mobile-brand">
            <button className="icon-btn" aria-label="Open sidebar" onClick={() => setSidebar(true)}>
              {narrow ? <Menu size={22} /> : <PanelLeftOpen size={19} />}
            </button>
            <div className="brand">
              <Mark size={27} />
              <span>
                Abstract <em>AI</em>
              </span>
            </div>
          </div>
          {temporary ? (
            <div className="temp-banner" role="status">
              <MessageCircleDashed size={17} />
              <strong>Temporary chat active</strong>
              <span>· Not saved to history</span>
            </div>
          ) : (
            <div className="segment" role="group" aria-label="Personalisation mode">
              <button
                disabled={busy || !initialized}
                aria-pressed={mode === 'personal'}
                onClick={() => selectMode('personal')}
              >
                <Sparkles size={15} />
                Personalised
              </button>
              <button
                disabled={busy || !initialized}
                aria-pressed={mode === 'general'}
                onClick={() => selectMode('general')}
              >
                <Globe2 size={15} />
                Unpersonalized
              </button>
            </div>
          )}
          <div className="top-actions">
            <button
              type="button"
              className="icon-btn"
              title="Fee calculator"
              aria-label="Open fee calculator"
              onClick={showCalculator}
            >
              <Calculator size={20} />
            </button>
            <span className="separator" />
            <button
              type="button"
              className="temp-btn"
              disabled={busy || !initialized}
              title={temporary ? 'Leave temporary chat' : 'Temporary chat'}
              aria-label="Temporary chat"
              aria-pressed={temporary}
              onClick={() => selectMode(temporary ? 'personal' : 'temporary')}
            >
              {temporary ? <X size={19} /> : <MessageCircleDashed size={21} />}
              <span>{temporary ? 'Exit' : 'Temporary chat'}</span>
            </button>
          </div>
        </header>
        {!online && connection && (
          <div className="app-alert" role="alert">
            <AlertCircle size={17} />
            {connection}
            <button
              onClick={() => {
                setError('');
                void bootstrap();
              }}
            >
              Retry
            </button>
          </div>
        )}
        <div
          className="conversation"
          ref={scroll}
          onScroll={(e) => {
            const el = e.currentTarget;
            autoscroll.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100;
            setDown(!autoscroll.current);
          }}
        >
          {chat.messages.length === 0 ? (
            <Welcome
              mode={mode}
              profile={profile}
              disabled={busy || !initialized}
              onSend={(q) => start(q, true)}
              onProfile={openProfile}
            />
          ) : (
            <div className="thread">
              {chat.cursor && (
                <button
                  className="older"
                  disabled={busy}
                  onClick={() => {
                    const s = history.find((x) => x.id === chat.id);
                    if (s) void loadChat(s, true);
                  }}
                >
                  <ChevronUp size={15} />
                  Load earlier messages
                </button>
              )}
              {chat.messages.map((m, i) => (
                <MessageView
                  key={m.id}
                  message={m}
                  controls={controls}
                  onFollow={(q) => start(q, true)}
                  onMemory={() => openSettings('memory')}
                  busy={busy}
                  streaming={streaming && i === chat.messages.length - 1}
                  status={status}
                />
              ))}
            </div>
          )}
        </div>
        <div className="composer-dock">
          {showDown && !!chat.messages.length && (
            <button className="scroll-down" aria-label="Scroll to bottom" onClick={toBottom}>
              <ArrowDown size={18} />
            </button>
          )}
          {(error || retry) && (
            <div className="app-alert" role="alert">
              {error && <AlertCircle size={16} />}
              {error || 'Answer stopped.'}
              {retry && (
                <button
                  onClick={() => {
                    update({ draft: retry.text, files: retry.files });
                    setRetry(null);
                    setError('');
                  }}
                >
                  Restore draft
                </button>
              )}
              <button
                className="icon-btn"
                aria-label="Dismiss"
                onClick={() => {
                  setError('');
                  setRetry(null);
                }}
              >
                <X size={15} />
              </button>
            </div>
          )}
          <Composer
            key={temporary ? 'temp' : (chat.id ?? 'new')}
            value={chat.draft}
            setValue={(draft) => update({ draft })}
            files={chat.files}
            setFiles={(files) => update({ files })}
            web={chat.web}
            setWeb={(web) => update({ web })}
            busy={streaming}
            disabled={loading || !online}
            onSubmit={() => start()}
            onStop={() => abort.current?.abort()}
            temporary={temporary}
          />
        </div>
      </main>
      {settings && !temporary && (
        <ProfileSettings
          profile={profile}
          initial={settings}
          hasGuestData={
            !!(
              history.length ||
              chat.draft.trim() ||
              chat.files.length ||
              profile.onboarding_complete ||
              profile.target_degree
            )
          }
          callbackNotice={accountNotice}
          onClose={() => {
            openSettings(null);
            setAccountNotice('');
          }}
          onSave={saveProfile}
        />
      )}
      {saved && !temporary && <SavedTools controls={controls} onClose={() => showSaved(false)} />}
      {calculator && (
        <Dialog title="Fee & ROI calculator" onClose={() => calculate(null)}>
          <FeeCalculatorWidget compact initial={calculator} {...controls} />
        </Dialog>
      )}
      {manage && (
        <Dialog
          title={manage.action === 'rename' ? 'Rename chat' : 'Delete chat?'}
          onClose={() => setManage(null)}
          small
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void manageChat();
            }}
          >
            {manage.action === 'rename' ? (
              <label>
                Chat title
                <input
                  autoFocus
                  required
                  maxLength={200}
                  value={rename}
                  onChange={(e) => setRename(e.target.value)}
                />
              </label>
            ) : (
              <p className="help">
                “{manage.session.title}” and its messages will be deleted. Saved tools and memories are
                managed separately.
              </p>
            )}
            {actionError && <p role="alert">{actionError}</p>}
            <div className="dialog-actions">
              <button type="button" className="quiet-btn" onClick={() => setManage(null)}>
                Cancel
              </button>
              <button
                disabled={busy || (manage.action === 'rename' && !rename.trim())}
                className={'primary-btn ' + (manage.action === 'delete' ? 'red' : '')}
              >
                {manage.action === 'rename' ? 'Save title' : 'Delete chat'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {pending && (
        <Dialog title="Before your first question" small onClose={() => setPending(null)}>
          <p className="help">
            This demo is for adults aged 18 and over. Gemini processes your messages and uploads,
            including temporary chats. Google may review free-tier content and use it to improve its
            models.
          </p>
          <p className="help">
            Use example details only. Leave out names, contact details, student IDs and private
            documents.{' '}
            <a
              className="text-link"
              href="https://aistudio.google.com/docs/terms#data-use-unpaid"
              target="_blank"
              rel="noopener noreferrer"
            >
              Read about data use
            </a>
          </p>
          <div className="dialog-actions">
            <button className="quiet-btn" onClick={() => setPending(null)}>
              Cancel
            </button>
            <button
              className="primary-btn"
              onClick={() => {
                agreed.current = true;
                try {
                  localStorage.setItem('abstract.adult-demo', 'yes');
                } catch {}
                setPending(null);
                start(pending.text, pending.direct);
              }}
            >
              I’m 18+ · Send
              <Check size={16} />
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
