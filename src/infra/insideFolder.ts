import path from 'node:path';

/**
 * Whether a file lies inside a folder, judged from the path text alone: no file-system call is made, so a network path such as
 * \\server\share\logo.png is refused before Windows could reach out to that server (#320). ".." steps are resolved first; on Windows
 * letter case is ignored. A network share, a device path (\\?\, \\.\) or another drive is never inside a local folder.
 * @param file the path to check
 * @param folder the folder it must be in
 * @param p the path rules to use: the running system's by default (Windows rules in the installed app); tests pass `path.win32`
 * @returns true when the file is inside the folder or one of its sub-folders (the folder itself does not count)
 */
export function isInsideFolder(file: string, folder: string, p: typeof path.win32 = path): boolean {
  if (!file || !folder) return false;
  const rel = p.relative(p.resolve(folder), p.resolve(file));
  return rel !== '' && !p.isAbsolute(rel) && rel.split(p.sep)[0] !== '..';
}
