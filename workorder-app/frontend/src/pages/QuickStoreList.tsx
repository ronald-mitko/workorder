import { useEffect, useState, useMemo } from 'react';
import { Header } from '../components/Header';
import { StoreSelector } from '../components/StoreSelector';
import { getRefClients, getRefPeriods, getStores, type RefClient, type RefPeriod } from '../services/api';
import type { Store } from '../types';
import axios from 'axios';

export function QuickStoreList() {
  const [clients, setClients] = useState<RefClient[]>([]);
  const [periods, setPeriods] = useState<RefPeriod[]>([]);
  const [allStores, setAllStores] = useState<Store[]>([]);
  const [selectedStores, setSelectedStores] = useState<Store[]>([]);

  // Form fields
  const [clientName, setClientName] = useState('');
  const [masterClientId, setMasterClientId] = useState('');
  const [team, setTeam] = useState('Syndicated Grocery');
  const [revenueType, setRevenueType] = useState('Billable');
  const [coverageType, setCoverageType] = useState('Continuity');
  const [cadence, setCadence] = useState('Weekly');
  const [numberOfVisits, setNumberOfVisits] = useState(1);
  const [timeMinutes, setTimeMinutes] = useState(30);
  const [costPerCall, setCostPerCall] = useState(0);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedPeriod, setSelectedPeriod] = useState('');
  const [comment, setComment] = useState('');

  // Paste store IDs
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteResult, setPasteResult] = useState<{ matched: number; notFound: string[] } | null>(null);

  // UI state
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showStoreSelector, setShowStoreSelector] = useState(false);
  const [storesLoading, setStoresLoading] = useState(true);

  useEffect(() => {
    getRefClients().then(setClients).catch(() => {});
    getRefPeriods().then(setPeriods).catch(() => {});
    getStores().then(s => { setAllStores(s); setStoresLoading(false); }).catch(() => setStoresLoading(false));
  }, []);

  // When period changes, auto-fill dates
  useEffect(() => {
    if (!selectedPeriod || periods.length === 0) return;
    const p = periods.find(p => String(p.Period) === selectedPeriod);
    if (p) {
      // Dates come as "YYYY-MM-DD" strings or date objects
      const start = typeof p.StartOfCycle === 'string' ? p.StartOfCycle.slice(0, 10) : p.StartOfCycle;
      const end = typeof p.EndOfCycle === 'string' ? p.EndOfCycle.slice(0, 10) : p.EndOfCycle;
      setStartDate(String(start));
      setEndDate(String(end));
    }
  }, [selectedPeriod, periods]);

  // When cadence is "1x per Cycle", auto-fill dates from period and set visits to 1
  useEffect(() => {
    if (cadence === '1x per Cycle' && selectedPeriod) {
      setNumberOfVisits(1);
      const p = periods.find(p => String(p.Period) === selectedPeriod);
      if (p) {
        const start = typeof p.StartOfCycle === 'string' ? p.StartOfCycle.slice(0, 10) : p.StartOfCycle;
        const end = typeof p.EndOfCycle === 'string' ? p.EndOfCycle.slice(0, 10) : p.EndOfCycle;
        setStartDate(String(start));
        setEndDate(String(end));
      }
    }
  }, [cadence, selectedPeriod, periods]);

  // Derive hourly rate from cost per call and time
  const hourlyRate = timeMinutes > 0 ? (costPerCall / (timeMinutes / 60)) : 0;

  const handlePasteStores = () => {
    const ids = pasteText
      .split(/[\n,\t]+/)
      .map(s => s.trim().replace(/^'/, ''))
      .filter(Boolean);

    const matched: Store[] = [];
    const notFound: string[] = [];
    const existingIds = new Set(selectedStores.map(s => s.store_id));

    for (const id of ids) {
      const store = allStores.find(s => s.store_id === id || s.store_number === id);
      if (store && !existingIds.has(store.store_id)) {
        matched.push(store);
        existingIds.add(store.store_id);
      } else if (!store) {
        notFound.push(id);
      }
    }

    setSelectedStores(prev => [...prev, ...matched]);
    setPasteResult({ matched: matched.length, notFound });
  };

  // Period dropdown options — current or future periods only
  const periodOptions = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return periods
      .filter(p => {
        const start = typeof p.StartOfCycle === 'string' ? p.StartOfCycle.slice(0, 10) : String(p.StartOfCycle);
        const end = typeof p.EndOfCycle === 'string' ? p.EndOfCycle.slice(0, 10) : String(p.EndOfCycle);
        // Include if the cycle hasn't ended yet (current) or starts in the future
        return end >= today;
      })
      .map(p => {
        const start = typeof p.StartOfCycle === 'string' ? p.StartOfCycle.slice(0, 10) : String(p.StartOfCycle);
        const end = typeof p.EndOfCycle === 'string' ? p.EndOfCycle.slice(0, 10) : String(p.EndOfCycle);
        const label = `${p.Period} (${start} to ${end})`;
        return { value: String(p.Period), label };
      });
  }, [periods]);

  // When client name changes via dropdown, auto-populate master client ID
  const handleClientChange = (clientId: string) => {
    const client = clients.find(c => c.ClientID === clientId);
    if (client) {
      setClientName(client.ClientName);
      setMasterClientId(client.ClientID);
    } else {
      setClientName('');
      setMasterClientId('');
    }
  };

  const canPublish = clientName && startDate && endDate && selectedStores.length > 0 && numberOfVisits > 0;

  const handlePublish = async () => {
    setPublishing(true);
    setError(null);
    setResult(null);
    try {
      const resp = await axios.post('/api/store-list/publish', {
        client_name: clientName,
        master_client_id: masterClientId,
        team,
        revenue_type: revenueType,
        coverage_type: coverageType,
        cadence: cadence === '1x per Cycle' ? 'Monthly' : cadence,
        number_of_visits: numberOfVisits,
        time_minutes: timeMinutes,
        hourly_rate: hourlyRate,
        start_date: startDate,
        end_date: endDate,
        comment,
        stores: selectedStores.map(s => ({
          store_id: s.store_id,
          chain_id: s.chain_id || '',
          store_frequency: s.store_frequency || 0,
        })),
      });
      setResult(resp.data.message);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Publish failed');
    } finally {
      setPublishing(false);
    }
  };

  const inputClass = "w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50";

  return (
    <div className="space-y-6">
      <Header
        title="Quick Store List"
        subtitle="Publish a store list directly to the warehouse without creating a work order"
      />

      {/* Client & Classification */}
      <div className="bg-white rounded-xl border border-green-4/10 p-6 space-y-4">
        <h2 className="text-lg font-semibold text-green-4">Client & Classification</h2>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Client Name *</label>
            <select value={masterClientId} onChange={e => handleClientChange(e.target.value)} className={inputClass}>
              <option value="">— Select Client —</option>
              {clients.map(c => (
                <option key={c.ClientID} value={c.ClientID}>{c.ClientName}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Master Client ID</label>
            <input type="text" value={masterClientId} readOnly
              className={`${inputClass} bg-green-4/5 text-green-4/60`} />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Team *</label>
            <select value={team} onChange={e => setTeam(e.target.value)} className={inputClass}>
              <option value="Syndicated Grocery">Syndicated Grocery</option>
              <option value="Ethnic Sales">Ethnic Sales</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Revenue Type *</label>
            <select value={revenueType} onChange={e => setRevenueType(e.target.value)} className={inputClass}>
              <option value="Billable">Billable</option>
              <option value="Commission">Commission</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Coverage Type *</label>
            <select value={coverageType} onChange={e => setCoverageType(e.target.value)} className={inputClass}>
              <option value="Continuity">Continuity</option>
              <option value="Project">Project</option>
            </select>
          </div>
        </div>
      </div>

      {/* Schedule & Rates */}
      <div className="bg-white rounded-xl border border-green-4/10 p-6 space-y-4">
        <h2 className="text-lg font-semibold text-green-4">Schedule & Rates</h2>

        <div className="grid grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Cadence</label>
            <select value={cadence} onChange={e => setCadence(e.target.value)} className={inputClass}>
              <option>Weekly</option>
              <option>Bi-Weekly</option>
              <option>1x per Cycle</option>
              <option>Full Project Duration</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Total Visits *</label>
            <input type="number" min={1} value={numberOfVisits}
              onChange={e => setNumberOfVisits(parseInt(e.target.value) || 1)}
              disabled={cadence === '1x per Cycle'}
              className={inputClass} />
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Min / Call</label>
            <input type="number" min={1} value={timeMinutes}
              onChange={e => setTimeMinutes(parseInt(e.target.value) || 30)}
              className={inputClass} />
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Cost / Call ($)</label>
            <input type="number" min={0} step={0.01} value={costPerCall}
              onChange={e => setCostPerCall(parseFloat(e.target.value) || 0)}
              className={inputClass} />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Period</label>
            <select value={selectedPeriod} onChange={e => setSelectedPeriod(e.target.value)} className={inputClass}>
              <option value="">— Select Period —</option>
              {periodOptions.map(p => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">Start Date *</label>
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
              className={inputClass} />
          </div>
          <div>
            <label className="block text-sm font-medium text-green-4/70 mb-1">End Date *</label>
            <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
              className={inputClass} />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-green-4/70 mb-1">Comment / Notes</label>
          <input type="text" value={comment} onChange={e => setComment(e.target.value)}
            placeholder="Optional notes" className={inputClass} />
        </div>
      </div>

      {/* Stores */}
      <div className="bg-white rounded-xl border border-green-4/10 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-green-4">
            Stores <span className="text-sm font-normal text-green-4/50">({selectedStores.length} selected)</span>
          </h2>
          <div className="flex gap-2">
            <button onClick={() => { setShowPaste(!showPaste); setShowStoreSelector(false); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                showPaste ? 'bg-green-2 text-white' : 'bg-green-4/5 text-green-3 hover:bg-green-4/10'
              }`}>
              Paste Store IDs
            </button>
            <button onClick={() => { setShowStoreSelector(!showStoreSelector); setShowPaste(false); }}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                showStoreSelector ? 'bg-green-2 text-white' : 'bg-green-4/5 text-green-3 hover:bg-green-4/10'
              }`}>
              Filter & Search
            </button>
          </div>
        </div>

        {/* Paste Store IDs */}
        {showPaste && (
          <div className="border border-green-4/10 rounded-lg p-4 space-y-3">
            <p className="text-sm text-green-4/70">
              Paste Store IDs below (one per line, comma-separated, or tab-separated).
              {storesLoading && <span className="text-orange-3 ml-2">Loading store list...</span>}
            </p>
            <textarea value={pasteText} onChange={e => { setPasteText(e.target.value); setPasteResult(null); }}
              rows={5} placeholder="Paste store IDs here..."
              className={inputClass} />
            <button onClick={handlePasteStores} disabled={!pasteText.trim() || storesLoading}
              className="bg-green-2 hover:bg-green-3 disabled:opacity-50 text-white px-4 py-2 rounded-lg text-sm font-medium">
              Validate Store IDs
            </button>
            {pasteResult && (
              <div className="bg-green-1/20 border border-green-4/10 rounded-lg p-3 text-sm">
                <p className="text-green-3 font-medium">{pasteResult.matched} stores matched</p>
                {pasteResult.notFound.length > 0 && (
                  <p className="text-orange-3 mt-1">
                    Not found: {pasteResult.notFound.slice(0, 20).join(', ')}
                    {pasteResult.notFound.length > 20 && ` ... and ${pasteResult.notFound.length - 20} more`}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Filter & Search */}
        {showStoreSelector && (
          <StoreSelector selected={selectedStores} onChange={setSelectedStores} />
        )}

        {/* Selected stores table */}
        {selectedStores.length > 0 && !showStoreSelector && !showPaste && (
          <div className="max-h-60 overflow-y-auto border border-green-4/10 rounded-lg">
            <table className="w-full text-sm">
              <thead className="bg-green-1/30 sticky top-0">
                <tr>
                  <th className="text-left px-3 py-2 text-green-4/70 font-medium">Store #</th>
                  <th className="text-left px-3 py-2 text-green-4/70 font-medium">Name</th>
                  <th className="text-left px-3 py-2 text-green-4/70 font-medium">City, State</th>
                  <th className="text-left px-3 py-2 text-green-4/70 font-medium">Frequency</th>
                  <th className="px-3 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-green-4/5">
                {selectedStores.slice(0, 100).map(s => (
                  <tr key={s.store_id} className="hover:bg-green-1/10">
                    <td className="px-3 py-1.5">{s.store_number}</td>
                    <td className="px-3 py-1.5">{s.store_name}</td>
                    <td className="px-3 py-1.5">{s.city}, {s.state}</td>
                    <td className="px-3 py-1.5">{s.store_frequency || 0}</td>
                    <td className="px-3 py-1.5">
                      <button onClick={() => setSelectedStores(prev => prev.filter(x => x.store_id !== s.store_id))}
                        className="text-orange-3 hover:text-orange-4 text-xs">Remove</button>
                    </td>
                  </tr>
                ))}
                {selectedStores.length > 100 && (
                  <tr><td colSpan={5} className="px-3 py-2 text-center text-green-4/50 text-xs">
                    ... and {selectedStores.length - 100} more
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {selectedStores.length > 0 && (
          <button onClick={() => setSelectedStores([])}
            className="text-orange-3 hover:text-orange-4 text-xs font-medium">
            Clear all stores
          </button>
        )}
      </div>

      {/* Result / Error */}
      {result && (
        <div className="bg-green-1/30 border border-green-2/50 rounded-lg p-4">
          <p className="text-sm text-green-3 font-medium">{result}</p>
        </div>
      )}
      {error && (
        <div className="bg-orange-1/30 border border-orange-2/50 rounded-lg p-4">
          <p className="text-sm text-orange-3">{error}</p>
        </div>
      )}

      {/* Publish */}
      <div className="flex justify-end gap-3">
        <button onClick={handlePublish} disabled={!canPublish || publishing}
          className="bg-purple-3 hover:bg-purple-4 disabled:opacity-50 text-white px-6 py-3 rounded-lg font-medium transition-colors">
          {publishing ? 'Publishing...' : `Publish ${selectedStores.length} Stores to Warehouse`}
        </button>
      </div>
    </div>
  );
}
