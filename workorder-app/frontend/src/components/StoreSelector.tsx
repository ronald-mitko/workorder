import { useEffect, useState, useMemo } from 'react';
import { getStores, getMasterChains, getChains, getStates } from '../services/api';
import type { Store } from '../types';

interface StoreSelectorProps {
  selected: Store[];
  onChange: (stores: Store[]) => void;
  excludeStoreIds?: Set<string>;
}

export function StoreSelector({
  selected,
  onChange,
  excludeStoreIds,
}: StoreSelectorProps) {
  const [allStores, setAllStores] = useState<Store[]>([]);
  const [masterChains, setMasterChains] = useState<string[]>([]);
  const [chains, setChains] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [masterChainFilter, setMasterChainFilter] = useState('');
  const [chainFilter, setChainFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  const [search, setSearch] = useState('');

  // Paste store IDs
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteResult, setPasteResult] = useState<{ matched: number; notFound: string[] } | null>(null);

  const selectedIds = useMemo(() => new Set(selected.map(s => s.store_id)), [selected]);

  useEffect(() => {
    Promise.all([getStores(), getMasterChains()])
      .then(([stores, mc]) => {
        setAllStores(stores);
        setMasterChains(mc);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    getChains(masterChainFilter || undefined).then(setChains);
    getStates(masterChainFilter || undefined, undefined).then(setStates);
    setChainFilter('');
    setStateFilter('');
  }, [masterChainFilter]);

  useEffect(() => {
    getStates(masterChainFilter || undefined, chainFilter || undefined).then(setStates);
    setStateFilter('');
  }, [chainFilter]);

  const filtered = useMemo(() => {
    let stores = allStores;
    // Exclude stores assigned to other tiers
    if (excludeStoreIds && excludeStoreIds.size > 0) {
      stores = stores.filter(s => !excludeStoreIds.has(s.store_id));
    }
    if (masterChainFilter) stores = stores.filter(s => (s.master_chain || '') === masterChainFilter);
    if (chainFilter) stores = stores.filter(s => (s.chain || '') === chainFilter);
    if (stateFilter) stores = stores.filter(s => s.state === stateFilter);
    if (search) {
      const q = search.toLowerCase();
      stores = stores.filter(
        s =>
          s.store_name.toLowerCase().includes(q) ||
          s.store_number.toLowerCase().includes(q) ||
          s.city.toLowerCase().includes(q),
      );
    }
    return stores;
  }, [allStores, excludeStoreIds, masterChainFilter, chainFilter, stateFilter, search]);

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
        if (!selectedIds.has(store.store_id)) {
          merged.push(store);
        }
      }
      onChange(merged);
    }
  };

  const handlePasteAdd = () => {
    const ids = pasteText
      .split(/[\n,\t]+/)
      .map(s => s.trim())
      .filter(Boolean);

    const matched: Store[] = [];
    const notFound: string[] = [];

    for (const id of ids) {
      const idLower = id.toLowerCase();
      const store = allStores.find(
        s => s.store_id.toLowerCase() === idLower || s.store_number.toLowerCase() === idLower
      );
      if (store && !selectedIds.has(store.store_id) && !excludeStoreIds?.has(store.store_id)) {
        matched.push(store);
      } else if (!store) {
        notFound.push(id);
      } else if (excludeStoreIds?.has(store.store_id)) {
        notFound.push(id + ' (assigned to another tier)');
      }
    }

    if (matched.length > 0) {
      onChange([...selected, ...matched]);
    }
    setPasteResult({ matched: matched.length, notFound });
    setPasteText('');
  };

  if (loading) {
    return <div className="text-green-4/50 p-4">Loading stores...</div>;
  }

  return (
    <div className="space-y-4">
      {/* Filters row */}
      <div className="flex flex-wrap gap-3">
        <select
          value={masterChainFilter}
          onChange={e => setMasterChainFilter(e.target.value)}
          className="border border-green-4/20 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-2/50"
        >
          <option value="">All Master Chains</option>
          {masterChains.map(mc => <option key={mc} value={mc}>{mc}</option>)}
        </select>

        <select
          value={chainFilter}
          onChange={e => setChainFilter(e.target.value)}
          className="border border-green-4/20 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-2/50"
        >
          <option value="">All Chains</option>
          {chains.map(c => <option key={c} value={c}>{c}</option>)}
        </select>

        <select
          value={stateFilter}
          onChange={e => setStateFilter(e.target.value)}
          className="border border-green-4/20 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-2/50"
        >
          <option value="">All States</option>
          {states.map(s => <option key={s} value={s}>{s}</option>)}
        </select>

        <input
          type="text"
          placeholder="Search store name, #, or city..."
          value={search}
          onChange={e => setSearch(e.target.value)}
          className="flex-1 min-w-[200px] border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50"
        />
      </div>

      {/* Paste Store IDs */}
      <div>
        <button
          type="button"
          onClick={() => { setShowPaste(!showPaste); setPasteResult(null); }}
          className="text-sm font-medium text-green-3 hover:text-green-2 flex items-center gap-1"
        >
          {showPaste ? '- Hide' : '+ Paste Store IDs'}
        </button>

        {showPaste && (
          <div className="mt-2 border border-green-4/15 rounded-lg p-4 bg-cream/30 space-y-3">
            <p className="text-xs text-green-4/60">
              Paste store IDs or store numbers below (one per line, or comma-separated). They will be matched against the store list.
            </p>
            <textarea
              value={pasteText}
              onChange={e => { setPasteText(e.target.value); setPasteResult(null); }}
              rows={4}
              placeholder={"1245\n5521\n0891\nor: 1245, 5521, 0891"}
              className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-green-2/50"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handlePasteAdd}
                disabled={!pasteText.trim()}
                className="bg-green-2 hover:bg-green-3 disabled:opacity-50 text-white px-4 py-1.5 rounded-lg text-sm font-medium transition-colors"
              >
                Add Stores
              </button>
              {pasteResult && (
                <span className="text-sm">
                  {pasteResult.matched > 0 && (
                    <span className="text-green-3 font-medium">{pasteResult.matched} store(s) added. </span>
                  )}
                  {pasteResult.notFound.length > 0 && (
                    <span className="text-orange-3">
                      {pasteResult.notFound.length} not found: {pasteResult.notFound.slice(0, 5).join(', ')}
                      {pasteResult.notFound.length > 5 && ` +${pasteResult.notFound.length - 5} more`}
                    </span>
                  )}
                  {pasteResult.matched === 0 && pasteResult.notFound.length === 0 && (
                    <span className="text-green-4/50">All pasted IDs are already selected.</span>
                  )}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Selection summary */}
      <div className="flex items-center justify-between">
        <span className="text-sm text-green-4/60">
          Showing {filtered.length} stores · <strong className="text-green-3">{selected.length} selected</strong>
        </span>
        <button
          type="button"
          onClick={toggleAll}
          className="text-sm font-medium text-green-3 hover:text-green-2"
        >
          {allFilteredSelected ? 'Deselect All Shown' : 'Select All Shown'}
        </button>
      </div>

      {/* Store table */}
      <div className="border border-green-4/10 rounded-xl overflow-hidden max-h-[400px] overflow-y-auto">
        <table className="w-full">
          <thead className="sticky top-0 bg-white">
            <tr className="text-left text-xs font-medium text-green-4/50 uppercase tracking-wider">
              <th className="px-4 py-2 w-10">
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleAll}
                  className="rounded accent-green-2"
                />
              </th>
              <th className="px-4 py-2">Store #</th>
              <th className="px-4 py-2">Name</th>
              <th className="px-4 py-2">Chain</th>
              <th className="px-4 py-2">City</th>
              <th className="px-4 py-2">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-green-4/5">
            {filtered.map(store => (
              <tr
                key={store.store_id}
                onClick={() => toggleStore(store)}
                className={`cursor-pointer transition-colors ${
                  selectedIds.has(store.store_id)
                    ? 'bg-green-1/30'
                    : 'hover:bg-cream/50'
                }`}
              >
                <td className="px-4 py-2">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(store.store_id)}
                    onChange={() => toggleStore(store)}
                    className="rounded accent-green-2"
                  />
                </td>
                <td className="px-4 py-2 text-sm font-medium">{store.store_number}</td>
                <td className="px-4 py-2 text-sm">{store.store_name}</td>
                <td className="px-4 py-2 text-sm">{store.chain || ''}</td>
                <td className="px-4 py-2 text-sm">{store.city}</td>
                <td className="px-4 py-2 text-sm">{store.state}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
