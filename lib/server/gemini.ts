import { GoogleGenAI, type Content, type Part } from '@google/genai';
import { setTimeout as pause } from 'node:timers/promises';
import { asText, CACHE_THRESHOLD, ACTIVE_BUDGET, estimateTokens, type HistoryTurn } from '../context';
import { abstractSystemPrompt, type Runtime } from '../prompts/abstractSystemPrompt';
import { visiblePrefix } from '../parseAbstractResponse';
import type { Source } from '../types';
import { officialPages } from './sources';
import { ApiError } from './http';

type GenerateOptions = {
  runtime: Runtime;
  history: HistoryTurn[];
  text: string;
  files: Part[];
  search: boolean;
  manualSearch: boolean;
  signal: AbortSignal;
  emit: (event: Record<string, unknown>) => void;
};
export function errorStatus(e: unknown) {
  return e && typeof e === 'object' && 'status' in e ? Number(e.status) : 0;
}
export function publicFailure(e: unknown) {
  const status = errorStatus(e);
  if (e instanceof ApiError) return e.message;
  if (status === 429) return 'Both models are at capacity. Please wait a minute before trying again.';
  if (status === 400 || status === 413)
    return 'Gemini couldn’t process the message. Try a shorter question or a smaller attachment.';
  if (status === 401 || status === 403)
    return 'Gemini access is unavailable. Please contact the app owner.';
  if (status === 404) return 'The selected Gemini models are unavailable right now.';
  return 'The connection to Gemini was interrupted. Please try again.';
}
function urlSafe(url: string) {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}
const primary = () => process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const secondary = () => process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.5-flash-lite';
let searchCooldown = 0;
let primaryCooldown = 0;

