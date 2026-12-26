/** Keys that make a browser number box accept scientific notation or a sign: "e", "E", "+" and "-" (ticket #562). */
const BLOCKED = new Set(['e', 'E', '+', '-']);

/**
 * Whether a key press must be ignored in a number box (#562).
 * @param key the key's name from the keyboard event
 * @param shortcut true when Ctrl or Cmd is held, so the press is a shortcut (copy, paste, select all) and not a typed letter
 * @returns true to block the key
 */
export function blocksNumberKey(key: string, shortcut: boolean): boolean {
  return !shortcut && BLOCKED.has(key);
}

/**
 * Whether pasted text is a plain amount: digits with at most one "." or "," (#562).
 * @param text the pasted text
 * @returns true when it may go into a number box
 */
export function isPlainAmount(text: string): boolean {
  return /^\d+([.,]\d+)?$/.test(text.trim()) || /^[.,]\d+$/.test(text.trim());
}
