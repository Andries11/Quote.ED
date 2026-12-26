import { h } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import { UiError } from '../core/UiError.js';
import type { AppContext } from '../core/View.js';
import type { SyncJoinAnswer, SyncStatus } from '../types.js';
import { leaveText } from '../core/leaveText.js';
import { ReplacedEditsList } from './ReplacedEditsList.js';

/** Likely reasons two PCs cannot see each other, shown when none is found (#384). */
const NOT_FOUND_HELP = [
  'Quote.ED is open on the other PC with sync on, and both PCs run the same version.',
  'Both PCs are on the same network (the same router or Wi-Fi), not a guest Wi-Fi.',
  'Windows calls the network Private, not Public (Settings > Network & internet).',
  'Windows Firewall allows Quote.ED on private networks (it asks once, the first time).',
  'No VPN is switched on.',
];

/** Why sync is off after a restore, and what switching it on does (#415, owner decision). */
const RESTORED = 'Sync was switched off on this PC because a backup was restored. If you switch it on again, the restored data is copied to the other PCs. To take the group\'s data instead, leave the group and join again.';

/**
 * @param c counts from one PC
 * @returns them in words, for example "3 customers, 5 quotes and 2 invoices"
 */
const inWords = (c: Record<string, number>): string => `${c.customers ?? 0} customers, ${c.quotes ?? 0} quotes and ${c.invoices ?? 0} invoices`;

/**
 * The "Sync between PCs" section of the Settings screen (#384): start a group on the PC that has the data, join it from the others with the
 * code, switch sync on or off, see the other PCs and leave the group. Owner decisions on #380 and #385 are explained where they apply.
 */
export class SyncPanel {
  private readonly body = h('div', {});
  private readonly message = h('div', { class: 'muted', id: 'sync-message', role: 'status' });
  private readonly codeInput = h('input', { id: 'sync-code', placeholder: 'XXXX-XXXX-XXXX', 'aria-label': 'Sync code from the other PC', maxlength: '20', autocomplete: 'off' }) as HTMLInputElement;
  private readonly startButton = h('button', { class: 'btn', type: 'button', id: 'sync-start', onclick: () => void this.running(() => this.start()) }, 'Start syncing on this PC');
  private readonly joinButton = h('button', { class: 'btn', type: 'button', id: 'sync-join', onclick: () => void this.running(() => this.join(false)) }, 'Join');
  private readonly root: HTMLElement;
  private readonly replaced: ReplacedEditsList;
  private shown = '';
  private busy = false;
  /** The code the person chose to see with "Show code" (#421); every other code stays hidden. A new panel starts with none. */
  private revealed: string | null = null;

  /** @param ctx the app's services and notices */
  constructor(private readonly ctx: AppContext) {
    this.replaced = new ReplacedEditsList(ctx);
    this.root = h('section', { class: 'panel sync', id: 'sync-panel' }, h('h2', {}, 'Sync between PCs'),
      h('p', { class: 'muted' }, 'Keep customers, products, quotes and invoices the same on the PCs in your shop. Sync uses only your shop\'s own network, never the internet.'),
      this.body, this.message, this.replaced.render());
  }

  /**
   * Builds the section and keeps it up to date every 3 seconds while it is on screen.
   * @returns the section
   */
  render(): HTMLElement {
    void this.refresh();
    const timer = window.setInterval(() => { if (!this.root.isConnected) window.clearInterval(timer); else void this.refresh(); }, 3000);
    return this.root;
  }

  /**
   * Reads the status and redraws when it changed. Never fails the Settings screen.
   * @returns when done
   */
  private async refresh(): Promise<void> {
    if (this.busy) return;
    void this.replaced.refresh();
    try { this.show(await this.ctx.services.sync.status()); } catch { /* Settings must never fail because of sync */ }
  }

  /**
   * Draws the section for this status.
   * @param s the status
   */
  private show(s: SyncStatus): void {
    const key = JSON.stringify(s);
    if (key === this.shown) return;
    this.shown = key;
    this.body.replaceChildren(...(s.setUp ? this.group(s) : this.setup()));
  }

