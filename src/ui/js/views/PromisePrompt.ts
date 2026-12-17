import { h } from '../core/dom.js';
import { Modal } from '../core/Modal.js';
import { promiseList } from './PromiseList.js';
import type { AppContext } from '../core/View.js';

/** Shown once when the app opens: lists the jobs nearing or past the date promised to the customer (ticket #248). Nothing is shown when no job needs a warning. */
export class PromisePrompt {
  /**
   * @param ctx the application services, notifier and router
   */
  constructor(private readonly ctx: AppContext) {}

  /** Looks for jobs that need a warning and, if there are any, shows them in a window. Clicking a job closes the window, so the job is not hidden behind it (#343). */
  async show(): Promise<void> {
    const list = await promiseList(this.ctx);
    if (!list) return;
    const dialog = Modal.open('Jobs nearing the promised date', h('div', {}, h('p', {}, 'These jobs are close to, or past, the completion date promised to the customer:'), list), [{ label: 'Got it', primary: true, onClick: () => undefined }], true);
    list.addEventListener('click', e => { if ((e.target as HTMLElement).closest('a')) dialog.close(); });
  }
}
