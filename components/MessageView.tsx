'use client';

import { memo, useState } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { answerMarkdown } from '@/lib/answerMarkdown';
import { ArrowUpRight, BookOpen, Check, Copy, FileText, Globe2, Sparkles } from 'lucide-react';
import type { Estimate, Message, ToolProps, Widget } from '@/lib/types';
import CollegeComparisonCard from './widgets/CollegeComparisonCard';
import FeeCalculatorWidget from './widgets/FeeCalculatorWidget';
import Mark from './Mark';

export type WidgetControls = ToolProps & { personalized: boolean; onCalculate: (v: Estimate) => void };
export function WidgetView({ widget, controls }: { widget: Widget; controls: WidgetControls }) {
  return widget.type === 'college_comparison' ? (
    <CollegeComparisonCard widget={widget} {...controls} />
  ) : (
    <FeeCalculatorWidget
      initial={widget.defaults}
      temporary={controls.temporary}
      onSave={controls.onSave}
    />
  );
}
const RichText = memo(function RichText({ content }: { content: string }) {
  return (
    <div className="prose">
      <Markdown
        skipHtml
        remarkPlugins={[gfm]}
        components={{
          a: ({ href, children }) =>
            href && /^https?:\/\//i.test(href) ? (
              <a href={href} rel="noopener noreferrer" target="_blank">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
          img: () => null,
          table: ({ children }) => (
            <div className="table-scroll" tabIndex={0} role="region" aria-label="Answer table">
              <table>{children}</table>
            </div>
          ),
          h1: ({ children }) => <h3>{children}</h3>,
          h2: ({ children }) => <h3>{children}</h3>,
          input: () => null,
        }}
      >
        {answerMarkdown(content)}
      </Markdown>
    </div>
  );
});

export default function MessageView({
  message,
  controls,
  onFollow,
  onMemory,
  busy,
  status,
  streaming,
}: {
  message: Message;
  controls: WidgetControls;
  onFollow: (q: string) => void;
  onMemory: () => void;
  busy: boolean;
  status: string;
  streaming: boolean;
}) {
  const [copied, setCopied] = useState(false);
  if (message.role === 'user')
    return (
      <article className="user-message" aria-label="Your message">
        {message.attachments_meta?.length ? (
          <div className="sent-files">
            {message.attachments_meta.map((f, i) => (
              <span key={i}>
                <FileText size={15} />
                {f.name}
              </span>
            ))}
          </div>
        ) : null}
        <div>{message.content}</div>
      </article>
    );
  const sources =
    message.sources?.filter((s) => typeof s.url === 'string' && /^https:\/\//i.test(s.url)) ?? [];
  return (
    <article className="answer" aria-label="Abstract AI response">
      <div className="answer-head">
        <span className="mini-emblem">
          <Mark size={21} />
        </span>
        <strong>Abstract AI</strong>
        {message.updated && !controls.temporary && (
          <button className="updated-pill" onClick={onMemory}>
            <Sparkles size={13} />
            Personalised profile updated ✨
          </button>
        )}
        {!streaming && message.content && (
          <button
            type="button"
            className="icon-btn copy"
            title={copied ? 'Copied' : 'Copy answer'}
            aria-label={copied ? 'Copied' : 'Copy answer'}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(message.content);
                setCopied(true);
                setTimeout(() => setCopied(false), 2200);
              } catch {
                setCopied(false);
              }
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </button>
        )}
      </div>
      {message.content && <RichText content={message.content} />}
      {streaming && (!message.content || status.includes('Preparing')) && (
        <div className="thinking" role="status">
          <span />
          {status}
        </div>
      )}
      {message.interrupted && <div className="small-note">Stopped · This turn wasn’t saved.</div>}
      {message.warning && <div className="small-note">{message.warning}</div>}
      {sources.length > 0 && (
        <div className="sources">
          <span>
            <BookOpen size={15} />
            Sources
          </span>
          {sources.map((s, i) => (
            <a href={s.url} key={i} target="_blank" rel="noopener noreferrer">
              <Globe2 size={13} />
              {s.title}
              <ArrowUpRight size={12} />
            </a>
          ))}
        </div>
      )}
      {message.grounding_entry && (
        <iframe
          title="Google Search suggestions"
          className="search-entry"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https://www.gstatic.com; base-uri 'none'; form-action 'none'"><base target="_blank">${message.grounding_entry}`}
        />
      )}
      {message.widgets_payload?.map((widget, i) => (
        <WidgetView
          key={i}
          widget={widget}
          controls={{
            ...controls,
            personalized: controls.personalized && message.personalized_used !== false,
          }}
        />
      ))}
      {!!message.followups?.length && (
        <div className="followups" aria-label="Suggested follow-up questions">
          {message.followups.map((q, i) => (
            <button type="button" key={i} disabled={busy} onClick={() => onFollow(q)}>
              {q}
              <ArrowUpRight size={14} />
            </button>
          ))}
        </div>
      )}
    </article>
  );
}
