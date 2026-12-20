'use client';
import { useEffect, useState } from 'react';
import { ArrowLeft, Calculator, ChevronRight, Scale, Trash2 } from 'lucide-react';
import type { SavedTool, Page } from '@/lib/types';
import { api, messageOf } from '@/lib/client';
import { Dialog } from './Dialog';
import { WidgetView, type WidgetControls } from './MessageView';
export default function SavedTools({
  onClose,
  controls,
}: {
  onClose: () => void;
  controls: WidgetControls;
}) {
  const [list, setList] = useState<SavedTool[]>([]);
  const [cursor, setCursor] = useState<string | null>(null),
    [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<SavedTool | null>(null),
    [remove, setRemove] = useState('');
  const [error, setError] = useState('');
  async function load(after?: string) {
    setLoading(true);
    try {
      const r = await api<Page<SavedTool>>(
        'tools' + (after ? '?cursor=' + encodeURIComponent(after) : ''),
      );
      setList((p) => (after ? [...p, ...r.items] : r.items));
      setCursor(r.cursor);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <Dialog title="Saved tools" wide={open?.payload.type === 'college_comparison'} onClose={onClose}>
      {error && <p role="alert">{error}</p>}
      {open ? (
        <>
          <button
            className="text-btn mb-3"
            onClick={() => {
              setOpen(null);
              void load();
            }}
          >
            <ArrowLeft size={14} />
            All saved tools
          </button>
          <WidgetView widget={open.payload} controls={controls} />
        </>
      ) : (
        <>
          {!list.length && !loading && (
            <p className="empty-box">Save a college comparison or fee estimate to return to it here.</p>
          )}
          {list.map((tool) => (
            <div className="saved-tool" key={tool.id}>
              <button className="saved-title" onClick={() => setOpen(tool)}>
                {tool.payload.type === 'college_comparison' ? (
                  <Scale size={20} />
                ) : (
                  <Calculator size={20} />
                )}
                <span>
                  <strong>{tool.label}</strong>
                  <small>
                    {new Date(tool.created_at).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                  </small>
                </span>
                <ChevronRight size={17} />
              </button>
              {remove === tool.id ? (
                <>
                  <button
                    className="text-btn danger"
                    onClick={async () => {
                      try {
                        await api('tools', 'DELETE', { id: tool.id });
                        setList((p) => p.filter((t) => t.id !== tool.id));
                        setRemove('');
                      } catch (e) {
                        setError(messageOf(e));
                      }
                    }}
                  >
                    Delete
                  </button>
                  <button className="text-btn" onClick={() => setRemove('')}>
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  className="icon-btn"
                  aria-label="Remove saved tool"
                  onClick={() => setRemove(tool.id)}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          {loading ? (
            <p role="status">Loading saved tools…</p>
          ) : (
            cursor && (
              <button className="text-btn" onClick={() => load(cursor)}>
                Show more
              </button>
            )
          )}
        </>
      )}
    </Dialog>
  );
}
