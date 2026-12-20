import { ApiError } from './http';
import { answerMarkdown } from '../answerMarkdown';
import type { Source } from '../types';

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