// Both configured models have 1,048,576 input tokens. Use real provider
// token counts for long/multilingual transcripts when available.
async function prepareHistory(
  ai: GoogleGenAI,
  history: HistoryTurn[],
  model: string,
  signal: AbortSignal,
) {
  const contents: Content[] = history.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: asText(m) }],
  }));
  const units = history.reduce((s, m) => s + estimateTokens(asText(m)) + 5, 0);
  let clipped = false;
  if (units > CACHE_THRESHOLD) {
    // Gemini 4 uses implicit prefix caching only. Keep the chronological
    // prefix unchanged between turns. Never persist explicit provider caches.
    for (let i = 0; i < 6 && contents.length; i++) {
      signal.throwIfAborted();
      let actual;
      try {
        const result = await ai.models.countTokens({ model, contents, config: { abortSignal: signal } });
        actual = result.totalTokens;
      } catch (e) {
        signal.throwIfAborted();
        if (errorStatus(e) === 400)
          throw new ApiError(
            413,
            'The conversation is too large for this model. Start a new chat to continue.',
          );
        break;
      }
      if (!actual || actual <= ACTIVE_BUDGET) break;
      let cut = Math.max(1, Math.ceil(contents.length * (1 - ACTIVE_BUDGET / actual)));
      if (contents[cut]?.role === 'model') cut++;
      contents.splice(0, cut);
      clipped = true;
    }
  }
  return { contents, clipped, long: units > CACHE_THRESHOLD };
}
export async function generate(opts: GenerateOptions) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new ApiError(503, 'Gemini is not configured yet.');
  const ai = new GoogleGenAI({
    apiKey: key,
    httpOptions: { timeout: 75000, retryOptions: { attempts: 1 } },
  });
  const { signal, emit } = opts;
  const { contents, clipped, long } = await prepareHistory(ai, opts.history, primary(), signal);
  const models = [...new Set([primary(), secondary()])];
  let raw = '',
    sent = 0,
    preparing = false,
    lastError: unknown;
  const askSearch = opts.search && (opts.manualSearch || Date.now() >= searchCooldown);
  for (const useSearch of askSearch ? [true, false] : [false]) {
    signal.throwIfAborted();
    if (opts.search && !useSearch) emit({ type: 'status', message: 'Checking official sources…' });
    const fallback =
      opts.search && !useSearch
        ? await officialPages(
            opts.text +
              ' ' +
              (opts.history
                .filter((m) => m.role === 'user')
                .at(-1)
                ?.content?.slice(0, 200) ?? ''),
          )
        : { parts: [], sources: [] };
    const systemInstruction = abstractSystemPrompt({
      ...opts.runtime,
      search: useSearch,
      updateSummary: long || opts.runtime.updateSummary,
      localSources: !!fallback.sources.length,
    });
    const latest: Content = {
      role: 'user',
      parts: [...fallback.parts, ...opts.files, { text: opts.text }],
    };
    const available =
      !useSearch && models.length > 1 && Date.now() < primaryCooldown ? models.slice(1) : models;
    const attempts = useSearch ? available : [...available, available.at(-1)!];
    for (let attempt = 0; attempt < attempts.length; attempt++) {
      const model = attempts[attempt];
      if (attempt > 0) {
        emit({
          type: 'status',
          message: attempt === 1 ? 'Trying the backup model…' : 'Waiting for Gemini…',
        });
        await pause(450 * 2 ** (attempt - 1) + Math.random() * 150, undefined, { signal });
      }
      signal.throwIfAborted();
      const sources: Source[] = [];
      let entry: string | undefined,
        reason: string | undefined,
        cached = 0,
        promptTokens = 0;
      // Bound the wait for a busy primary. Once a real token arrives,
      // finish that same stream to avoid mixing answers from two models.
      const opening = new AbortController();
      const firstTokenMs = long
        ? 48000
        : model === primary() && models.length > 1
          ? 14000
          : useSearch
            ? 23000
            : 55000;
      const timer = setTimeout(() => opening.abort(), firstTokenMs);
      const attemptSignal = AbortSignal.any([signal, opening.signal]);
      try {
        const stream = await ai.models.generateContentStream({
          model,
          contents: [...contents, latest],
          config: {
            systemInstruction,
            abortSignal: attemptSignal,
            maxOutputTokens: 8192,
            ...(useSearch ? { tools: [{ googleSearch: {} }] } : {}),
          },
        });
        for await (const chunk of stream) {
          signal.throwIfAborted();
          const c = chunk.candidates?.[0];
          reason = c?.finishReason ?? reason;
          const meta = c?.groundingMetadata;
          for (const item of meta?.groundingChunks ?? []) {
            const url = item.web?.uri;
            if (!url || !urlSafe(url) || sources.some((s) => s.url === url) || sources.length >= 10)
              continue;
            const source = { url, title: (item.web?.title || new URL(url).hostname).slice(0, 150) };
            if (Buffer.byteLength(JSON.stringify([...sources, source])) < 15000) sources.push(source);
          }
          const html = meta?.searchEntryPoint?.renderedContent;
          if (html && Buffer.byteLength(html) < 48000) entry = html;
          cached = chunk.usageMetadata?.cachedContentTokenCount ?? cached;
          promptTokens = chunk.usageMetadata?.promptTokenCount ?? promptTokens;
          const text = c?.content?.parts
            ?.filter((p) => !p.thought && p.text)
            .map((p) => p.text)
            .join('');
          if (!text) continue;
          clearTimeout(timer);
          raw += text;
          if (raw.length > 90000)
            throw new ApiError(
              502,
              'The response exceeded the display limit. Ask a more focused question.',
            );
          if (!preparing) {
            const visible = visiblePrefix(raw);
            if (visible.text.length > 30000)
              throw new ApiError(502, 'The response is too long. Please narrow your question.');
            if (visible.text.length > sent) {
              emit({ type: 'text', text: visible.text.slice(sent) });
              sent = visible.text.length;
            }
            if (visible.preparing) {
              preparing = true;
              emit({ type: 'preparing' });
            }
          }
        }
        signal.throwIfAborted();
        if (reason && reason !== 'STOP')
          throw new ApiError(
            502,
            reason === 'MAX_TOKENS'
              ? 'Gemini reached its response limit. Try a narrower question.'
              : 'Gemini could not complete this answer. Try rephrasing your question.',
          );
        if (!raw.trim())
          throw new ApiError(502, 'Gemini returned an empty answer. Try a more specific question.');
        return {
          raw,
          model,
          sources: sources.length ? sources : fallback.sources,
          entry,
          clipped,
          cached,
          promptTokens,
          origin: sources.length
            ? 'google'
            : fallback.sources.length
              ? 'official'
              : opts.search
                ? 'unavailable'
                : 'off',
        };
      } catch (e) {
        signal.throwIfAborted();
        const status = opening.signal.aborted ? 408 : errorStatus(e);
        if (!useSearch && model === primary() && !raw && [408, 429, 503].includes(status))
          primaryCooldown = Date.now() + 30_000;
        if (
          raw ||
          e instanceof ApiError ||
          (![0, 404, 408, 429, 500, 502, 503, 504].includes(status) &&
            !(useSearch && [400, 403].includes(status)))
        )
          throw e;
        lastError = e;
      } finally {
        clearTimeout(timer);
      }
    }
    if (useSearch && errorStatus(lastError) === 429) searchCooldown = Date.now() + 120_000;
  }
  throw lastError;
}
