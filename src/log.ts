// Everything sent to the brick is logged, kept in this browser between visits, and Save log turns it into a file.

export let storage: Record<string, string> = {}; // stands in if the browser may not save anything: all of it then lasts until the tab closes
export let lasting = false;
try { storage = localStorage; lasting = true; } catch {}
const log = (storage.sbrickLog ?? '').split('\n').filter(Boolean);
let stored = log.length; // how many of these lines are in the browser's storage by now

export function record(text: string) {
  const now = new Date();
  log.push(`${now.toLocaleString('sv')}.${String(now.getMilliseconds()).padStart(3, '0')}  ${text}`); // sv: 2026-12-25 22:51:03
}

const last = new Map<string, string>();
export function note(what: string, text: string) { // for what is read again and again: only a change is worth a line
  if (last.get(what) === text) return;
  last.set(what, text);
  record(`${what}: ${text}`);
}

// shortcut: keeps the last 20,000 lines between visits, raise it if a long drive ever gets cut off
export function keepLog() { // adds to what is stored, because another tab may have stored lines of its own
  const lines = [...(storage.sbrickLog ?? '').split('\n'), ...log.slice(stored)];
  stored = log.length;
  for (let most = 20000; most > 1; most /= 2) { // the browser may not have room for that many
    try { return void (storage.sbrickLog = lines.slice(-most).join('\n')); } catch {}
  }
}

export function saveFile(name: string, text: string, type = 'text/plain') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href); // or every press would keep another copy of it in memory
}

export const saveLog = () => saveFile(`sbrick-log-${new Date().toLocaleString('sv').replace(' ', '-').replaceAll(':', '')}.txt`, log.join('\n'));

addEventListener('error', event => record(`page error: ${event.message}`));
addEventListener('unhandledrejection', event => record(`page error: ${event.reason}`));