  /**
   * @returns the two ways in: start a group here, or join one with its code
   */
  private setup(): HTMLElement[] {
    return [
      h('p', {}, h('strong', {}, 'On the PC that has your data: '), this.startButton),
      h('p', { class: 'logo-row' }, h('strong', {}, 'On each other PC:'), ' type the code shown on the first PC ', this.codeInput, this.joinButton),
    ];
  }

  /**
   * @param s the status
   * @returns the group's code, this PC's numbers, the other PCs, problems and the buttons
   */
  private group(s: SyncStatus): HTMLElement[] {
    const toggle = h('input', { type: 'checkbox', id: 'sync-toggle', onchange: () => void this.toggle(toggle, s.restored) }) as HTMLInputElement;
    toggle.checked = s.on;
    const seen = s.peers.filter(p => p.online);
    const help = s.on && seen.length === 0 ? h('div', { id: 'sync-help' }, h('p', {}, 'No other PC found yet. Check that:'), h('ul', {}, ...NOT_FOUND_HELP.map(t => h('li', {}, t)))) : null;
    return [
      ...(s.restored ? [h('p', { role: 'alert', id: 'sync-restored' }, RESTORED)] : []),
      h('label', { class: 'check', for: 'sync-toggle' }, toggle, ' Sync is on'),
      this.codeLine(s.code ?? ''),
      h('p', { class: 'muted', id: 'sync-letter' }, `This PC (${s.pcName}) numbers new quotes ${s.letter ? `QT-${s.letter}000001, QT-${s.letter}000002 and so on, and invoices INV-${s.letter}000001 and so on` : 'as before (QT-000125 and so on)'}, so two PCs never give out the same number.`),
      ...(s.error ? [h('p', { role: 'alert' }, s.error)] : []),
      h('ul', { id: 'sync-peers' }, ...s.peers.map(p => h('li', {}, `${p.name}: ${p.online ? 'online' : 'not seen recently'}${p.lastSync ? `, last synced at ${new Date(p.lastSync).toLocaleTimeString()}` : ''}`,
        ...(p.problem ? [h('div', { class: 'muted' }, p.problem)] : [])))),
      ...(help ? [help] : []),
      ...(s.problems.length ? [h('div', { id: 'sync-problems' }, h('p', {}, 'Not copied:'), h('ul', {}, ...s.problems.map(t => h('li', {}, t))))] : []),
      h('div', { class: 'logo-row' },
        h('button', { class: 'btn', type: 'button', id: 'sync-now', disabled: !s.on, onclick: () => void this.act(() => this.ctx.services.sync.syncNow(), 'Synced.') }, 'Sync now'),
        h('button', { class: 'btn', type: 'button', id: 'sync-leave', onclick: () => void this.leave() }, 'Leave the sync group')),
    ];
  }

  /**
   * Runs Start or Join with both their buttons off, so neither can run twice at once (#420).
   * @param fn Start or Join
   * @returns when it has finished
   */
  private async running(fn: () => Promise<void>): Promise<void> {
    this.startButton.disabled = this.joinButton.disabled = true;
    try { await fn(); } finally { this.startButton.disabled = this.joinButton.disabled = false; }
  }

  /**
   * The group's code, hidden until the person presses "Show code" (owner decision on #421), so it is not on screen or in a screenshot by
   * accident. The choice holds when the section redraws; coming back to Settings builds a new panel, so the code is hidden again.
   * @param code the group's code
   * @returns the line with the code (••••-••••-•••• while hidden) and the "Show code" / "Hide code" button
   */
  private codeLine(code: string): HTMLElement {
    const text = h('strong', { class: 'sync-code', id: 'sync-code-shown' });
    const button = h('button', { class: 'btn btn-small', type: 'button', id: 'sync-show-code' });
    const paint = (): void => { const on = this.revealed === code; text.textContent = on ? code : '••••-••••-••••'; button.textContent = on ? 'Hide code' : 'Show code'; };
    button.addEventListener('click', () => { this.revealed = this.revealed === code ? null : code; paint(); });   // in place, so the button keeps the focus
    paint();
    return h('p', {}, 'Code for joining other PCs: ', text, ' ', button);
  }

