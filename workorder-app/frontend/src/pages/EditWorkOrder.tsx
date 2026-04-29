import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { Header } from '../components/Header';
import { ServiceLevelEditor, type TierFormData } from '../components/ServiceLevelEditor';
import { StoreSelectorModal } from '../components/StoreSelectorModal';
import { PricingCalculator, type TierPricingData } from '../components/PricingCalculator';
import { getWorkOrder, updateWorkOrder } from '../services/api';
import type { Store } from '../types';

const steps = ['Project Details & Stores', 'Pricing & Rate', 'Review & Save'];

const CADENCE_PER_30D: Record<string, number> = {
  'Daily': 30, 'Weekly': 4, 'Bi-Weekly': 2, 'Monthly': 1,
  'Quarterly': 1, 'Annually': 1, 'Full Project Duration': 1,
};

function calcDriveTimeVisits(stores: Store[], cadence: string, totalVisits: number): number {
  const cadenceRate = CADENCE_PER_30D[cadence] || 1;
  if (cadenceRate <= 0 || totalVisits <= 0) return 0;
  const per30d = Math.min(cadenceRate, totalVisits);
  const periods = totalVisits / per30d;
  let total = 0;
  for (const s of stores) {
    const freq = s.store_frequency || 0;
    const excess = Math.max(0, per30d - freq);
    total += excess * periods;
  }
  return Math.ceil(total);
}

interface FormData {
  client_name: string;
  client_email: string;
  client_contact_name: string;
  project_name: string;
  project_type: string;
  project_description: string;
  project_start_date: string;
  project_end_date: string;
  rate_name: string;
  hourly_rate: string;
  drive_time_enabled: boolean;
  drive_time_rate: string;
  drive_time_scope: string;
  drive_time_waived: boolean;
  payment_terms: string;
  admin_fee_enabled: boolean;
  admin_fee_amount: string;
  mailing_fee_enabled: boolean;
  mailing_fee_amount: string;
}

