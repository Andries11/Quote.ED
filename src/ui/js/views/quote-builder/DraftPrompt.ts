import { h } from '../../core/dom.js';
import { Modal } from '../../core/Modal.js';
import { draftsFor, draftQuestion, type DraftInfo } from '../../core/DraftCheck.js';

/** The question "carry on with the draft or start a new quote?" shown on a NEW quote when the customer already has draft quotes (ticket #242). */
export class DraftPrompt {
  /** Customers already asked about, so the question is shown once per customer on one form. */
  private readonly asked = new Set<number>();
  /** True while drafts are being looked up or the question is on screen, so no automatic save creates another draft meanwhile (#393). */
  pending = false;

  /**
   * @param loadDrafts returns every draft quote (the user was already told if loading failed, and nothing is returned then)
   * @param carryOn called with the draft's id when the user chooses to carry on with it
   */
  constructor(private readonly loadDrafts: () => Promise<DraftInfo[] | undefined>, private readonly carryOn: (id: number) => void) {}

  /**
   * Asks the question if the customer has drafts and has not been asked about yet.
   * @param customerId the customer chosen on the new quote, or null for none
   * @param name the customer's name as shown to the user
   */
  async check(customerId: number | null, name: string): Promise<void> {
    if (customerId === null || this.asked.has(customerId)) return;
    this.asked.add(customerId);
    this.pending = true;
    const drafts = draftsFor((await this.loadDrafts()) ?? [], customerId);
    if (!drafts.length) { this.pending = false; return; }
    Modal.open('Draft quote already exists', h('p', {}, draftQuestion(name, drafts)), [
      { label: 'Start a new quote', onClick: () => { this.pending = false; } },
      { label: `Carry on with ${drafts[0].quoteNumber}`, primary: true, onClick: () => { this.pending = false; this.carryOn(drafts[0].id); } },
    ]);
  }
}
