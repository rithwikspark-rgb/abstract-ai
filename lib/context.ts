import type { Turn } from './types';
export const ACTIVE_BUDGET = 900_000;
export const CACHE_THRESHOLD = 32_000;
export function estimateTokens(text: string, attachmentTokens = 0) {
  return Math.ceil(text.length / 4) + Math.max(0, Math.ceil(attachmentTokens));
}

export type HistoryTurn = Turn & { token_estimate?: number; attachments_meta?: { name: string }[] };
export function asText(m: HistoryTurn) {
  const files = m.attachments_meta?.map((f) => f.name).join(', ');
  return files ? m.content + '\n[Earlier attachment names only: ' + files + ']' : m.content;
}
export function costOf(m: HistoryTurn) {
  return Math.max(m.token_estimate ?? 0, estimateTokens(asText(m)), 1);
}
// Work backwards and stop at the first overflowing turn. Never introduce
// a gap or a leading assistant answer with its corresponding prompt missing.
export function packHistory(chronological: HistoryTurn[], budget = ACTIVE_BUDGET) {
  let start = chronological.length,
    tokens = 0;
  while (start > 0) {
    const cost = costOf(chronological[start - 1]);
    if (tokens + cost > budget) break;
    tokens += cost;
    start--;
  }
  while (start < chronological.length && chronological[start].role === 'assistant')
    tokens -= costOf(chronological[start++]);
  return { history: chronological.slice(start), tokens, trimmed: start > 0 };
}
export function needsSearch(text: string, requested = false, hasFiles = false) {
  if (requested) return true;
  // A request to read a document, recall a chat or talk through anxiety
  // doesn't require external information just because it mentions college.
  const current =
    /\b(current|latest|updated|today|online|official|verify|fact.check|web|search|look up)\b/i.test(
      text,
    );
  if (!current) {
    if (
      hasFiles &&
      /\b(attached|attachment|this (?:file|photo|image|document|brochure|pdf|chart)|from the (?:file|photo|image|document|brochure|pdf|chart))\b/i.test(
        text,
      )
    )
      return false;
    if (
      /\b(did we (?:discuss|talk about|compare)|do you remember|previous chat|earlier in (?:the|this) chat)\b/i.test(
        text,
      ) &&
      !/\b(check|validate|compare (?:the|their))\b/i.test(text)
    )
      return false;
    if (
      /\b(stressed|worried|anxious|overwhelmed|nervous)\b/i.test(text) &&
      !/\b(admission\w*|fees?|costs?|deadlines?|scholarships?|eligibility|exams?|cut.?offs?|rankings?|20\d\d)\b/i.test(
        text,
      )
    )
      return false;
  }
  return (
    current ||
    /\b(?:jntuh|osmania|gate)\b/i.test(text) ||
    /\b(germany|amity|bitsat|bits|vit|iit\w*|nit\w*|cuet|jee|iiit\w*|colleges?|universit(?:y|ies)|institutes?|admissions?|placement\w*|rankings?|nirf|fees?|costs?|tuition|packages?|scholarships?|aid|cut[- ]?offs?|deadlines?|latest|current|eligibility|exams?|courses?|programmes?|syllabus|accreditation|entrance|cmat|cat|neet|20[2-9]\d)\b/i.test(
      text,
    )
  );
}
