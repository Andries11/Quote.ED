/**
 * The words of the Leave dialog. On the PC where sync was started it also warns that no PC can join afterwards (#433), because only that PC hands out number letters (#416).
 * @param starter true on the PC where sync was started
 * @returns the dialog text
 */
export function leaveText(starter: boolean): string {
  const base = 'This PC stops syncing and forgets the code. Its data stays as it is, and its new quotes keep their own numbers.';
  return starter ? `${base} This is the PC where sync was started: after it leaves, no other PC can join this group. To add PCs again, start a new group on a PC that has the data, and let the other PCs leave and join the new group.` : base;
}
