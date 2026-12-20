import type { Learned } from '../parseAbstractResponse';
import type { Profile } from '../types';
import { profileSchema } from '../validation';

const normalize = (s: string) => s.toLowerCase().replaceAll(/[^a-z0-9\u0900-\u0dff]/g, '');
const sensitive =
  /(?:\b(?:password|passcode|aadhaar|pan card|account number|upi id|email|mobile number|phone number|api key|depression|medication|diagnos\w*|religion|caste)\b|@|\d{9,})/i;
const excluded =
  /\b(?:example|hypothetical|pretend|imagine|suppose|my (?:friend|cousin|sibling|brother|sister)|do not (?:save|remember)|don['’]?t (?:save|remember)|forget (?:my|this))\b/i;
const amount =
  /(?:budget(?:\s+is)?|(?:afford|spend|below|under|up to|maximum|at most))\s*(?:of|around|about|is|:|=)?\s*(?:rs\.?|inr|₹)?\s*([\d,]+(?:\.\d+)?)\s*(lakhs?|lacs?|l\b|k\b|thousand)?/i;
function budget(text: string) {
  const match = text.match(amount);
  if (!match || !/(?:\byr\b|\/yr|\byear(?:ly)?\b|annual|per annum|\bp\.?a\.?\b)/i.test(text)) return;
  const value =
    Number(match[1].replaceAll(',', '')) *
    (/^l/i.test(match[2]) ? 100000 : /^k|thousand/i.test(match[2]) ? 1000 : 1);
  if (Number.isInteger(value) && value >= 100 && value <= 50_000_000) return value;
}
const keys: Partial<Record<keyof Profile, string>> = {
  annual_budget_inr: 'budget',
  target_degree: 'target_degree',
  preferred_locations: 'preferred_locations',
  highest_education: 'highest_education',
  current_course: 'current_course',
  current_city: 'current_city',
  current_institution: 'current_institution',
  career_goal: 'career_goal',
  interests: 'interests',
  exam_scores: 'exam_scores',
};
// Treat output as suggestions. Require evidence from this user message,
// never an attachment, old prompt, assistant suggestion or a website.
export function supportedFacts(text: string, learned: Learned, previous: Profile): Learned {
  const result: Learned = { patch: {}, facts: [], summary: learned.summary };
  if (excluded.test(text)) return { ...result, summary: undefined };
  const personal =
    /\b(?:i|i['’]m|im|my|me|mine|we|our|studying|scored|budget|currently|want|prefer|looking for|aiming for|interested in|targeting)\b/i.test(
      text,
    ) || /^(?:\d{1,2}(?:th)?\s+|b\.?\s?tech|diploma|undergrad)/i.test(text);
  if (!personal) return result;
  const money = budget(text);
  const flat = normalize(text);
  const supports = (v: unknown) =>
    !sensitive.test(String(v)) && !!normalize(String(v)) && flat.includes(normalize(String(v)));
  const patch = result.patch;
  for (const [key, value] of Object.entries(learned.patch)) {
    if (value == null || value === '') continue;
    if (key === 'annual_budget_inr') {
      if (money != null) patch.annual_budget_inr = money;
      continue;
    }
    if (key === 'exam_scores' && typeof value === 'object') {
      const scores = Object.fromEntries(
        Object.entries(value).filter(([k, v]) => !sensitive.test(k) && supports(v)),
      );
      if (Object.keys(scores).length) patch.exam_scores = scores;
      continue;
    }
    if (key === 'currently_studying') {
      if (
        typeof value === 'boolean' &&
        /study|studying|currently|pursuing|graduated|enrolled|in (?:class|grade|\d{1,2}th)/i.test(text)
      )
        patch.currently_studying = value;
      continue;
    }
    if (Array.isArray(value)) {
      const supported = value.filter(supports);
      if (supported.length) Object.assign(patch, { [key]: supported });
    } else if (supports(value)) Object.assign(patch, { [key]: value });
  }
  // Living in a city alone is not a stated preference to study there.
  const preference =
    /\b(?:prefer(?:red)?|open to|willing to|want to study|look(?:ing)? for (?:a |an )?(?:school|college|university)|stay in|targeting|move to|want to attend)\b/i.test(
      text,
    );
  if (!preference && patch.preferred_locations && patch.current_city) {
    patch.preferred_locations = patch.preferred_locations.filter(
      (city) => normalize(city) !== normalize(patch.current_city!),
    );
    if (!patch.preferred_locations.length) delete patch.preferred_locations;
  }
  const classLevel = text.match(
    /\b(?:doing|studying|currently in|i(?:'m| am) in|pursuing)\s+((?:class\s*)?(?:11|12)(?:th)?\s+(?:PCM[B]?|PCB|science|arts|commerce|humanities|business studies))\b/i,
  );
  if (classLevel) {
    patch.current_course = classLevel[1];
    patch.currently_studying = true;
    // A course the student is still taking is not a qualification already earned.
    if (patch.highest_education && normalize(patch.highest_education) === normalize(classLevel[1]))
      delete patch.highest_education;
  }
  if (
    money != null &&
    /(?:\bmy\b|\bi\b|\bbudget\b)/i.test(text) &&
    !/\b(?:loan|fees? at|salary|package|rent|scholarship)\b/i.test(text)
  )
    patch.annual_budget_inr = money;
  if (
    patch.exam_scores &&
    !profileSchema.shape.exam_scores.safeParse({ ...previous.exam_scores, ...patch.exam_scores }).success
  )
    delete patch.exam_scores;
  const facts = new Map<string, Learned['facts'][number]>();
  const evidence = new Set(text.toLowerCase().match(/[\p{Letter}\p{Number}]{3,}/gu) ?? []);
  for (const f of learned.facts) {
    if (sensitive.test(f.fact_text) || sensitive.test(f.memory_key)) continue;
    if (f.category === 'budget' && money == null) continue;
    if (
      !preference &&
      /prefer(?:s|red|ence)?|wants? to study in/i.test(f.fact_text) &&
      f.category === 'location'
    )
      continue;
    const terms = f.fact_text.toLowerCase().match(/[\p{Letter}\p{Number}]{3,}/gu) ?? [];
    if (
      !terms.some(
        (t) =>
          evidence.has(t) &&
          ![
            'the',
            'for',
            'and',
            'student',
            'with',
            'that',
            'have',
            'this',
            'are',
            'from',
            'college',
            'university',
          ].includes(t),
      )
    )
      continue;
    const key = f.category === 'budget' ? 'budget' : f.memory_key;
    facts.set(key, { ...f, memory_key: key });
  }
  if (patch.annual_budget_inr != null)
    facts.set('budget', {
      category: 'budget',
      memory_key: 'budget',
      fact_text: 'Annual fee budget of ₹' + patch.annual_budget_inr.toLocaleString('en-IN') + '.',
    });
  // Keep a stable, editable entry for each independently supported value,
  // including when the model supplied a memory for just one of several facts.
  {
    for (const [k, value] of Object.entries(patch)) {
      const key = keys[k as keyof Profile];
      if (!key || key === 'budget') continue;
      const readable = Array.isArray(value)
        ? value.join(', ')
        : typeof value === 'object'
          ? Object.entries(value!)
              .map(([name, score]) => name + ' ' + score)
              .join(', ')
          : String(value);
      if (!readable || sensitive.test(readable)) continue;
      for (const [candidate, fact] of facts) {
        if (
          candidate !== key &&
          fact.category !== 'target_colleges' &&
          normalize(fact.fact_text).includes(normalize(readable))
        )
          facts.delete(candidate);
      }
      const labels: Record<string, string> = {
        preferred_locations: 'Preferred locations',
        highest_education: 'Education',
        target_degree: 'Target degree',
        current_course: 'Studying',
        current_city: 'Current city',
        current_institution: 'Current institution',
        career_goal: 'Career goal',
        interests: 'Interests',
        exam_scores: 'Exam scores',
      };
      facts.set(key, {
        memory_key: key,
        category:
          key === 'exam_scores'
            ? 'exam_scores'
            : key === 'career_goal'
              ? 'career_goal'
              : key === 'current_city' || key === 'preferred_locations'
                ? 'location'
                : key === 'interests'
                  ? 'preference'
                  : 'academics',
        fact_text: ((labels[key] ?? key.replaceAll('_', ' ')) + ' · ' + readable).slice(0, 300),
      });
    }
  }
  result.facts = [...facts.values()].slice(0, 12);
  return result;
}
export function rollingSummary(
  text: string,
  answer: string,
  previous: string | null,
  suggestion?: string,
) {
  if (excluded.test(text) || sensitive.test(text)) return null;
  if (suggestion && !sensitive.test(suggestion)) return suggestion.slice(0, 600);
  const clean = (s: string) =>
    s
      .replace(/[*_#|`]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const firstSentence = clean(answer).split(/(?<=[.!?])\s+(?=[A-Z])/)[0];
  const clip = (v: string, n: number) =>
    v.length <= n ? v : v.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
  return [previous ? clip(previous, 170) : '', clip(clean(text), 180), clip(firstSentence, 230)]
    .filter(Boolean)
    .join(' ')
    .slice(0, 600);
}