  /**
   * Starts a group on this PC after a confirmation.
   * @returns when done
   */
  private async start(): Promise<void> {
    if (!await Modal.confirm('Start syncing on this PC?', 'Do this on the PC that has your data. This PC then shows a code: type it on each other PC to join. Sync uses only your shop\'s own network.', 'Start syncing')) return;
    await this.act(() => this.ctx.services.sync.startGroup(), 'Sync is on. Type the code on your other PCs.');
  }

  /**
   * Joins the group of the typed code. When this PC has data of its own, asks first; that data is then backed up and kept, and shared with the group (#497, owner decision 26 Dec 2026).
   * @param replace true once the person agreed to the backup and the merge
   * @returns when done
   */
  private async join(replace: boolean): Promise<void> {
    this.busy = true;
    this.message.textContent = 'Looking for the other PC. This can take up to 12 seconds…';
    let a: SyncJoinAnswer;
    try { a = await this.ctx.services.sync.join(this.codeInput.value, replace); }
    catch (e) { this.message.textContent = e instanceof UiError ? e.message : 'Could not join.'; this.busy = false; return; }
    this.busy = false;
    this.message.textContent = '';
    if (a.outcome === 'bad-code') this.message.textContent = 'That is not a sync code. A code has 12 letters and digits, for example K7QM-3XRD-9PWA.';
    else if (a.outcome === 'not-found') this.message.replaceChildren(h('p', {}, 'No PC with this code was found. Check that:'), h('ul', {}, ...NOT_FOUND_HELP.map(t => h('li', {}, t))));
    else if (a.outcome === 'starter-away') this.message.textContent = 'Switch on the PC where sync was started, open Quote.ED there, then join again. If that PC has left the group, start a new group.';
    else if (a.outcome === 'other-version') this.message.textContent = `${a.peer} runs Quote.ED ${a.app}. Update both PCs to the same version, then join again.`;
    else if (a.outcome === 'confirm') {
      const yes = await Modal.confirm('Join and combine the data?', `This PC already has ${inWords(a.here)}. Joining first saves them in a backup. Nothing is deleted: this PC's data is added to the data from ${a.peer} (${inWords(a.there)}) on every PC. If two quotes or invoices have the same number, the newer one gets a -2 added to its number. This PC's business details and logo are replaced by the main PC's (the backup keeps the old ones).`, 'Back up and join');
      if (yes) { await this.join(true); return; }
    } else this.ctx.notify.success(a.backup ? `Joined. This PC's own data was saved in ${a.backup}.` : 'Joined. The data from the other PC is being copied.');
    await this.refresh();
  }

  /**
   * Leaves the group after a confirmation.
   * @returns when done
   */
  private async leave(): Promise<void> {
    const starter = (await this.ctx.services.sync.status()).starter;
    if (!await Modal.confirm('Leave the sync group?', leaveText(starter), 'Leave')) return;
    await this.act(() => this.ctx.services.sync.leave(), 'This PC left the sync group.');
  }

  /**
   * Switches sync on or off. After a restore, switching on asks first: the restored data is then copied to the other PCs (#415).
   * @param box the "Sync is on" tick box, just changed
   * @param restored true when a restored backup switched sync off
   * @returns when done
   */
  private async toggle(box: HTMLInputElement, restored: boolean): Promise<void> {
    const on = box.checked;
    if (on && restored && !await Modal.confirm('Switch sync on again?', RESTORED, 'Switch sync on')) { box.checked = false; return; }
    await this.act(() => this.ctx.services.sync.setOn(on), on ? 'Sync is on.' : 'Sync is off.');
  }

  /**
   * Runs one action, says whether it worked, and redraws.
   * @param fn the action
   * @param ok what to say when it worked
   * @returns when done
   */
  private async act(fn: () => Promise<unknown>, ok: string): Promise<void> {
    try { await fn(); this.ctx.notify.success(ok); }
    catch (e) { this.ctx.notify.error(e instanceof UiError ? e.message : 'Could not change sync.'); }
    this.shown = '';
    await this.refresh();
  }
}