export function EditWorkOrder() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<FormData | null>(null);
  const [tiers, setTiers] = useState<TierFormData[]>([]);
  const [selectedStores, setSelectedStores] = useState<Store[]>([]);
  // Index-based store tracking: tierStoreIds[i] = array of store IDs for tier i
  const [tierStoreIds, setTierStoreIds] = useState<string[][]>([]);
  const [activeTierIndex, setActiveTierIndex] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lowRateAcknowledged, setLowRateAcknowledged] = useState(false);
  const [woNumber, setWoNumber] = useState('');

  useEffect(() => {
    if (!id) return;
    getWorkOrder(parseInt(id))
      .then(wo => {
        setWoNumber(wo.work_order_number);
        setForm({
          client_name: wo.client_name,
          client_email: wo.client_email || '',
          client_contact_name: wo.client_contact_name || '',
          project_name: wo.project_name,
          project_type: wo.project_type,
          project_description: wo.project_description || '',
          project_start_date: wo.project_start_date || '',
          project_end_date: wo.project_end_date || '',
          rate_name: wo.rate_name || 'Standard Rate',
          hourly_rate: String(wo.hourly_rate),
          drive_time_enabled: wo.drive_time_enabled,
          drive_time_rate: wo.drive_time_rate ? String(wo.drive_time_rate) : '',
          drive_time_scope: wo.drive_time_scope || 'all',
          drive_time_waived: wo.drive_time_waived || false,
          payment_terms: String(wo.payment_terms || 30),
          admin_fee_enabled: wo.admin_fee_enabled || false,
          admin_fee_amount: wo.admin_fee_amount ? String(wo.admin_fee_amount) : '',
          mailing_fee_enabled: wo.mailing_fee_enabled || false,
          mailing_fee_amount: wo.mailing_fee_amount ? String(wo.mailing_fee_amount) : '',
        });

        // Build tiers from service_level_tiers or default
        const loadedTiers: TierFormData[] = (wo.service_level_tiers && wo.service_level_tiers.length > 0)
          ? wo.service_level_tiers.map(t => ({
              name: t.name,
              number_of_visits: String(t.number_of_visits),
              cadence: t.cadence || 'Weekly',
              project_time_minutes: String(t.project_time_minutes),
              start_date: t.start_date || '',
              end_date: t.end_date || '',
            }))
          : [{
              name: 'Standard',
              number_of_visits: String(wo.number_of_visits),
              cadence: 'Weekly',
              project_time_minutes: String(wo.project_time_minutes),
              start_date: '',
              end_date: '',
            }];
        setTiers(loadedTiers);

        // Build stores
        const stores: Store[] = wo.stores.map(s => ({
          store_id: s.store_id,
          store_name: s.store_name || '',
          store_number: s.store_number || '',
          address: s.address || '',
          city: s.city || '',
          state: s.state || '',
          zip: s.zip || '',
          region: s.region || '',
          district: s.district || '',
          store_priority: s.store_priority,
        }));
        setSelectedStores(stores);

        // Build tierStoreIds from tier names and store assignments
        const tierStoreIdsInit: string[][] = loadedTiers.map((tier, _i) => {
          if (wo.service_level_tiers && wo.service_level_tiers.length > 0) {
            return wo.stores
              .filter(s => s.service_level_tier_name === tier.name)
              .map(s => s.store_id);
          }
          // Single-tier fallback: all stores go to tier 0
          return wo.stores.map(s => s.store_id);
        });
        setTierStoreIds(tierStoreIdsInit);

        if (wo.hourly_rate < 46) setLowRateAcknowledged(true);
      })
      .catch(() => setError('Work order not found'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div>
        <Header title="Edit Work Order" />
        <div className="p-8 text-green-4/50">Loading...</div>
      </div>
    );
  }

  if (!form) {
    return (
      <div>
        <Header title="Edit Work Order" />
        <div className="p-8">
          <div className="bg-orange-1/30 border border-orange-2/50 rounded-xl p-5">
            <p className="text-orange-3">{error || 'Work order not found'}</p>
            <Link to="/" className="text-sm text-green-3 hover:text-green-2 mt-2 inline-block">Back to Dashboard</Link>
          </div>
        </div>
      </div>
    );
  }

  const set = (field: keyof FormData) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => f ? { ...f, [field]: e.target.value } : f);

  const hourlyRate = parseFloat(form.hourly_rate) || 0;
  const driveTimeRate = parseFloat(form.drive_time_rate) || 0;
  const isLowRate = hourlyRate > 0 && hourlyRate < 46;

  // Derived: store counts per tier and set of all assigned store IDs
  const storeCounts = tierStoreIds.map(ids => ids.length);
  const allAssignedIds = new Set(tierStoreIds.flat());

  // Handle tier changes (add/remove/rename)
  const handleTiersChange = (newTiers: TierFormData[]) => {
    setTierStoreIds(prev => {
      const updated = [...prev];
      if (newTiers.length > prev.length) {
        while (updated.length < newTiers.length) {
          updated.push([]);
        }
      } else if (newTiers.length < prev.length) {
        const removed = updated.slice(newTiers.length);
        const mergedIds = removed.flat();
        updated.length = newTiers.length;
        if (updated.length > 0 && mergedIds.length > 0) {
          updated[0] = [...updated[0], ...mergedIds];
        }
      }
      return updated;
    });
    if (activeTierIndex !== null && activeTierIndex >= newTiers.length) {
      setActiveTierIndex(null);
    }
    setTiers(newTiers);
  };

  const toggleTierStores = (index: number) => {
    setActiveTierIndex(prev => (prev === index ? null : index));
  };

  // Build the Store[] for a specific tier from IDs
  const getStoresForTier = (tierIndex: number): Store[] => {
    const ids = new Set(tierStoreIds[tierIndex] || []);
    return selectedStores.filter(s => ids.has(s.store_id));
  };

  // When stores change for a specific tier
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
        if (!existingIds.has(store.store_id)) {
          merged.push(store);
        }
      }
      return merged;
    });
  };

  // Exclude IDs for a given tier = all assigned IDs minus that tier's own IDs
  const getExcludeIds = (tierIndex: number): Set<string> => {
    const own = new Set(tierStoreIds[tierIndex] || []);
    const exclude = new Set<string>();
    for (const [i, ids] of tierStoreIds.entries()) {
      if (i !== tierIndex) {
        for (const id of ids) {
          if (!own.has(id)) exclude.add(id);
        }
      }
    }
    return exclude;
  };

  const tiersValid = tiers.every(t =>
    t.name.trim() && parseInt(t.project_time_minutes) > 0 && parseInt(t.number_of_visits) > 0
  );

  const totalStores = allAssignedIds.size;

  const tierPricingData: TierPricingData[] = tiers.map((t, i) => {
    const tierStores = getStoresForTier(i);
    const visits = parseInt(t.number_of_visits) || 0;
    return {
      name: t.name,
      projectTimeMinutes: parseInt(t.project_time_minutes) || 0,
      numberOfVisits: visits,
      storeCount: tierStores.length,
      driveTimeVisits: calcDriveTimeVisits(tierStores, t.cadence, visits),
    };
  });

  const zeroPriorityCount = selectedStores.filter(s => s.store_priority === 0).length;

  const canAdvance = () => {
    if (step === 0) {
      return form.client_name && form.project_name && form.project_type
        && tiersValid && totalStores > 0;
    }
    if (step === 1) {
      if (hourlyRate <= 0) return false;
      if (isLowRate && !lowRateAcknowledged) return false;
      if (form.drive_time_enabled && driveTimeRate <= 0) return false;
      if (form.admin_fee_enabled && (parseFloat(form.admin_fee_amount) || 0) <= 0) return false;
      if (form.mailing_fee_enabled && (parseFloat(form.mailing_fee_amount) || 0) <= 0) return false;
      return true;
    }
    return true;
  };

  const handleSubmit = async () => {
    if (!id) return;
    setSubmitting(true);
    setError(null);
    try {
      const serviceLevelTiers = tiers.map((t, i) => ({
        name: t.name,
        number_of_visits: parseInt(t.number_of_visits),
        cadence: t.cadence,
        project_time_minutes: parseInt(t.project_time_minutes),
        start_date: t.start_date || undefined,
        end_date: t.end_date || undefined,
        store_ids: tierStoreIds[i] || [],
      }));

      await updateWorkOrder(parseInt(id), {
        client_name: form.client_name,
        client_email: form.client_email || undefined,
        client_contact_name: form.client_contact_name || undefined,
        project_name: form.project_name,
        project_type: form.project_type,
        project_description: form.project_description || undefined,
        project_time_minutes: parseInt(tiers[0].project_time_minutes),
        number_of_visits: parseInt(tiers[0].number_of_visits),
        project_start_date: form.project_start_date || undefined,
        project_end_date: form.project_end_date || undefined,
        rate_name: form.rate_name,
        hourly_rate: hourlyRate,
        drive_time_enabled: form.drive_time_enabled,
        drive_time_rate: form.drive_time_enabled ? driveTimeRate : 0,
        drive_time_scope: form.drive_time_scope,
        drive_time_waived: form.drive_time_waived,
        payment_terms: parseInt(form.payment_terms) || 30,
        admin_fee_enabled: form.admin_fee_enabled,
        admin_fee_amount: form.admin_fee_enabled ? (parseFloat(form.admin_fee_amount) || 0) : 0,
        mailing_fee_enabled: form.mailing_fee_enabled,
        mailing_fee_amount: form.mailing_fee_enabled ? (parseFloat(form.mailing_fee_amount) || 0) : 0,
        stores: selectedStores,
        service_level_tiers: serviceLevelTiers,
      });
      navigate(`/work-orders/${id}`);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to update work order');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <Header title={`Edit ${woNumber}`} />

      {/* Store assignment modal */}
      {activeTierIndex !== null && (
        <StoreSelectorModal
          tierName={tiers[activeTierIndex]?.name || `Tier ${activeTierIndex + 1}`}
          selected={getStoresForTier(activeTierIndex)}
          onChange={(stores) => handleTierStoresChange(activeTierIndex, stores)}
          excludeStoreIds={undefined}
          onClose={() => toggleTierStores(activeTierIndex)}
        />
      )}
      <div className="p-8 max-w-4xl">
        <div className="flex items-center gap-4 mb-6">
          <Link to={`/work-orders/${id}`} className="text-sm text-green-3 hover:text-green-2">&larr; Back to Work Order</Link>
          <div className="bg-orange-1/30 border border-orange-2/50 rounded-lg px-3 py-1">
            <p className="text-xs text-orange-3">Editing will reset the approval process back to Draft</p>
          </div>
        </div>

        {/* Step indicator */}
        <div className="flex items-center mb-8 flex-wrap gap-y-2">
          {steps.map((label, i) => (
            <div key={label} className="flex items-center">
              <button
                type="button"
                onClick={() => i < step && setStep(i)}
                className={`flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium transition-colors ${
                  i === step
                    ? 'bg-green-2 text-white'
                    : i < step
                      ? 'bg-green-2/20 text-green-3 cursor-pointer hover:bg-green-2/30'
                      : 'bg-green-4/10 text-green-4/40'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white/30 flex items-center justify-center text-xs">
                  {i < step ? '\u2713' : i + 1}
                </span>
                {label}
              </button>
              {i < steps.length - 1 && (
                <div className={`w-8 h-0.5 mx-1 ${i < step ? 'bg-green-2' : 'bg-green-4/10'}`} />
              )}
            </div>
          ))}
        </div>

        {/* Step 0: Project Details + Service Levels + Store Selection */}
        {step === 0 && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl shadow-sm p-6 space-y-5">
              <h2 className="text-lg font-semibold">Project Details</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-green-4/70 mb-1">Client Name *</label>
                  <input type="text" value={form.client_name} onChange={set('client_name')}
                    className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-green-4/70 mb-1">Client Email</label>
                  <input type="email" value={form.client_email} onChange={set('client_email')}
                    className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-green-4/70 mb-1">Client Contact Name</label>
                  <input type="text" value={form.client_contact_name} onChange={set('client_contact_name')}
                    className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-green-4/70 mb-1">Project Name *</label>
                  <input type="text" value={form.project_name} onChange={set('project_name')}
                    className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Project Type *</label>
                <input type="text" value={form.project_type} onChange={set('project_type')}
                  placeholder="e.g. Merchandising Reset, New Item Cut-In, Seasonal Display"
                  className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
              </div>
              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Project Description</label>
                <textarea value={form.project_description} onChange={set('project_description')} rows={3}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-green-4/70 mb-1">Start Date</label>
                  <input type="date" value={form.project_start_date} onChange={set('project_start_date')}
                    className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-green-4/70 mb-1">End Date</label>
                  <input type="date" value={form.project_end_date} onChange={set('project_end_date')}
                    min={form.project_start_date || undefined}
                    className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
              </div>
            </div>

            {/* Service Levels with inline store selection */}
            <div className="bg-white rounded-xl shadow-sm p-6">
              <ServiceLevelEditor
                tiers={tiers}
                onChange={handleTiersChange}
                storeCounts={storeCounts}
                activeTierIndex={activeTierIndex}
                onToggleStores={toggleTierStores}
              />
              {totalStores > 0 && (
                <div className="mt-4 pt-3 border-t border-green-4/10">
                  <span className="text-sm text-green-4/60">
                    Total: <strong className="text-green-3">{totalStores} stores</strong> across {tiers.length} tier{tiers.length !== 1 ? 's' : ''}
                  </span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 1: Pricing & Rate */}
        {step === 1 && (
          <div className="bg-white rounded-xl shadow-sm p-6 space-y-6">
            <h2 className="text-lg font-semibold">Pricing & Rate</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Rate Name</label>
                <select value={form.rate_name} onChange={set('rate_name')}
                  className="w-full border border-green-4/20 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-green-2/50">
                  <option value="Standard Rate">Standard Rate</option>
                  <option value="Contracted Rate">Contracted Rate</option>
                  <option value="Custom Rate">Custom Rate</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Hourly Rate ($) *</label>
                <input type="number" min="0" step="0.01" value={form.hourly_rate}
                  onChange={e => {
                    setForm(f => f ? { ...f, hourly_rate: e.target.value } : f);
                    if (parseFloat(e.target.value) >= 46) setLowRateAcknowledged(false);
                  }}
                  className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50 ${
                    isLowRate ? 'border-orange-2 bg-orange-1/10' : 'border-green-4/20'
                  }`} />
                {isLowRate && (
                  <div className="mt-2 bg-orange-1/30 border border-orange-2/50 rounded-lg p-3">
                    <p className="text-sm text-orange-3 font-medium">Rate is below the standard $46.00/hr</p>
                    <label className="flex items-center gap-2 mt-2 cursor-pointer">
                      <input type="checkbox" checked={lowRateAcknowledged}
                        onChange={e => setLowRateAcknowledged(e.target.checked)}
                        className="rounded border-orange-2 text-orange-2 focus:ring-orange-2" />
                      <span className="text-sm text-orange-3">Yes, I confirm this lower rate</span>
                    </label>
                  </div>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-green-4/70 mb-1">Payment Terms</label>
                <div className="flex items-center gap-2">
                  <span className="text-sm text-green-4/60">Net</span>
                  <input type="number" min="0" step="1" value={form.payment_terms} onChange={set('payment_terms')}
                    className="w-20 border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                  <span className="text-sm text-green-4/60">days</span>
                </div>
              </div>
            </div>

            <div className="border border-green-4/10 rounded-lg p-4 space-y-4">
              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={form.drive_time_enabled}
                  onChange={e => setForm(f => f ? { ...f, drive_time_enabled: e.target.checked } : f)}
                  className="rounded border-green-4/30 text-green-2 focus:ring-green-2 w-4 h-4" />
                <div>
                  <span className="text-sm font-medium">Charge Drive Time</span>
                  <p className="text-xs text-green-4/50">Add a flat drive time charge per applicable store per visit</p>
                </div>
              </label>
              {form.drive_time_enabled && (
                <div className="pl-7 space-y-3">
                  <div>
                    <label className="block text-sm font-medium text-green-4/70 mb-1">Drive Time Rate ($ per excess visit) *</label>
                    <input type="number" min="0" step="0.01" value={form.drive_time_rate} onChange={set('drive_time_rate')}
                      placeholder="e.g. 25.00"
                      className="w-full max-w-xs border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                  </div>
                  <p className="text-xs text-green-4/50">
                    Drive time is charged for visits that exceed each store's natural frequency.
                    {tierPricingData.reduce((sum, t) => sum + t.driveTimeVisits, 0) > 0 && (
                      <> Currently <strong>{tierPricingData.reduce((sum, t) => sum + t.driveTimeVisits, 0)}</strong> excess visit(s) across all stores.</>
                    )}
                  </p>

                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" checked={form.drive_time_waived}
                      onChange={e => {
                        if (e.target.checked) {
                          if (window.confirm('Are you sure you want to waive drive time charges?')) {
                            setForm(f => f ? { ...f, drive_time_waived: true } : f);
                          }
                        } else {
                          setForm(f => f ? { ...f, drive_time_waived: false } : f);
                        }
                      }}
                      className="rounded border-orange-2 text-orange-2 focus:ring-orange-2 w-4 h-4" />
                    <div>
                      <span className="text-sm font-medium text-orange-3">Waive Drive Time</span>
                      {form.drive_time_waived && (
                        <p className="text-xs text-orange-3/70">Drive time charges will not be included in the total.</p>
                      )}
                    </div>
                  </label>
                </div>
              )}
            </div>

            {/* Optional fees */}
            <div className="border border-green-4/10 rounded-lg p-4 space-y-4">
              <h3 className="text-sm font-semibold text-green-4/70">Optional Fees</h3>

              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={form.admin_fee_enabled}
                  onChange={e => setForm(f => f ? { ...f, admin_fee_enabled: e.target.checked } : f)}
                  className="rounded border-green-4/30 text-green-2 focus:ring-green-2 w-4 h-4" />
                <div>
                  <span className="text-sm font-medium">Admin Fee</span>
                  <p className="text-xs text-green-4/50">Flat administrative fee added to the total</p>
                </div>
              </label>
              {form.admin_fee_enabled && (
                <div className="pl-7">
                  <label className="block text-sm font-medium text-green-4/70 mb-1">Admin Fee Amount ($) *</label>
                  <input type="number" min="0" step="0.01" value={form.admin_fee_amount} onChange={set('admin_fee_amount')}
                    placeholder="e.g. 500.00"
                    className="w-full max-w-xs border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
              )}

              <label className="flex items-center gap-3 cursor-pointer">
                <input type="checkbox" checked={form.mailing_fee_enabled}
                  onChange={e => setForm(f => f ? { ...f, mailing_fee_enabled: e.target.checked } : f)}
                  className="rounded border-green-4/30 text-green-2 focus:ring-green-2 w-4 h-4" />
                <div>
                  <span className="text-sm font-medium">Mailing Fee</span>
                  <p className="text-xs text-green-4/50">Flat mailing/shipping fee added to the total</p>
                </div>
              </label>
              {form.mailing_fee_enabled && (
                <div className="pl-7">
                  <label className="block text-sm font-medium text-green-4/70 mb-1">Mailing Fee Amount ($) *</label>
                  <input type="number" min="0" step="0.01" value={form.mailing_fee_amount} onChange={set('mailing_fee_amount')}
                    placeholder="e.g. 250.00"
                    className="w-full max-w-xs border border-green-4/20 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-2/50" />
                </div>
              )}
            </div>

            <PricingCalculator
              hourlyRate={hourlyRate}
              driveTimeEnabled={form.drive_time_enabled}
              driveTimeRate={driveTimeRate}
              driveTimeScope={form.drive_time_scope}
              driveTimeWaived={form.drive_time_waived}
              adminFeeEnabled={form.admin_fee_enabled}
              adminFeeAmount={parseFloat(form.admin_fee_amount) || 0}
              mailingFeeEnabled={form.mailing_fee_enabled}
              mailingFeeAmount={parseFloat(form.mailing_fee_amount) || 0}
              tiers={tierPricingData}
            />
          </div>
        )}

        {/* Step 2: Review & Save */}
        {step === 2 && (
          <div className="bg-white rounded-xl shadow-sm p-6 space-y-6">
            <h2 className="text-lg font-semibold">Review & Save</h2>

            <div className="border border-green-4/10 rounded-lg p-4 space-y-2">
              <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">Client</h3>
              <p className="text-sm"><strong>{form.client_name}</strong></p>
              {form.client_contact_name && <p className="text-sm text-green-4/60">{form.client_contact_name}</p>}
              {form.client_email && <p className="text-sm text-green-4/60">{form.client_email}</p>}
            </div>

            <div className="border border-green-4/10 rounded-lg p-4 space-y-2">
              <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">Project</h3>
              <p className="text-sm"><strong>{form.project_name}</strong> &mdash; {form.project_type}</p>
              {form.project_description && <p className="text-sm text-green-4/60">{form.project_description}</p>}
              <div className="flex gap-6 text-sm text-green-4/60">
                {form.project_start_date && <span>Start: {form.project_start_date}</span>}
                {form.project_end_date && <span>End: {form.project_end_date}</span>}
              </div>
            </div>

            <div className="border border-green-4/10 rounded-lg p-4 space-y-3">
              <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">
                Service Levels ({tiers.length} tier{tiers.length !== 1 ? 's' : ''})
              </h3>
              {tiers.map((t, i) => (
                <div key={i} className="flex items-center justify-between text-sm border border-green-4/5 rounded-lg p-2">
                  <span className="font-medium">{t.name}</span>
                  <span className="text-green-4/60">
                    {t.project_time_minutes} min
                    &middot; {t.number_of_visits} visit(s)
                    &middot; {(tierStoreIds[i] || []).length} stores
                    {(t.start_date || t.end_date) && (
                      <> &middot; {t.start_date || 'TBD'} — {t.end_date || 'TBD'}</>
                    )}
                  </span>
                </div>
              ))}
            </div>

            <div className="border border-green-4/10 rounded-lg p-4 space-y-2">
              <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider">
                Stores ({selectedStores.length})
              </h3>
              <div className="max-h-[200px] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-green-4/50 uppercase">
                      <th className="pr-4 py-1">Store #</th>
                      <th className="pr-4 py-1">Name</th>
                      <th className="pr-4 py-1">City, State</th>
                      <th className="pr-4 py-1">Region</th>
                      {tiers.length > 1 && <th className="pr-4 py-1">Tier</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-green-4/5">
                    {selectedStores.map(s => {
                      const tierName = tiers.find((_, i) => (tierStoreIds[i] || []).includes(s.store_id))?.name || '';
                      return (
                        <tr key={s.store_id}>
                          <td className="pr-4 py-1 font-medium">{s.store_number}</td>
                          <td className="pr-4 py-1">{s.store_name}</td>
                          <td className="pr-4 py-1">{s.city}, {s.state}</td>
                          <td className="pr-4 py-1">{s.region}</td>
                          {tiers.length > 1 && <td className="pr-4 py-1">{tierName}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <PricingCalculator
              hourlyRate={hourlyRate}
              driveTimeEnabled={form.drive_time_enabled}
              driveTimeRate={driveTimeRate}
              driveTimeScope={form.drive_time_scope}
              driveTimeWaived={form.drive_time_waived}
              adminFeeEnabled={form.admin_fee_enabled}
              adminFeeAmount={parseFloat(form.admin_fee_amount) || 0}
              mailingFeeEnabled={form.mailing_fee_enabled}
              mailingFeeAmount={parseFloat(form.mailing_fee_amount) || 0}
              tiers={tierPricingData}
            />

            {error && (
              <div className="bg-orange-1/30 border border-orange-2/50 rounded-lg p-3">
                <p className="text-sm text-orange-3">{error}</p>
              </div>
            )}
          </div>
        )}

        {/* Navigation buttons */}
        <div className="flex justify-between mt-6">
          <button
            type="button"
            onClick={() => step === 0 ? navigate(`/work-orders/${id}`) : setStep(s => s - 1)}
            className="px-5 py-2.5 text-sm font-medium text-green-4/70 hover:text-green-4 transition-colors"
          >
            {step === 0 ? 'Cancel' : 'Back'}
          </button>

          {step < steps.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep(s => s + 1)}
              disabled={!canAdvance()}
              className="bg-green-2 hover:bg-green-3 disabled:opacity-50 text-white px-5 py-2.5 rounded-lg text-sm font-medium transition-colors"
            >
              Continue
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="bg-green-3 hover:bg-green-4 disabled:opacity-50 text-white px-6 py-2.5 rounded-lg text-sm font-medium transition-colors"
            >
              {submitting ? 'Saving...' : 'Save Changes'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
