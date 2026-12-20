// Use the same readable notation in the stream, persisted text and old chats.
// Leave normal dollar prices and code samples intact. Never enable raw HTML.
const operators: Record<string, string> = {
  geq: '≥',
  ge: '≥',
  leq: '≤',
  le: '≤',
  gt: '>',
  lt: '<',
  approx: '≈',
  times: '×',
  cdot: '·',
  div: '÷',
  pm: '±',
  rightarrow: '→',
  '%': '%',
};
export function answerMarkdown(text: string) {
  return text
    .replace(/<br\s*\/?>\s*(•\s*)?/gi, (_, bullet) => (bullet ? ' • ' : ' · '))
    .replace(/\$([^$\n]{1,160})\$/g, (full, inside: string) => {
      if (!/\\(?:[a-z]+|%)/i.test(inside)) return full;
      const normalized = inside.replace(/\\([a-z]+|%)/gi, (raw, op) => operators[op] ?? raw);
      return normalized.includes('\\') ? full : normalized.trim();
    });
}
