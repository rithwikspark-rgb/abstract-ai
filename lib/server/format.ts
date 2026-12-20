import { ApiError } from './http';
import { answerMarkdown } from '../answerMarkdown';
import { rupees } from '../finance';
import type { Comparison, Source } from '../types';

// Keep a table-only answer useful when the model skips the requested
// decision points. Calculate the spread from the same figures as the cards.
export function comparisonTakeaways(prose: string, comparison: Comparison) {
  if (!prose.trim() || /^\s*(?:[-*+]|\d+[.)])\s+\S/m.test(prose)) return prose;
  const fees = comparison.colleges
    .map((c) => c.annual_tuition_inr)
    .filter((fee): fee is number => fee != null && fee > 0);
  const difference = Math.max(...fees) - Math.min(...fees);
  const tuition =
    fees.length === comparison.colleges.length && difference > 0
      ? 'The annual tuition figures on the cards differ by up to ' +
        rupees(difference) +
        '. Check which fee category applies to you.'
      : 'Check the annual tuition, compulsory fees and hostel costs for your exact campus and course.';
  const bullets =
    '- **Fees.** ' +
    tuition +
    '\n- **Placements.** Ask each department for the placement rate and median salary for the same course and graduating year.';
  const paragraphs = prose.split(/\n{2,}/);
  const index = paragraphs.findIndex((p) => /\|\s*:?-{2,}:?\s*\|/.test(p));
  paragraphs.splice(index < 0 ? 1 : index + 1, 0, bullets);
  return paragraphs.join('\n\n');
}

export function finishText(content: string, sources: Source[] = []) {
  if (!content) throw new ApiError(502, 'Gemini didn’t provide a visible answer. Please try again.');
  let count = 0;
  const linked = answerMarkdown(content).replace(/\[([^\[\]\n]{1,150})\](?!\()/g, (label, title) => {
    const source = sources.find((s) => s.title === title);
    if (!source || !/^https:\/\/[^<>\s]+$/.test(source.url)) return label;
    return label + '(<' + source.url + '>)';
  });
  const clean = linked.replace(
    /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}\uFE0F?)*/gu,
    (emoji) => (++count <= 3 ? emoji : ''),
  );
  // A question followed by a decorative emoji is still a question.
  const question = /[?？][\s*_"'”’\p{Extended_Pictographic}\uFE0F\p{Emoji_Modifier}\u200D]*$/u.test(
    clean,
  )
    ? ''
    : '\n\nWhat would you like to explore next?';
  const result = clean + question + (count ? '' : ' 🎓');
  if (result.length > 30000)
    throw new ApiError(502, 'The answer was too long to display. Try a more specific question.');
  return result;
}
