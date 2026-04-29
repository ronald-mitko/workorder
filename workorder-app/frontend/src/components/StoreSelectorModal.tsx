import { useEffect, useState, useMemo, useCallback } from 'react';
import { getStores, getMasterChains, getChains, getStates } from '../services/api';
import type { Store } from '../types';

interface StoreSelectorModalProps {
  tierName: string;
  selected: Store[];
  onChange: (stores: Store[]) => void;
  excludeStoreIds?: Set<string>;
  onClose: () => void;
}

type Tab = 'paste' | 'search';

export function StoreSelectorModal({
  tierName,
  selected,
  onChange,
  excludeStoreIds,
  onClose,
}: StoreSelectorModalProps) {
  const [activeTab, setActiveTab] = useState<Tab>('paste');
  const [masterChains, setMasterChains] = useState<string[]>([]);
  const [chains, setChains] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [loadingDropdowns, setLoadingDropdowns] = useState(true);

  // Stores fetched from API (server-filtered, not all 114K)
  const [fetchedStores, setFetchedStores] = useState<Store[]>([]);
  const [loadingStores, setLoadingStores] = useState(false);

  // Paste tab: need all stores for validation — lazy-loaded only when paste is used
  const [allStoresForPaste, setAllStoresForPaste] = useState<Store[] | null>(null);
  const [loadingPaste, setLoadingPaste] = useState(false);

  // Paste tab state
  const [pasteText, setPasteText] = useState('');
  const [pasteResult, setPasteResult] = useState<{ matched: number; notFound: string[] } | null>(null);

  // Filter & Search tab state
  const [masterChainFilter, setMasterChainFilter] = useState('');
  const [chainFilter, setChainFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [search, setSearch] = useState('');

  const selectedIds = useMemo(() => new Set(selected.map(s => s.store_id)), [selected]);

  // Load dropdown options on mount (lightweight - just string arrays)
  useEffect(() => {
    getMasterChains()
      .then(setMasterChains)
      .finally(() => setLoadingDropdowns(false));
  }, []);

  // Cascade: master chain → chains + states
  useEffect(() => {
    getChains(masterChainFilter || undefined).then(setChains);
    getStates(masterChainFilter || undefined, undefined).then(setStates);
    setChainFilter('');
    setStateFilter('');
  }, [masterChainFilter]);

  // Cascade: chain → states
  useEffect(() => {
    getStates(masterChainFilter || undefined, chainFilter || undefined).then(setStates);
    setStateFilter('');
  }, [chainFilter]);

  // Fetch stores from API when filters change (only if at least one filter is set)
  const hasFilter = masterChainFilter || chainFilter || stateFilter || search;

  const fetchFilteredStores = useCallback(() => {
    if (!hasFilter) {
      setFetchedStores([]);
      return;
    }
    setLoadingStores(true);
    getStores({
      master_chain: masterChainFilter || undefined,
      chain: chainFilter || undefined,
      state: stateFilter || undefined,
      search: search || undefined,
    })
      .then(setFetchedStores)
      .finally(() => setLoadingStores(false));
  }, [masterChainFilter, chainFilter, stateFilter, search, hasFilter]);

  // Auto-fetch when dropdown filters change
  useEffect(() => {
    // Only auto-fetch for dropdown changes, not search (search triggers on its own)
    if (masterChainFilter || chainFilter || stateFilter) {
      fetchFilteredStores();
    } else if (!search) {
      setFetchedStores([]);
    }
  }, [masterChainFilter, chainFilter, stateFilter]);

  // Debounced search
  useEffect(() => {
    if (!search && !masterChainFilter && !chainFilter && !stateFilter) {
      setFetchedStores([]);
      return;
    }
    const timer = setTimeout(fetchFilteredStores, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Apply excludeStoreIds client-side (lightweight filter on already-filtered results)
  const filtered = useMemo(() => {
    if (excludeStoreIds && excludeStoreIds.size > 0) {
      return fetchedStores.filter(s => !excludeStoreIds.has(s.store_id));
    }
    return fetchedStores;
  }, [fetchedStores, excludeStoreIds]);

  const allFilteredSelected = filtered.length > 0 && filtered.every(s => selectedIds.has(s.store_id));

  const toggleStore = (store: Store) => {
    if (selectedIds.has(store.store_id)) {
      onChange(selected.filter(s => s.store_id !== store.store_id));
    } else {
      onChange([...selected, store]);
    }
  };

  const toggleAll = () => {
    if (allFilteredSelected) {
      const filteredIds = new Set(filtered.map(s => s.store_id));
      onChange(selected.filter(s => !filteredIds.has(s.store_id)));
    } else {
      const merged = [...selected];
      for (const store of filtered) {
        if (!selectedIds.has(store.store_id)) merged.push(store);
      }
      onChange(merged);
    }
  };

  // Lazy-load all stores only when user clicks Validate on paste tab
  const handleValidatePaste = async () => {
    let stores = allStoresForPaste;
    if (!stores) {
      setLoadingPaste(true);
      try {
        stores = await getStores();
        setAllStoresForPaste(stores);
      } finally {
        setLoadingPaste(false);
      }
    }

    const ids = pasteText
      .split(/[\n,\t]+/)
      .map(s => s.trim())
      .filter(Boolean);

    const matched: Store[] = [];
    const notFound: string[] = [];

    for (const id of ids) {
      const idLower = id.toLowerCase();
      const store = stores.find(
        s => s.store_id.toLowerCase() === idLower || s.store_number.toLowerCase() === idLower,
      );
      if (store && !selectedIds.has(store.store_id) && !excludeStoreIds?.has(store.store_id)) {
        matched.push(store);
      } else if (!store) {
        notFound.push(id);
      } else if (excludeStoreIds?.has(store.store_id)) {
        notFound.push(`${id} (assigned to another tier)`);
      }
    }

    if (matched.length > 0) onChange([...selected, ...matched]);
    setPasteResult({ matched: matched.length, notFound });
    setPasteText('');
  };

  const handleBackdrop = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
      onClick={handleBackdrop}
    >
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl mx-4 flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-green-4/10">
          <h2 className="text-lg font-semibold text-green-4">
            Assign Stores — <span className="text-green-2">{tierName}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-green-4/40 hover:text-green-4 text-xl leading-none"
          >
            ×
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 px-6 pt-4">
          {(['paste', 'search'] as Tab[]).map(tab => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                activeTab === tab
                  ? 'bg-green-1 text-green-3 border border-green-4/20'
                  : 'text-green-4/50 hover:text-green-4/70'
              }`}
            >
              {tab === 'paste' ? 'Paste Store IDs' : 'Filter & Search'}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="px-6 py-4 overflow-y-auto flex-1">
          {activeTab === 'paste' ? (
            <div className="space-y-4">
              <p className="text-sm text-green-4/60">
                Paste Store IDs below (one per line, comma-separated, or tab-separated).
                They will be validated against the master store list.
              </p>
              <textarea
                value={pasteText}
                onChange={e => { setPasteText(e.target.value); setPasteResult(null); }}
                rows={5}
                placeholder="Paste store IDs here..."
                className="w-full border border-green-4/20 rounded-xl px-4 py-3 text-sm font-mono bg-cream/30 focus:outline-none focus:ring-2 focus:ring-green-2/50 resize-none"
              />
              <button
                type="button"
                onClick={handleValidatePaste}
                disabled={!pasteText.trim() || loadingPaste}
                className="bg-green-2 hover:bg-green-3 disabled:opacity-50 text-white px-5 py-2 rounded-lg text-sm font-semibold transition-colors"
              >
                {loadingPaste ? 'Loading stores...' : 'Validate Store IDs'}
              </button>
              {pasteResult && (
                <div className="text-sm space-y-1">
                  {pasteResult.matched > 0 && (
                    <p className="text-green-3 font-medium">{pasteResult.matched} store(s) added.</p>
                  )}
                  {pasteResult.notFound.length > 0 && (
                    <p className="text-orange-3">
                      Not found: {pasteResult.notFound.slice(0, 5).join(', ')}
                      {pasteResult.notFound.length > 5 && ` +${pasteResult.notFound.length - 5} more`}
                    </p>
                  )}
                  {pasteResult.matched === 0 && pasteResult.notFound.length === 0 && (
                    <p className="text-green-4/50">All pasted IDs are already selected.</p>
                  )}
                </div>
              )}

              {/* Selected stores preview */}
              {selected.length > 0 && (
                <div className="border border-dashed border-green-4/20 rounded-xl p-4 bg-cream/20">
                  <p className="text-sm font-medium text-green-4/60 mb-2">
                    {selected.length} store{selected.length !== 1 ? 's' : ''} assigned
                  </p>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {selected.map(s => (
                      <span
                        key={s.store_id}
                        className="inline-flex items-center gap-1 bg-green-1 text-green-3 text-xs px-2 py-0.5 rounded-full border border-green-4/15"
                      >
                        {s.store_number}
                        <button
                          type="button"
                          onClick={() => onChange(selected.filter(x => x.store_id !== s.store_id))}
                          className="hover:text-orange-3 leading-none"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {selected.length === 0 && !pasteResult && (
                <div className="border border-dashed border-green-4/15 rounded-xl p-6 text-center text-sm text-green-4/40">
                  No stores selected. Use the tabs above to add stores.
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Filters */}
              <div className="flex flex-wrap gap-2">
                <select
                  value={masterChainFilter}
                  onChange={e => setMasterChainFilter(e.target.value)}
                  disabled={loadingDropdowns}
                  className="border border-green-4/20 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-2/50"
                >
                  <option value="">All Master Chains</option>
                  {masterChains.map(mc => <option key={mc} value={mc}>{mc}</option>)}
                </select>
                <select
                  value={chainFilter}
                  onChange={e => setChainFilter(e.target.value)}
                  className="border border-green-4/20 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-2/50"
                >
                  <option value="">All Chains</option>
                  {chains.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <select
                  value={stateFilter}
                  onChange={e => setStateFilter(e.target.value)}
                  className="border border-green-4/20 rounded-lg px-3 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-2/50"
                >
                  <option value="">All States</option>
                  {states.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
                <input
                  type="text"
                  placeholder="Search store name, #, or city..."
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="flex-1 min-w-[180px] border border-green-4/20 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50"
                />
              </div>

              {/* Summary row */}
              <div className="flex items-center justify-between text-sm">
                <span className="text-green-4/60">
                  {!hasFilter
                    ? 'Use filters above to find stores'
                    : loadingStores
                      ? 'Loading...'
                      : <>Showing {filtered.length} stores · <strong className="text-green-3">{selected.length} selected</strong></>
                  }
                </span>
                {hasFilter && filtered.length > 0 && (
                  <button
                    type="button"
                    onClick={toggleAll}
                    className="font-medium text-green-3 hover:text-green-2"
                  >
                    {allFilteredSelected ? 'Deselect All Shown' : 'Select All Shown'}
                  </button>
                )}
              </div>

              {/* Store table */}
              {hasFilter && !loadingStores && (
                <div className="border border-green-4/10 rounded-xl overflow-hidden max-h-[320px] overflow-y-auto">
                  <table className="w-full">
                    <thead className="sticky top-0 bg-white">
                      <tr className="text-left text-xs font-medium text-green-4/50 uppercase tracking-wider">
                        <th className="px-3 py-2 w-10">
                          <input type="checkbox" checked={allFilteredSelected} onChange={toggleAll} className="rounded accent-green-2" />
                        </th>
                        <th className="px-3 py-2">Store #</th>
                        <th className="px-3 py-2">Name</th>
                        <th className="px-3 py-2">Chain</th>
                        <th className="px-3 py-2">City</th>
                        <th className="px-3 py-2">State</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-green-4/5">
                      {filtered.map(store => (
                        <tr
                          key={store.store_id}
                          onClick={() => toggleStore(store)}
                          className={`cursor-pointer transition-colors ${
                            selectedIds.has(store.store_id) ? 'bg-green-1/30' : 'hover:bg-cream/50'
                          }`}
                        >
                          <td className="px-3 py-1.5">
                            <input type="checkbox" checked={selectedIds.has(store.store_id)} onChange={() => toggleStore(store)} className="rounded accent-green-2" />
                          </td>
                          <td className="px-3 py-1.5 text-sm font-medium">{store.store_number}</td>
                          <td className="px-3 py-1.5 text-sm">{store.store_name}</td>
                          <td className="px-3 py-1.5 text-sm">{store.chain || ''}</td>
                          <td className="px-3 py-1.5 text-sm">{store.city}</td>
                          <td className="px-3 py-1.5 text-sm">{store.state}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {loadingStores && (
                <div className="text-green-4/50 py-8 text-center">Loading stores...</div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-green-4/10">
          <span className="text-sm text-green-4/60">
            <strong className="text-green-3">{selected.length}</strong> store{selected.length !== 1 ? 's' : ''} assigned
          </span>
          <button
            type="button"
            onClick={onClose}
            className="bg-green-2 hover:bg-green-3 text-white px-6 py-2 rounded-lg text-sm font-semibold transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
