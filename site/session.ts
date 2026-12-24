/** The structure lands once in a session. After that it just stands there. */
const KEY = 'opened';

export function isFirstVisit(): boolean {
  try {
    const isFirst = sessionStorage.getItem(KEY) === null;
    sessionStorage.setItem(KEY, 'yes');
    return isFirst;
  } catch {
    return false;
  }
}
