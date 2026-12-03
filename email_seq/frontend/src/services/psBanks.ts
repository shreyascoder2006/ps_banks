/**
 * ps_banks integration.
 *
 * The ps_banks console ("Run campaign") creates an Import List here through the
 * API, then sends the browser to /ps-banks/handoff with the list id. We remember
 * that audience for the duration of the tab (sessionStorage) so it can be offered
 * again on later steps of the campaign wizard - the user doesn't have to hunt for it.
 */

export interface PendingAudience {
  listId: string;
  name: string;
  count: number;
}

const KEY = 'ps_banks_pending_audience';

export const PS_BANKS_URL: string = import.meta.env.VITE_PS_BANKS_URL || 'http://localhost:5173';

export function savePendingAudience(audience: PendingAudience): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(audience));
  } catch {
    /* storage unavailable (private mode etc.) - the audience is still in Import Lists */
  }
}

export function loadPendingAudience(): PendingAudience | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingAudience>;
    if (typeof parsed.listId === 'string' && typeof parsed.name === 'string') {
      return { listId: parsed.listId, name: parsed.name, count: Number(parsed.count) || 0 };
    }
  } catch {
    /* fall through */
  }
  return null;
}

export function clearPendingAudience(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
