import { inputSchema } from '@/lib/validation';
import { ApiError, body, databaseError, noCache, route } from '@/lib/server/http';
import { admit } from '@/lib/server/rate';
import { contextFor } from '@/lib/server/context';
import { prepareFiles } from '@/lib/server/files';
import { estimateTokens, needsSearch } from '@/lib/context';
import { parseAbstractResponse } from '@/lib/parseAbstractResponse';
import { generate, publicFailure } from '@/lib/server/gemini';
import { supportedFacts, rollingSummary } from '@/lib/server/learning';
import type { Message } from '@/lib/types';
import { defaultEstimate, rupees } from '@/lib/finance';

export const runtime = 'nodejs';
export const maxDuration = 180;
export const dynamic = 'force-dynamic';

function finishText(content: string) {
  if (!content) throw new ApiError(502, 'Gemini didn’t provide a visible answer. Please try again.');
  let count = 0;
  const clean = content.replace(
    /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu,
    (emoji) => (++count <= 3 ? emoji : ''),
  );
  const question = /[?？][\s*_"’”]*$/.test(clean) ? '' : '\n\nWhat would you like to explore next?';
  const result = clean + question + (count ? '' : ' 🎓');
  if (result.length > 30000)
    throw new ApiError(502, 'The answer was too long to display. Try a more specific question.');
  return result;
}

export const POST = route(async (req, identity) => {
  const input = await body(req, inputSchema, 18_000_000);
  const temporary = input.mode === 'temporary',
    personalized = input.mode === 'personal';
  await admit(req, identity.uid, temporary);
  const files = prepareFiles(input.attachments);
  const text = input.text || 'Please explain the attached material and summarise its important details.';
  const questionTokens = estimateTokens(text, files.tokens);
  const { active, version, runtime } = await contextFor(identity, input, questionTokens);
  const search = needsSearch(text, input.webSearch);
  const cancel = new AbortController();
  const signal = AbortSignal.any([req.signal, cancel.signal, AbortSignal.timeout(168000)]);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      const emit = (event: Record<string, unknown>) => {
        if (!cancel.signal.aborted && !req.signal.aborted)
          controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      };
      let content = '',
        saving = false;
      const heartbeat = setInterval(() => emit({ type: 'ping' }), 12000);
      try {
        emit({ type: 'status', message: search ? 'Checking current details…' : 'Thinking…' });
        const answer = await generate({
          runtime,
          history: active.history,
          text,
          files: files.parts,
          search,
          manualSearch: input.webSearch,
          signal,
          emit,
        });
        const parsed = parseAbstractResponse(answer.raw, text, !!version);
        const comparison = parsed.widgets.find((w) => w.type === 'college_comparison');
        let prose = parsed.content;
        if (comparison && prose && !/\|?\s*:?-{2,}:?\s*\|\s*:?-{2,}/.test(prose)) {
          const safeCell = (s?: string | null) =>
            s?.replace(/[|\r\n]/g, ' ').trim() || 'Check with campus';
          const rows = comparison.colleges.map(
            (c) =>
              '| ' +
              safeCell(c.name) +
              ' | ' +
              safeCell(c.entrance_exams?.join(', ')) +
              ' | ' +
              (c.annual_tuition_inr == null ? 'Check with campus' : rupees(c.annual_tuition_inr)) +
              ' |',
          );
          const paragraphs = prose.split(/\n{2,}/);
          paragraphs.splice(
            1,
            0,
            ['| College | Entrance exams | Annual tuition |', '| --- | --- | ---: |', ...rows].join(
              '\n',
            ),
          );
          prose = paragraphs.join('\n\n');
        }
        content = finishText(prose);
        if (
          /\b(scholarships?|fee calculator|financial aid|calculate (?:my |the )?(?:fees?|cost)|education loan)\b/i.test(
            text,
          ) &&
          !parsed.widgets.some((w) => w.type === 'fee_calculator')
        ) {
          parsed.widgets.push({
            type: 'fee_calculator',
            title: 'Explore your costs',
            defaults: {
              ...defaultEstimate,
              annual_tuition_inr: 0,
              annual_hostel_inr: 0,
              expected_starting_salary_lpa: 0,
            },
          });
        }
        const message: Message & { token_estimate: number } = {
          id: input.answerId,
          role: 'assistant',
          content,
          widgets_payload: parsed.widgets,
          followups: parsed.followups,
          sources: answer.sources,
          grounding_entry: answer.entry,
          personalized_used: personalized,
          web_search_used: answer.origin === 'google' || answer.origin === 'official',
          model: answer.model,
          token_estimate: estimateTokens(content),
        };
        const warning = [
          answer.origin === 'official'
            ? 'Google Search was unavailable. I used the linked official pages.'
            : answer.origin === 'unavailable'
              ? 'Live sources were unavailable. Check current details with the institution.'
              : '',
          active.trimmed || answer.clipped
            ? 'This chat reached the context limit. Earlier turns were omitted.'
            : '',
        ]
          .filter(Boolean)
          .join(' ');
        let updated = false;
        signal.throwIfAborted();
        if (!temporary) {
          const learned =
            version && runtime.profile ? supportedFacts(text, parsed.learned, runtime.profile) : null;
          const summary =
            learned && runtime.updateSummary
              ? rollingSummary(text, content, active.summary, learned.summary)
              : null;
          saving = true;
          const { data, error } = await identity.db.rpc('save_chat_turn', {
            p_session: input.sessionId,
            p_new: input.newChat,
            p_expected: active.count,
            p_title: text.replace(/\s+/g, ' ').slice(0, 82),
            p_personalized: personalized,
            p_question: {
              id: input.questionId,
              content: text,
              token_estimate: questionTokens,
              attachments_meta: files.meta,
            },
            p_answer: { ...message, warning },
            p_version: version,
            p_patch: learned?.patch ?? {},
            p_facts: learned?.facts ?? [],
            p_summary: summary,
          });
          databaseError(error);
          if (data?.duplicate)
            throw new ApiError(409, 'This answer was already saved. Reopen the conversation to see it.');
          updated = !!data?.updated;
        }
        emit({
          type: 'done',
          message: { ...message, updated, warning },
          saved: !temporary,
          sourceMode: answer.origin,
          usage: { promptTokens: answer.promptTokens, cachedTokens: answer.cached },
        });
      } catch (e) {
        emit({
          type: 'error',
          message: saving
            ? 'I couldn’t confirm this answer was saved. Reopen history before trying again.'
            : publicFailure(e),
          ...(saving ? { content, checkHistory: true } : {}),
        });
      } finally {
        clearInterval(heartbeat);
        if (!cancel.signal.aborted) controller.close();
      }
    },
    cancel() {
      cancel.abort();
    },
  });
  return new Response(stream, {
    headers: {
      ...noCache,
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
