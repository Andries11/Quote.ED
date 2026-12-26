// Ticket #433 (owner decision: the small fix). After #416 only the PC where sync was started hands out number letters, so once it leaves
// no PC can join. Requirements:
//   W1  Sync status says whether this PC started the group (true on the starting PC, false on a PC that joined and on a PC in no group)
//   W2  the Leave dialog on the starting PC warns that after it leaves no other PC can join, and names the way out (start a new group)
//   W3  the Leave dialog on any other PC keeps its old wording and carries no such warning
import { describe, expect, it } from 'vitest';
import { Database } from '../src/infra/Database';
import { AppContainer } from '../src/main/AppContainer';
import { SyncSettings } from '../src/main/SyncSettings';
import { leaveText } from '../src/ui/js/core/leaveText';
import { FixedClock, fakePlatform } from './helpers';

/** @param group null for no group, otherwise whether this PC started it @returns the sync status of such a PC */
function statusOf(group: { starter: boolean } | null) {
  const db = new Database(':memory:'); db.open();
  const platform = fakePlatform();
  if (group) new SyncSettings(platform.sync!.file).save({ code: 'K7QM-3XRD-9PWA', pcId: '0123456789abcdef', on: false, letter: group.starter ? '' : 'B', starter: group.starter });
  return new AppContainer(db, undefined, new FixedClock(), platform).syncService!.status();
}

describe('Leave warns on the PC where sync was started (#433)', () => {
  it('W1 the status says whether this PC started the group', () => {
    expect(statusOf({ starter: true }).starter).toBe(true);
    expect(statusOf({ starter: false }).starter).toBe(false);
    expect(statusOf(null).starter).toBe(false);
  });
  it('W2 the starting PC is warned that no other PC can join afterwards, and told the way out', () => {
    const t = leaveText(true);
    expect(t).toMatch(/no other PC can join/);
    expect(t).toMatch(/start a new group/);
  });
  it('W3 any other PC gets the plain wording without the warning', () => {
    const t = leaveText(false);
    expect(t).toMatch(/stops syncing and forgets the code/);
    expect(t).not.toMatch(/can join/);
  });
});
