'use client';
import { useState } from 'react';
import { Bookmark, Check, LoaderCircle } from 'lucide-react';
import type { ToolProps, Widget } from '@/lib/types';
import { messageOf } from '@/lib/client';

export function SaveButton({ widget, temporary, onSave }: { widget: Widget } & ToolProps) {
  const [saved, setSaved] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const key = JSON.stringify(widget);
  const done = key === saved;
  const label = widget.type === 'college_comparison' ? 'Save comparison' : 'Save estimate';
  return (
    <div className="save-wrap">
      <span title={temporary ? 'Saving is disabled in temporary chat' : undefined}>
        <button
          type="button"
          disabled={temporary || pending || done}
          className="tool-save"
          onClick={async () => {
            setPending(true);
            setError('');
            try {
              await onSave(widget);
              setSaved(key);
            } catch (e) {
              setError(messageOf(e));
            } finally {
              setPending(false);
            }
          }}
        >
          {pending ? (
            <LoaderCircle className="spin" size={16} />
          ) : done ? (
            <Check size={16} />
          ) : (
            <Bookmark size={16} />
          )}
          {done ? 'Saved' : label}
        </button>
      </span>
      {temporary && <small>Unavailable in temporary chat</small>}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
