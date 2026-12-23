import { h } from './dom.js';

export interface FieldDef {
  key: string; label: string; type?: 'text' | 'email' | 'number' | 'textarea' | 'date' | 'select'; required?: boolean; placeholder?: string; wide?: boolean; step?: string; min?: string;
  /** For type 'select': the choices. Read when the form opens, so the caller can refresh the same array. */
  options?: readonly string[];
  /** For type 'select': the text shown for a choice when it differs from its value (for example COURIER shown as "Deliver by courier"). */
  optionLabels?: Readonly<Record<string, string>>;
}

/** Renders labelled inputs from definitions and reads the values back. Used by every master-data form. */
export class FormBuilder {
  private readonly inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>();
  readonly element: HTMLElement;

  constructor(private readonly fields: FieldDef[], values: Record<string, unknown> = {}) {
    this.element = h('form', { class: 'form-grid', onsubmit: (e: Event) => e.preventDefault() });
    for (const f of this.fields) {
      const id = `f-${f.key}-${Math.random().toString(36).slice(2, 7)}`;
      const common = { id, name: f.key, placeholder: f.placeholder, required: f.required, value: String(values[f.key] ?? '') };
      const current = String(values[f.key] ?? '');
      const choices = f.type === 'select' ? [...new Set([...(f.options ?? []), ...(current && !(f.options ?? []).includes(current) ? [current] : [])])] : [];
      const input = f.type === 'textarea'
        ? h('textarea', { ...common, rows: 3 }, current)
        : f.type === 'select'
          ? h('select', { id, name: f.key, required: f.required }, h('option', { value: '' }, f.placeholder ?? 'Choose…'), ...choices.map(c => h('option', { value: c, selected: c === current }, f.optionLabels?.[c] ?? c)))
          : h('input', { ...common, type: f.type ?? 'text', step: f.step, min: f.min });
      this.inputs.set(f.key, input);
      this.element.append(h('div', { class: `field${f.wide ? ' field-wide' : ''}` }, h('label', { for: id }, f.label + (f.required ? ' *' : '')), input));
    }
  }

  read<T extends Record<string, unknown>>(): T {
    const out: Record<string, unknown> = {};
    for (const [k, el] of this.inputs) out[k] = el.value;
    return out as T;
  }

  /**
   * Makes every box read-only (greyed out) or editable again.
   * @param on true to disable all boxes
   */
  setDisabled(on: boolean): void { for (const el of this.inputs.values()) el.disabled = on; }

  /**
   * Puts new values into the boxes that are already on the screen, without rebuilding the form (#473).
   * A box the person is typing in right now is left alone, and a box whose text is already the same is not touched.
   * @param values the new values by field name (fields not named are left as they are)
   * @param keep a box that must not be changed, for example the one with the cursor in it
   */
  setValues(values: Record<string, unknown>, keep: Element | null = null): void {
    for (const [k, el] of this.inputs) {
      if (!(k in values) || el === keep) continue;
      const next = String(values[k] ?? '');
      if (el.value === next) continue;
      if (el instanceof HTMLSelectElement && ![...el.options].some(o => o.value === next)) el.append(h('option', { value: next }, next));
      el.value = next;
    }
  }

  focus(): void { this.inputs.values().next().value?.focus(); }
}
