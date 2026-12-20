'use client';
import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Calculator,
  CircleUserRound,
  LogIn,
  Ellipsis,
  MessageSquare,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Settings2,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type { Session } from '@/lib/types';
import Mark from './Mark';

interface SidebarProps {
  visible: boolean;
  close: () => void;
  onNew: () => void;
  onOpen: (s: Session) => void;
  onManage: (s: Session, action: 'rename' | 'delete') => void;
  onSaved: () => void;
  onProfile: () => void;
  onAccount: () => void;
  linked: boolean;
  onCalculator: () => void;
  onMore: () => void;
  more: boolean;
  history: Session[];
  current?: string;
  busy: boolean;
  profileReady: boolean;
  temporary: boolean;
  name?: string | null;
}
export function groupChats(chats: Session[], today = new Date()) {
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  const week = new Date(start);
  week.setDate(week.getDate() - 7);
  const groups: { title: string; items: Session[] }[] = ['Today', 'Previous 7 days', 'Older'].map(
    (title) => ({ title, items: [] }),
  );
  for (const c of [...chats].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))) {
    const date = new Date(c.updated_at);
    groups[date >= start ? 0 : date >= week ? 1 : 2].items.push(c);
  }
  return groups.filter((g) => g.items.length);
}
export default function Sidebar({
  visible,
  close,
  onNew,
  onOpen,
  onManage,
  onSaved,
  onProfile,
  onAccount,
  linked,
  onCalculator,
  onMore,
  more,
  history,
  current,
  busy,
  profileReady,
  temporary,
  name,
}: SidebarProps) {
  const [open, setOpen] = useState(''),
    [query, setQuery] = useState(''),
    [search, setSearch] = useState(false);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (open) setOpen('');
        else if (search) {
          setSearch(false);
          setQuery('');
        } else if (matchMedia('(max-width: 820px)').matches && visible) close();
      }
      if (
        e.key === 'Tab' &&
        visible &&
        matchMedia('(max-width: 820px)').matches &&
        !document.querySelector('dialog[open]')
      ) {
        const items = nav.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input');
        if (!items?.length) return;
        if (e.shiftKey && document.activeElement === items[0]) {
          e.preventDefault();
          items[items.length - 1].focus();
        } else if (!e.shiftKey && document.activeElement === items[items.length - 1]) {
          e.preventDefault();
          items[0].focus();
        }
      }
    };
    const outside = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.history-line')) setOpen('');
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', outside);
    };
  }, [open, search, visible, close]);
  useEffect(() => {
    if (visible && matchMedia('(max-width: 820px)').matches)
      nav.current?.querySelector('button')?.focus();
  }, [visible]);
  const groups = groupChats(
    history.filter((item) => item.title.toLowerCase().includes(query.trim().toLowerCase())),
  );
  return (
    <aside ref={nav} className="sidebar" aria-label="Workspace" inert={!visible}>
      <header className="sidebar-top">
        <div className="brand">
          <Mark size={34} />
          <span>
            Abstract <em>AI</em>
          </span>
        </div>
        <button className="icon-btn" aria-label="Collapse sidebar" onClick={close}>
          <PanelLeftClose size={19} />
        </button>
      </header>
      <nav aria-label="Student tools" className="sidebar-nav">
        <button className="new-chat" onClick={onNew} disabled={busy}>
          <Plus size={19} strokeWidth={2.15} />
          New chat
        </button>
        <button className="side-link" onClick={onCalculator}>
          <Calculator />
          Fee calculator
        </button>
        <button
          className="side-link"
          disabled={temporary}
          onClick={onSaved}
          title={temporary ? 'Saved tools are hidden in temporary chat' : undefined}
        >
          <Bookmark />
          Saved tools
        </button>
      </nav>
      <div className="history-top">
        {search ? (
          <>
            <input
              aria-label="Filter chat history"
              type="search"
              autoFocus
              value={query}
              placeholder="Search chats"
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              className="icon-btn"
              aria-label="Close search"
              onClick={() => {
                setSearch(false);
                setQuery('');
              }}
            >
              <X size={16} />
            </button>
          </>
        ) : (
          <>
            <span>Chat history</span>
            {!temporary && (
              <button
                className="icon-btn"
                aria-label="Search chats"
                title="Search loaded chats"
                onClick={() => setSearch(true)}
              >
                <Search size={16} />
              </button>
            )}
          </>
        )}
      </div>
      <div className="history-list">
        {temporary ? (
          <p>History is hidden while you’re in temporary chat.</p>
        ) : (
          <>
            {!groups.length && (
              <p>{query ? 'No matching chats.' : 'Your conversations will appear here.'}</p>
            )}
            {groups.map((group) => (
              <section key={group.title}>
                <h3>{group.title}</h3>
                {group.items.map((s) => (
                  <div className={`history-line ${current === s.id ? 'current' : ''}`} key={s.id}>
                    <button
                      title={s.title}
                      onClick={() => {
                        setOpen('');
                        onOpen(s);
                      }}
                      disabled={busy}
                      aria-current={current === s.id ? 'page' : undefined}
                    >
                      <MessageSquare size={15} />
                      <span>{s.title}</span>
                    </button>
                    <button
                      className="icon-btn"
                      disabled={busy}
                      onClick={() => setOpen(open === s.id ? '' : s.id)}
                      aria-label={'Options for ' + s.title}
                      aria-expanded={open === s.id}
                    >
                      <Ellipsis size={17} />
                    </button>
                    {open === s.id && (
                      <div className="popover chat-pop">
                        <button
                          onClick={() => {
                            setOpen('');
                            onManage(s, 'rename');
                          }}
                        >
                          <Pencil size={15} />
                          Rename
                        </button>
                        <button
                          className="danger"
                          onClick={() => {
                            setOpen('');
                            onManage(s, 'delete');
                          }}
                        >
                          <Trash2 size={15} />
                          Delete
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </section>
            ))}
            {more && (
              <button className="load-chats" disabled={busy} onClick={onMore}>
                Load older chats
              </button>
            )}
          </>
        )}
      </div>
      <div className="sidebar-bottom">
        {!temporary && (
          <button className="account-link" type="button" disabled={busy} onClick={onAccount}>
            {linked ? <CircleUserRound size={17} /> : <LogIn size={17} />}
            {linked ? 'My account' : 'Sign in / Sign up'}
          </button>
        )}
        <button
          title={temporary ? 'Leave temporary chat to view your profile' : 'Profile settings'}
          aria-label="Profile settings"
          onClick={onProfile}
          disabled={temporary}
        >
          <span className="avatar">
            <UserRound size={19} />
          </span>
          <span>
            <strong>{temporary ? 'Temporary chat' : name || 'Student profile'}</strong>
            <small>
              {temporary
                ? 'Personalisation off'
                : profileReady
                  ? 'Profile settings'
                  : 'Set up your profile'}
            </small>
          </span>
          <Settings2 size={18} />
        </button>
      </div>
    </aside>
  );
}
