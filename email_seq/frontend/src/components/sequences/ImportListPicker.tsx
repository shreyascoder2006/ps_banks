import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ListChecks, Loader2, RefreshCw, Search, UserPlus } from 'lucide-react';
import { importService } from '../../services/import.service';
import type { ImportList } from '../../types';

interface Props {
  /** Name of the sequence the contacts will be enrolled into. */
  sequenceName: string;
  /** Import list created by ps_banks "Run campaign", if the user came from there. */
  psBanksListId?: string | null;
  /** Enroll the chosen list. The picker shows a busy state until this settles. */
  onEnroll: (list: ImportList) => Promise<void>;
}

const formatWhen = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

const isPsBanks = (list: ImportList, psBanksListId?: string | null) =>
  list._id === psBanksListId || list.name.startsWith('ps_banks ·');

/**
 * Lets the user pick which saved email list (Import List) to send this campaign to,
 * instead of having to upload a CSV again. A list created by ps_banks "Run campaign"
 * is pre-selected and marked, but any other saved list can be chosen.
 */
export const ImportListPicker: React.FC<Props> = ({ sequenceName, psBanksListId, onEnroll }) => {
  const [lists, setLists] = useState<ImportList[] | null>(null);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const all = await importService.list();
      const usable = all.filter((l) => l.valid_count > 0);
      setLists(usable);
      // keep a choice the user already made; otherwise start from the ps_banks audience
      setSelectedId((current) => {
        if (current && usable.some((l) => l._id === current)) return current;
        return usable.find((l) => l._id === psBanksListId)?._id ?? null;
      });
    } catch {
      setError(true);
      setLists([]);
    }
  }, [psBanksListId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (lists ?? []).filter((l) => !needle || l.name.toLowerCase().includes(needle));
  }, [lists, query]);

  const selected = lists?.find((l) => l._id === selectedId) ?? null;

  const enroll = async () => {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await onEnroll(selected);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <ListChecks className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-gray-900">Choose an email list</h2>
            <p className="text-sm text-gray-500">
              Pick a saved list to enroll into <strong>{sequenceName}</strong>, or upload a new CSV below.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { setLists(null); void load(); }}
          className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-800"
          aria-label="Refresh lists"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {lists === null && (
        <div className="space-y-2" aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-gray-100" />)}
        </div>
      )}

      {lists !== null && error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          Couldn’t load your saved lists. Check that the Email Sequencing API is running, then press Refresh.
        </p>
      )}

      {lists !== null && !error && lists.length === 0 && (
        <p className="rounded-xl bg-gray-50 px-4 py-3 text-sm text-gray-600">
          No saved lists yet. Upload a CSV below, or send a group from the ps_banks console with “Run campaign”.
        </p>
      )}

      {lists !== null && lists.length > 0 && (
        <>
          {lists.length > 4 && (
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search lists"
                className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}

          <div role="radiogroup" aria-label="Email lists" className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {visible.map((list) => {
              const active = list._id === selectedId;
              const fromPsBanks = isPsBanks(list, psBanksListId);
              return (
                <button
                  key={list._id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-import-list={list._id}
                  onClick={() => setSelectedId(list._id)}
                  className={`flex w-full items-center gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                    active ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      active ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-gray-300'
                    }`}
                    aria-hidden="true"
                  >
                    {active && <Check className="h-3 w-3" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-gray-900">{list.name}</span>
                      {fromPsBanks && (
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">ps_banks</span>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-gray-500">
                      {list.valid_count.toLocaleString()} valid contacts
                      {list.duplicate_count > 0 && ` · ${list.duplicate_count.toLocaleString()} duplicates skipped`}
                      {list.error_count > 0 && ` · ${list.error_count.toLocaleString()} invalid`}
                      {list.created_at && ` · ${formatWhen(list.created_at)}`}
                    </span>
                  </span>
                </button>
              );
            })}
            {visible.length === 0 && <p className="px-1 py-3 text-sm text-gray-500">No lists match “{query}”.</p>}
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => void enroll()}
              disabled={!selected || busy}
              className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-6 py-3 text-[15px] font-bold text-white shadow-sm transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <UserPlus className="h-5 w-5" />}
              {busy
                ? 'Enrolling…'
                : selected
                  ? `Enroll ${selected.valid_count.toLocaleString()} contacts`
                  : 'Select a list to enroll'}
            </button>
          </div>
        </>
      )}
    </div>
  );
};
