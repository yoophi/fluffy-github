/** The prompts sent before, the newest last and each one once. */
export const remember = (prompts: string[], text: string) => [...prompts.filter(prompt => prompt !== text), text].slice(-50);

/**
 * Where ArrowUp (-1) or ArrowDown (1) leads from `at`; `prompts.length` is the user's own draft.
 * Undefined when the key should move the caret: it recalls only at the edge of the text, or right after recalling.
 */
export function recall(prompts: string[], at: number, by: 1 | -1, { value, selectionStart, selectionEnd }: Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd">) {
  const atEnd = selectionStart === value.length;
  if (selectionStart !== selectionEnd || !(by < 0 ? selectionStart === 0 || (atEnd && at < prompts.length) : atEnd)) return;
  const next = at + by;
  return next >= 0 && next <= prompts.length ? next : undefined;
}
