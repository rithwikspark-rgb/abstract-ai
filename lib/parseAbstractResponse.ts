import { memorySchema, patchSchema, widgetSchema } from './validation';
import { forOneCollege } from './finance';
import type { Memory, Profile, Widget } from './types';

export type Learned = {
  patch: Partial<Profile>;
  facts: Pick<Memory, 'category' | 'memory_key' | 'fact_text'>[];
  summary?: string;
};
const label =
  /(?:`{3,}|~{3,})[ \t]*(?:json[ \t]*)?abstract[-_ ](widgets|follow[-_ ]?ups|memory[-_ ]updates|summary)\b/gi;
const hidden =
  /(?:`{3,}|~{3,})[ \t]*(?:abstract|json\b)|(?:^|\n)[ \t]*(?:abstract[-_ ](?:widgets|follow[-_ ]?ups|memory[-_ ]updates|summary)|\[\s*["{]|\{\s*")/i;

// A partial fence may arrive one character at a time. Release only a prefix
// that cannot become a machine block, including when a chunk ends in "```a".
export function visiblePrefix(raw: string, complete = false) {
  const start = raw.search(hidden);
  if (start >= 0) return { text: raw.slice(0, start).trimEnd(), preparing: true };
  if (complete) return { text: raw.trimEnd(), preparing: false };
  const tail = raw.match(
    /(?:[`~]{1,}\s*[\w-]*|(?:^|\n)[ \t]*(?:[\[{]\s*|a(?:b(?:s(?:t(?:r(?:a(?:c(?:t(?:[-_ ][\w-]*)?)?)?)?)?)?)?)?)?)$/i,
  );
  return { text: (tail ? raw.slice(0, tail.index) : raw).trimEnd(), preparing: false };
}

function readBlock(body: string): unknown {
  const json = body.split(/`{3,}|~{3,}/, 1)[0].trim();
  try {
    return JSON.parse(json);
  } catch {
    return undefined;
  }
}
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function questions(context: string) {
  if (/scholar|loan|fees?|cost|budget/i.test(context))
    return [
      'How much could a scholarship save me?',
      'What should I budget for besides tuition?',
      'Can you compare loan repayment options?',
    ];
  if (/exam|bitsat|cutoff|jee/i.test(context))
    return [
      'Can you make a weekly study plan?',
      'Which topics should I prioritise?',
      'How can I track my mock scores?',
    ];
  if (/career|placement|salary/i.test(context))
    return [
      'Which skills should I build first?',
      'What internships should I look for?',
      'How should I compare placement reports?',
    ];
  return [
    'Which courses would suit my goals?',
    'Can you compare the admission requirements?',
    'What should I check before applying?',
  ];
}
export function parseAbstractResponse(raw: string, question = '', allowLearning = false) {
  const visible = visiblePrefix(raw, true);
  const widgets: Widget[] = [];
  const followups = new Set<string>();
  const learned: Learned = { patch: {}, facts: [] };
  const matches = [...raw.matchAll(label)];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i],
      key = m[1].toLowerCase().replaceAll(/[_ -]/g, '');
    const data = readBlock(raw.slice(m.index! + m[0].length, matches[i + 1]?.index));
    if (key === 'widgets') {
      for (const w of Array.isArray(data) ? data : [data]) {
        if (widgets.length >= 3 || !record(w)) continue;
        if (w.type === 'fee_calculator' && record(w.defaults)) {
          const d = Object.fromEntries(Object.entries(w.defaults).filter(([, v]) => v != null));
          w.defaults = { ...d, loan_enabled: d.loan_enabled ?? Number(d.loan_percent) > 0 };
        }
        const parsed = widgetSchema.safeParse(w);
        if (
          parsed.success &&
          new TextEncoder().encode(JSON.stringify([...widgets, parsed.data])).length < 29000
        ) {
          const item = parsed.data;
          if (item.type === 'fee_calculator') {
            const defaults = forOneCollege(item.defaults);
            if (defaults !== item.defaults) item.title = 'Fee & ROI calculator';
            item.defaults = defaults;
          }
          widgets.push(item);
        }
      }
    }
    if (key === 'followups' && Array.isArray(data)) {
      for (const q of data) {
        if (
          typeof q === 'string' &&
          q.trim().length >= 6 &&
          q.length <= 145 &&
          !/[`\n{}\[\]]|abstract-(?:widgets|memory|followups)/i.test(q)
        )
          followups.add(q.trim());
      }
    }
    if (!allowLearning || !record(data)) continue;
    if (key === 'summary' && typeof data.summary === 'string')
      learned.summary = data.summary.trim().slice(0, 600);
    if (key === 'memoryupdates') {
      if (record(data.profile_patch)) {
        for (const [field, v] of Object.entries(data.profile_patch)) {
          if (v == null || v === '' || (typeof v === 'object' && Object.keys(v).length === 0)) continue;
          const parsed = patchSchema.safeParse({ [field]: v });
          if (parsed.success) Object.assign(learned.patch, parsed.data);
        }
      }
      if (Array.isArray(data.memories)) {
        for (const entry of data.memories.slice(0, 12)) {
          const f = memorySchema.safeParse(entry);
          if (f.success && !learned.facts.some((x) => x.memory_key === f.data.memory_key))
            learned.facts.push(f.data);
        }
      }
    }
  }
  if (followups.size < 2) for (const q of questions(question)) if (q !== question) followups.add(q);
  return { content: visible.text.trim(), widgets, followups: [...followups].slice(0, 3), learned };
}
