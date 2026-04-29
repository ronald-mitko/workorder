import { useEffect, useState, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Header } from '../components/Header';
import { ServiceLevelEditor, type TierFormData } from '../components/ServiceLevelEditor';
import { StoreSelectorModal } from '../components/StoreSelectorModal';
import { getRefClients, getRefPeriods, getStores, type RefClient, type RefPeriod } from '../services/api';
import type { Store } from '../types';
import axios from 'axios';

const defaultTier: TierFormData = { name: 'Standard', number_of_visits: '1', cadence: 'Weekly', project_time_minutes: '30', start_date: '', end_date: '' };

export function MCCForm() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = !!id;

  const [clients, setClients] = useState<RefClient[]>([]);
  const [periods, setPeriods] = useState<RefPeriod[]>([]);
  const [allStores, setAllStores] = useState<Store[]>([]);

  // Form fields
  const [clientName, setClientName] = useState('');
  const [masterClientId, setMasterClientId] = useState('');
  const [team, setTeam] = useState('Syndicated Grocery');
  const [revenueType, setRevenueType] = useState('Billable');
  const [coverageType, setCoverageType] = useState('Continuity');
  const [comment, setComment] = useState('');

  // Tiers
  const [tiers, setTiers] = useState<TierFormData[]>([{ ...defaultTier }]);
  const [tierCostPerCall, setTierCostPerCall] = useState<number[]>([0]);

  // Per-tier store selection
  const [tierStoreIds, setTierStoreIds] = useState<string[][]>([[]]);
  const [selectedStores, setSelectedStores] = useState<Store[]>([]);
  const [activeTierIndex, setActiveTierIndex] = useState<number | null>(null);

  // Period (for quick date fill)
  const [selectedPeriod, setSelectedPeriod] = useState('');

  // UI state
  const [publishing, setPublishing] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [formLoading, setFormLoading] = useState(isEdit);
  const [storesLoaded, setStoresLoaded] = useState(false);

  useEffect(() => {
    Promise.all([getRefClients(), getRefPeriods(), getStores()])
      .then(([c, p, s]) => {
        setClients(c);
        setPeriods(p);
        setAllStores(s);
        setStoresLoaded(true);

        if (isEdit) {
          axios.get(`/api/mcc/${id}`).then(r => {
            const sub = r.data;
            setClientName(sub.client_name);
            setMasterClientId(sub.master_client_id || '');
            setTeam(sub.team);
            setRevenueType(sub.revenue_type);
            setCoverageType(sub.coverage_type);
            setComment(sub.comment || '');

            // Restore tiers
            const loadedTiers: TierFormData[] = sub.tiers.map((t: any) => ({
              name: t.name,
              number_of_visits: String(t.number_of_visits),
              cadence: t.cadence,
              project_time_minutes: String(t.time_minutes),
              start_date: t.start_date,
              end_date: t.end_date,
            }));
            setTiers(loadedTiers.length > 0 ? loadedTiers : [{ ...defaultTier }]);
            setTierCostPerCall(sub.tiers.map((t: any) => t.cost_per_call || 0));

            // Restore per-tier store IDs
            const loadedTierStoreIds = sub.tiers.map((t: any) => t.store_ids || []);
            setTierStoreIds(loadedTierStoreIds);

            // Resolve store objects
            const allIds = new Set(loadedTierStoreIds.flat());
            setSelectedStores(s.filter(store => allIds.has(store.store_id)));
          }).finally(() => setFormLoading(false));
        }
      });
  }, []);

  // Period → fill dates for all tiers
  useEffect(() => {
    if (!selectedPeriod || periods.length === 0) return;
    const p = periods.find(p => String(p.Period) === selectedPeriod);
    if (p) {
      const start = typeof p.StartOfCycle === 'string' ? p.StartOfCycle.slice(0, 10) : String(p.StartOfCycle);
      const end = typeof p.EndOfCycle === 'string' ? p.EndOfCycle.slice(0, 10) : String(p.EndOfCycle);
      setTiers(prev => prev.map(t => ({ ...t, start_date: start, end_date: end })));
    }
  }, [selectedPeriod, periods]);

  // Period options — current or future
  const periodOptions = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return periods
      .filter(p => {
        const end = typeof p.EndOfCycle === 'string' ? p.EndOfCycle.slice(0, 10) : String(p.EndOfCycle);
        return end >= today;
      })
      .map(p => {
        const start = typeof p.StartOfCycle === 'string' ? p.StartOfCycle.slice(0, 10) : String(p.StartOfCycle);
        const end = typeof p.EndOfCycle === 'string' ? p.EndOfCycle.slice(0, 10) : String(p.EndOfCycle);
        return { value: String(p.Period), label: `${p.Period} (${start} to ${end})` };
      });
  }, [periods]);

  const handleClientChange = (clientId: string) => {
    const client = clients.find(c => c.ClientID === clientId);
    if (client) { setClientName(client.ClientName); setMasterClientId(client.ClientID); }
    else { setClientName(''); setMasterClientId(''); }
  };

  // Tier management
  const handleTiersChange = (newTiers: TierFormData[]) => {
    setTierStoreIds(prev => {
      const updated = [...prev];
      if (newTiers.length > prev.length) {
        while (updated.length < newTiers.length) updated.push([]);
      } else if (newTiers.length < prev.length) {
        const removed = updated.slice(newTiers.length).flat();
        updated.length = newTiers.length;
        if (updated.length > 0 && removed.length > 0) {
          updated[0] = [...updated[0], ...removed];
        }
      }
      return updated;
    });
    // Keep cost per call array in sync
    setTierCostPerCall(prev => {
      const updated = [...prev];
      while (updated.length < newTiers.length) updated.push(0);
      updated.length = newTiers.length;
      return updated;
    });
    if (activeTierIndex !== null && activeTierIndex >= newTiers.length) {
      setActiveTierIndex(null);
    }
    setTiers(newTiers);
  };

  const toggleTierStores = (index: number) => {
    setActiveTierIndex(prev => prev === index ? null : index);
  };

  const getStoresForTier = (tierIndex: number): Store[] => {
    const ids = new Set(tierStoreIds[tierIndex] || []);
    return selectedStores.filter(s => ids.has(s.store_id));
  };

  const handleTierStoresChange = (tierIndex: number, stores: Store[]) => {
    const newIds = stores.map(s => s.store_id);
    setTierStoreIds(prev => {
      const updated = [...prev];
      updated[tierIndex] = newIds;
      return updated;
    });
    setSelectedStores(prev => {
      const otherStores = prev.filter(s => !(tierStoreIds[tierIndex] || []).includes(s.store_id));
      const existingIds = new Set(otherStores.map(s => s.store_id));
      const merged = [...otherStores];
      for (const store of stores) {
        if (!existingIds.has(store.store_id)) merged.push(store);
      }
      return merged;
    });
  };

  const storeCounts = tierStoreIds.map(ids => ids.length);
  const totalStores = new Set(tierStoreIds.flat()).size;

  const canPublish = clientName && totalStores > 0 && tiers.every(t =>
    t.start_date && t.end_date && parseInt(t.number_of_visits) > 0 && parseInt(t.project_time_minutes) > 0
  );

  const handlePublish = async () => {
    setPublishing(true);
    setError(null);
    setResult(null);

    const payload = {
      client_name: clientName,
      master_client_id: masterClientId,
      team,
      revenue_type: revenueType,
      coverage_type: coverageType,
      comment,
      tiers: tiers.map((t, i) => ({
        name: t.name,
        cadence: t.cadence,
        number_of_visits: parseInt(t.number_of_visits) || 1,
        time_minutes: parseInt(t.project_time_minutes) || 30,
        cost_per_call: tierCostPerCall[i] || 0,
        start_date: t.start_date,
        end_date: t.end_date,
        store_ids: tierStoreIds[i] || [],
      })),
      stores: selectedStores.map(s => ({
        store_id: s.store_id,
        chain_id: s.chain_id || '',
        store_frequency: s.store_frequency || 0,
      })),
    };

    try {
      const url = isEdit ? `/api/mcc/${id}/publish` : '/api/mcc/publish';
      const method = isEdit ? axios.put : axios.post;
      const resp = await method(url, payload);
      setResult(resp.data.message);
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Publish failed');
    } finally {
      setPublishing(false);
    }
  };

  const inputClass = "w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50";

  if (formLoading) {
    return <div className="text-center py-12 text-green-4/50">Loading submission...</div>;
  }

  return (
    <div className="space-y-6">
      <Header
        title={isEdit ? 'Edit MCC Store List' : 'New MCC Store List'}
        subtitle="Publish a client store list to the warehouse"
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
            <input type="text" value={masterClientId} readOnly className={`${inputClass} bg-green-4/5 text-green-4/60`} />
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
        <div>
          <label className="block text-sm font-medium text-green-4/70 mb-1">Comment / Notes</label>
          <input type="text" value={comment} onChange={e => setComment(e.target.value)} placeholder="Optional notes" className={inputClass} />
        </div>
      </div>

      {/* Quick Period Fill */}
      <div className="bg-white rounded-xl border border-green-4/10 p-6 space-y-4">
        <h2 className="text-lg font-semibold text-green-4">Period</h2>
        <p className="text-sm text-green-4/50">Select a period to auto-fill start/end dates on all tiers, or set dates per tier below.</p>
        <div className="max-w-xs">
          <select value={selectedPeriod} onChange={e => setSelectedPeriod(e.target.value)} className={inputClass}>
            <option value="">— Select Period —</option>
            {periodOptions.map(p => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Service Levels */}
      <div className="bg-white rounded-xl border border-green-4/10 p-6 space-y-4">
        <h2 className="text-lg font-semibold text-green-4">Service Levels</h2>
        <ServiceLevelEditor
          tiers={tiers}
          onChange={handleTiersChange}
          storeCounts={storeCounts}
          activeTierIndex={activeTierIndex}
          onToggleStores={toggleTierStores}
          costPerCall={tierCostPerCall}
          onCostPerCallChange={(i, val) => setTierCostPerCall(prev => {
            const updated = [...prev];
            updated[i] = val;
            return updated;
          })}
        />
      </div>

      {/* Store Selector Modal */}
      {activeTierIndex !== null && storesLoaded && (
        <StoreSelectorModal
          tierName={tiers[activeTierIndex]?.name || `Tier ${activeTierIndex + 1}`}
          selected={getStoresForTier(activeTierIndex)}
          onChange={(stores) => handleTierStoresChange(activeTierIndex, stores)}
          onClose={() => setActiveTierIndex(null)}
        />
      )}

      {/* Summary */}
      <div className="bg-white rounded-xl border border-green-4/10 p-6">
        <h2 className="text-lg font-semibold text-green-4 mb-3">Summary</h2>
        {totalStores > 0 ? (
          <div className="space-y-1 text-sm text-green-4/70">
            <p><strong>{totalStores}</strong> unique stores across <strong>{tiers.length}</strong> tier(s)</p>
            {tiers.map((t, i) => (
              <p key={i} className="ml-4">
                {t.name}: {storeCounts[i]} stores, {t.number_of_visits} visit(s), {t.cadence}
                {tierCostPerCall[i] > 0 && ` — $${tierCostPerCall[i].toFixed(2)}/call`}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-sm text-green-4/50">Assign stores to tiers to see the summary.</p>
        )}
      </div>

      {/* Result / Error */}
      {result && (
        <div className="bg-green-1/30 border border-green-2/50 rounded-lg p-4 flex items-center justify-between">
          <p className="text-sm text-green-3 font-medium">{result}</p>
          <button onClick={() => navigate('/mcc')} className="text-green-2 hover:text-green-3 text-sm font-medium">
            Back to MCC Dashboard
          </button>
        </div>
      )}
      {error && (
        <div className="bg-orange-1/30 border border-orange-2/50 rounded-lg p-4">
          <p className="text-sm text-orange-3">{error}</p>
        </div>
      )}

      {/* Actions */}
      <div className="flex justify-between">
        <button onClick={() => navigate('/mcc')} className="text-green-4/50 hover:text-green-4 text-sm font-medium">
          Cancel
        </button>
        <button onClick={handlePublish} disabled={!canPublish || publishing}
          className="bg-purple-3 hover:bg-purple-4 disabled:opacity-50 text-white px-6 py-3 rounded-lg font-medium transition-colors">
          {publishing ? 'Publishing...' : isEdit
            ? `Update & Publish ${totalStores} Stores`
            : `Publish ${totalStores} Stores to Warehouse`}
        </button>
      </div>
    </div>
  );
}
