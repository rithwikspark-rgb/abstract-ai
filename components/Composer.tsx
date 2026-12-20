'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp, Camera, Check, FileText, Globe2, ImagePlus, Mic, Plus, Square, X } from 'lucide-react';
import { fileType, TOTAL_UPLOAD } from '@/lib/attachments';
import type { Attachment } from '@/lib/types';
import { messageOf } from '@/lib/client';
import { Dialog } from './Dialog';

type SpeechEvent = { results: ArrayLike<{ 0: { transcript: string } }> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: SpeechEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
type AudioWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

async function readFile(f: File): Promise<Attachment> {
  const type = fileType(f.name);
  if (!type || !f.size || f.size > TOTAL_UPLOAD || f.name.length > 160)
    throw new Error('Choose a PNG, JPG, WEBP, TXT, DOCX or PDF file up to 3 MB.');
  const data = await new Promise<string>((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1]);
    r.onerror = () => fail(new Error('Could not open that file.'));
    r.readAsDataURL(f);
  });
  return { name: f.name, type, size: f.size, data };
}

function CameraDialog({ onClose, onCapture }: { onClose: () => void; onCapture: (f: File) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(''),
    [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | undefined;
    async function open() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error();
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        if (!cancelled) setReady(true);
      } catch {
        if (!cancelled)
          setError(
            'Camera unavailable. Allow camera access in your browser or choose Photos to upload an image.',
          );
      }
    }
    void open();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  function take() {
    const v = video.current;
    if (!v || !v.videoWidth || !v.videoHeight) return;
    const scale = Math.min(1, 1800 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement('canvas');
    c.width = v.videoWidth * scale;
    c.height = v.videoHeight * scale;
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob(
      (blob) => {
        if (!blob) {
          setError('Unable to capture. Try uploading a photo.');
          return;
        }
        onCapture(new File([blob], 'camera-' + Date.now() + '.jpg', { type: 'image/jpeg' }));
        onClose();
      },
      'image/jpeg',
      0.88,
    );
  }
  return (
    <Dialog title="Camera" onClose={onClose}>
      {error ? (
        <p className="notice" role="status">
          {error}
        </p>
      ) : (
        <>
          {!ready && <p role="status">Waiting for camera permission…</p>}
          <video muted autoPlay playsInline ref={video} className="camera-preview" />
        </>
      )}
      <div className="dialog-actions">
        <button className="quiet-btn" onClick={onClose}>
          Cancel
        </button>
        <button className="primary-btn" disabled={!ready} onClick={take}>
          <Camera size={17} />
          Take photo
        </button>
      </div>
    </Dialog>
  );
}

export default function Composer({
  value,
  setValue,
  files,
  setFiles,
  web,
  setWeb,
  busy,
  onSubmit,
  onStop,
  temporary,
  disabled,
}: {
  value: string;
  setValue: (v: string) => void;
  files: Attachment[];
  setFiles: (f: Attachment[]) => void;
  web: boolean;
  setWeb: (v: boolean) => void;
  busy: boolean;
  onSubmit: () => void;
  onStop: () => void;
  temporary: boolean;
  disabled: boolean;
}) {
  const [menu, openMenu] = useState(false),
    [camera, openCamera] = useState(false),
    [error, setError] = useState('');
  const [recording, setRecording] = useState(false),
    [reading, setReading] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null),
    image = useRef<HTMLInputElement>(null),
    docs = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null),
    speech = useRef<Recognition | null>(null);
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
    const a = area.current;
    if (a) {
      a.style.height = '0px';
      a.style.height = Math.min(a.scrollHeight, 144) + 'px';
    }
  }, [value]);
  useEffect(() => {
    function outside(e: PointerEvent) {
      if (!pop.current?.contains(e.target as Node)) openMenu(false);
    }
    function escape(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') openMenu(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
      const s = speech.current;
      if (s) {
        s.onend = s.onerror = s.onresult = null;
        s.abort();
        speech.current = null;
      }
    };
  }, []);
  async function add(items: File[]) {
    if (!items.length) return;
    setError('');
    setReading(true);
    try {
      if (
        files.length + items.length > 4 ||
        [...files, ...items].reduce((n, f) => n + f.size, 0) > TOTAL_UPLOAD
      )
        throw new Error('Attach up to four files totalling 3 MB.');
      setFiles([...files, ...(await Promise.all(items.map(readFile)))]);
      area.current?.focus();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setReading(false);
    }
  }
  function dictation() {
    setError('');
    const current = speech.current;
    if (current) {
      current.stop();
      setRecording(false);
      area.current?.focus();
      return;
    }
    const w = window as AudioWindow,
      Engine = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Engine) {
      setError('Voice input isn’t available in this browser. You can still type your question.');
      return;
    }
    try {
      const rec = new Engine();
      speech.current = rec;
      rec.lang = 'en-IN';
      rec.interimResults = true;
      rec.continuous = true;
      const base = latest.current.trimEnd();
      rec.onresult = (e) => {
        if (speech.current !== rec) return;
        const transcript = Array.from(e.results)
          .map((r) => r[0].transcript.trim())
          .filter(Boolean)
          .join(' ');
        setValue([base, transcript].filter(Boolean).join(' ').slice(0, 30000));
      };
      rec.onerror = (e) => {
        if (speech.current !== rec) return;
        if (e.error !== 'aborted')
          setError(
            e.error === 'not-allowed'
              ? 'Please allow microphone access or type your question.'
              : 'Couldn’t hear you. Check your microphone and try again.',
          );
        setRecording(false);
        speech.current = null;
      };
      rec.onend = () => {
        if (speech.current === rec) {
          setRecording(false);
          speech.current = null;
          area.current?.focus();
        }
      };
      rec.start();
      setRecording(true);
    } catch {
      setRecording(false);
      speech.current = null;
      setError('Voice input could not start. Type your question or try again.');
    }
  }
  const canSend = !disabled && !reading && !recording && (!!value.trim() || !!files.length);
  function send() {
    if (canSend && !busy) {
      openMenu(false);
      setError('');
      onSubmit();
    }
  }
  function enter(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      e.key === 'Enter' &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      window.matchMedia('(pointer:fine)').matches
    ) {
      e.preventDefault();
      send();
    }
  }
  return (
    <div className="composer-area">
      {camera && <CameraDialog onClose={() => openCamera(false)} onCapture={(f) => add([f])} />}
      {error && (
        <div className="input-error" role="alert">
          {error}
          <button className="icon-btn" aria-label="Dismiss error" onClick={() => setError('')}>
            <X size={15} />
          </button>
        </div>
      )}
      <div
        className="composer"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (!busy && !reading) void add(Array.from(e.dataTransfer.files));
        }}
      >
        {!!files.length && (
          <div className="attachments">
            {files.map((f, i) => (
              <span className="attachment" key={i}>
                {f.type.startsWith('image/') ? (
                  <img alt={f.name} src={'data:' + f.type + ';base64,' + f.data} />
                ) : (
                  <FileText size={21} />
                )}
                <span>{f.name}</span>
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => i !== j))}
                  aria-label={'Remove ' + f.name}
                >
                  <X size={15} />
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={area}
          aria-label="Message Abstract AI"
          placeholder={
            temporary ? 'Ask a question in temporary chat…' : 'Ask about colleges, courses or fees…'
          }
          rows={1}
          value={value}
          maxLength={30000}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={enter}
          onPaste={(e) => {
            if (e.clipboardData.files.length) {
              e.preventDefault();
              void add(Array.from(e.clipboardData.files));
            }
          }}
        />
        <div className="composer-bottom">
          <div className="row gap-2">
            <div className="attach-menu" ref={pop}>
              <input
                ref={image}
                type="file"
                multiple
                hidden
                accept="image/png,image/jpeg,image/webp"
                aria-label="Upload photos"
                onChange={(e) => {
                  void add(Array.from(e.target.files ?? []));
                  e.target.value = '';
                }}
              />
              <input
                ref={docs}
                type="file"
                multiple
                hidden
                accept=".pdf,.txt,.docx"
                aria-label="Upload files"
                onChange={(e) => {
                  void add(Array.from(e.target.files ?? []));
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                className="icon-btn add"
                title="Attach or search"
                aria-label="Attach or search"
                aria-expanded={menu}
                disabled={reading}
                onClick={() => openMenu(!menu)}
              >
                <Plus size={22} />
              </button>
              {menu && (
                <div className="popover add-pop" aria-label="Attachments and search">
                  <button
                    onClick={() => {
                      openMenu(false);
                      openCamera(true);
                    }}
                  >
                    <Camera size={17} />
                    Camera
                  </button>
                  <button
                    onClick={() => {
                      openMenu(false);
                      image.current?.click();
                    }}
                  >
                    <ImagePlus size={17} />
                    Photos
                  </button>
                  <button
                    onClick={() => {
                      openMenu(false);
                      docs.current?.click();
                    }}
                  >
                    <FileText size={17} />
                    Files
                  </button>
                  <button
                    role="switch"
                    aria-checked={web}
                    onClick={() => {
                      setWeb(!web);
                      openMenu(false);
                    }}
                  >
                    <Globe2 size={17} />
                    Web search{web && <Check size={15} />}
                  </button>
                </div>
              )}
            </div>
            {web && (
              <button className="search-on" onClick={() => setWeb(false)} title="Turn off web search">
                <Globe2 size={14} />
                Web Search ON
                <X size={13} />
              </button>
            )}
            {reading && <span className="muted">Reading files…</span>}
          </div>
          <div className="row gap-2">
            {recording && (
              <span role="status" className="listening">
                Listening…
              </span>
            )}
            <button
              type="button"
              className={'icon-btn microphone ' + (recording ? 'active' : '')}
              aria-label={recording ? 'Stop recording' : 'Start voice input'}
              title={recording ? 'Stop recording' : 'Voice input'}
              onClick={dictation}
            >
              <Mic size={21} />
            </button>
            {busy ? (
              <button
                className="send"
                type="button"
                aria-label="Stop streaming"
                title="Stop streaming"
                onClick={onStop}
              >
                <Square size={15} fill="currentColor" />
              </button>
            ) : (
              <button
                className="send"
                type="button"
                disabled={!canSend}
                aria-label="Send message"
                title="Send message"
                onClick={send}
              >
                <ArrowUp size={21} strokeWidth={2.4} />
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="disclaimer">
        {temporary
          ? 'Not saved to history. Gemini still processes messages.'
          : 'AI can make mistakes. Check details with the college.'}{' '}
        <a href="/privacy" target="_blank" rel="noopener noreferrer">
          Privacy
        </a>
      </p>
    </div>
  );
}
