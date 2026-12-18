type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined>;

/** Tiny element builder. Text goes in via textContent, so user data can never inject markup. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, '').toLowerCase(), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'value') (el as unknown as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export const clear = (el: HTMLElement): void => el.replaceChildren();

export { money } from './MoneyFormat.js';
export const statusLabel = (s: string): string => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, c => c.toUpperCase());
export const statusBadge = (s: string): HTMLElement => h('span', { class: `badge badge-${s.toLowerCase()}` }, statusLabel(s));
export const todayIso = (): string => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const debounce = <A extends unknown[]>(fn: (...a: A) => void, ms: number) => { let t: number | undefined; return (...a: A) => { clearTimeout(t); t = window.setTimeout(() => fn(...a), ms); }; };

/**
 * A small dustbin icon in the current text colour (the button's CSS makes it red). Plain SVG shapes, nothing loaded from outside.
 * It is parsed from markup, so the browser puts it in the right namespace without any web address having to be written in our code
 * (a test forbids every web address in src: the update check is the app's only network access).
 */
export function trashIcon(): Element {
  const t = document.createElement('template');
  t.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M4 7h16"/><path d="M9 7V5h6v2"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';
  return t.content.firstElementChild!;
}
