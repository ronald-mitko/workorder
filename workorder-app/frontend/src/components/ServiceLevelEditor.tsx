export interface TierFormData {
  name: string;
  number_of_visits: string;
  cadence: string;
  project_time_minutes: string;
  start_date: string;
  end_date: string;
}

const CADENCE_OPTIONS = ['Daily', 'Weekly', 'Bi-Weekly', 'Monthly', 'Quarterly', 'Annually', 'Full Project Duration'];

interface ServiceLevelEditorProps {
  tiers: TierFormData[];
  onChange: (tiers: TierFormData[]) => void;
  storeCounts?: number[];
  activeTierIndex?: number | null;
  onToggleStores?: (index: number) => void;
  costPerCall?: number[];
  onCostPerCallChange?: (index: number, value: number) => void;
}

export function ServiceLevelEditor({
  tiers,
  onChange,
  storeCounts,
  activeTierIndex,
  onToggleStores,
  costPerCall,
  onCostPerCallChange,
}: ServiceLevelEditorProps) {
  const showCost = !!costPerCall && !!onCostPerCallChange;
  const updateTier = (index: number, field: keyof TierFormData, value: string) => {
    const updated = tiers.map((t, i) => (i === index ? { ...t, [field]: value } : t));
    onChange(updated);
  };

  const addTier = () => {
    onChange([...tiers, { name: `Tier ${tiers.length + 1}`, number_of_visits: '1', cadence: 'Weekly', project_time_minutes: '', start_date: '', end_date: '' }]);
  };

  const removeTier = (index: number) => {
    if (tiers.length <= 1) return;
    onChange(tiers.filter((_, i) => i !== index));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">
          Service Levels
        </h3>
        <button
          type="button"
          onClick={addTier}
          className="text-sm font-medium text-green-3 hover:text-green-2"
        >
          + Add Service Level
        </button>
      </div>

      <div className="border border-green-4/15 rounded-xl bg-white overflow-hidden">
        {/* Table header */}
        <div className={`grid ${showCost ? 'grid-cols-[1fr_120px_140px_110px_110px_120px]' : 'grid-cols-[1fr_120px_140px_110px_120px]'} gap-0 border-b border-green-4/10 px-4 py-2 bg-green-1/30`}>
          <div className="text-xs font-semibold text-green-4/60">Level Name</div>
          <div className="text-xs font-semibold text-green-4/60">Total Frequency</div>
          <div className="text-xs font-semibold text-green-4/60">Cadence</div>
          <div className="text-xs font-semibold text-green-4/60">Min / Call</div>
          {showCost && <div className="text-xs font-semibold text-green-4/60">Cost / Call</div>}
          <div className="text-xs font-semibold text-green-4/60">Stores</div>
        </div>

        {/* Rows */}
        {tiers.map((tier, i) => (
          <div key={i}>
            <div className={`grid ${showCost ? 'grid-cols-[1fr_120px_140px_110px_110px_120px]' : 'grid-cols-[1fr_120px_140px_110px_120px]'} gap-0 items-center px-4 py-2 ${i < tiers.length - 1 ? 'border-b border-green-4/10' : ''}`}>
              {/* Level Name */}
              <div className="pr-3 flex items-center gap-2">
                <input
                  type="text"
                  value={tier.name}
                  onChange={e => updateTier(i, 'name', e.target.value)}
                  placeholder="e.g. Standard"
                  className="w-full border border-green-4/20 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50"
                />
                {tiers.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeTier(i)}
                    className="text-xs text-orange-3 hover:text-orange-2 shrink-0"
                    title="Remove"
                  >
                    ×
                  </button>
                )}
              </div>

              {/* Total Frequency */}
              <div className="pr-3">
                <input
                  type="number"
                  min="1"
                  value={tier.number_of_visits}
                  onChange={e => updateTier(i, 'number_of_visits', e.target.value)}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50"
                />
              </div>

              {/* Cadence */}
              <div className="pr-3">
                <select
                  value={tier.cadence}
                  onChange={e => updateTier(i, 'cadence', e.target.value)}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50 bg-white"
                >
                  {CADENCE_OPTIONS.map(opt => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
              </div>

              {/* Min / Call */}
              <div className="pr-3">
                <input
                  type="number"
                  min="1"
                  value={tier.project_time_minutes}
                  onChange={e => updateTier(i, 'project_time_minutes', e.target.value)}
                  placeholder="e.g. 30"
                  className="w-full border border-green-4/20 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50"
                />
              </div>

              {/* Cost / Call (optional) */}
              {showCost && (
                <div className="pr-3">
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-green-4/40 text-sm">$</span>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={costPerCall[i] || 0}
                      onChange={e => onCostPerCallChange!(i, parseFloat(e.target.value) || 0)}
                      className="w-full border border-green-4/20 rounded-lg pl-6 pr-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50"
                    />
                  </div>
                </div>
              )}

              {/* Stores / Assign */}
              <div>
                {onToggleStores ? (
                  <button
                    type="button"
                    onClick={() => onToggleStores(i)}
                    className={`text-xs font-medium px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap ${
                      activeTierIndex === i
                        ? 'bg-green-2 text-white'
                        : 'bg-green-4/5 text-green-3 hover:bg-green-4/10 border border-green-4/20'
                    }`}
                  >
                    Assign ({storeCounts?.[i] ?? 0})
                  </button>
                ) : (
                  <span className="text-sm text-green-4/50">{storeCounts?.[i] ?? 0}</span>
                )}
              </div>
            </div>

            {/* Tier dates row */}
            <div className="flex gap-3 px-4 pb-2">
              <div className="flex items-center gap-2">
                <label className="text-xs text-green-4/50 whitespace-nowrap">Start</label>
                <input
                  type="date"
                  value={tier.start_date}
                  onChange={e => updateTier(i, 'start_date', e.target.value)}
                  className="border border-green-4/15 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-green-2/50"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-green-4/50 whitespace-nowrap">End</label>
                <input
                  type="date"
                  value={tier.end_date}
                  onChange={e => updateTier(i, 'end_date', e.target.value)}
                  min={tier.start_date || undefined}
                  className="border border-green-4/15 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-green-2/50"
                />
              </div>
              {tier.start_date && tier.end_date && tier.end_date < tier.start_date && (
                <span className="text-xs text-orange-3 self-center">End must be after start</span>
              )}
            </div>

          </div>
        ))}
      </div>
    </div>
  );
}
