export interface TierPricingData {
  name: string;
  projectTimeMinutes: number;
  numberOfVisits: number;
  storeCount: number;
  driveTimeVisits: number;  // excess visits needing drive time (frequency-based)
}

interface PricingCalculatorProps {
  hourlyRate: number;
  driveTimeEnabled: boolean;
  driveTimeRate: number;
  driveTimeScope: string;
  driveTimeWaived?: boolean;
  adminFeeEnabled?: boolean;
  adminFeeAmount?: number;
  mailingFeeEnabled?: boolean;
  mailingFeeAmount?: number;
  // Tier-based inputs
  tiers?: TierPricingData[];
  // Legacy single-tier inputs (used if tiers is empty/undefined)
  projectTimeMinutes?: number;
  numberOfVisits?: number;
  storeCount?: number;
  driveTimeVisits?: number;
}

export function PricingCalculator({
  hourlyRate,
  driveTimeEnabled,
  driveTimeRate,
  driveTimeWaived,
  adminFeeEnabled,
  adminFeeAmount,
  mailingFeeEnabled,
  mailingFeeAmount,
  tiers,
  projectTimeMinutes,
  numberOfVisits,
  storeCount,
  driveTimeVisits,
}: PricingCalculatorProps) {
  // Build tier list from either explicit tiers or legacy props
  const tierList: TierPricingData[] = (tiers && tiers.length > 0)
    ? tiers
    : [{
        name: 'Standard',
        projectTimeMinutes: projectTimeMinutes || 0,
        numberOfVisits: numberOfVisits || 0,
        storeCount: storeCount || 0,
        driveTimeVisits: driveTimeVisits || 0,
      }];

  const anyMissing = tierList.some(t => !t.projectTimeMinutes || !t.numberOfVisits);
  const noStores = !tierList.some(t => t.storeCount > 0);
  if (!hourlyRate || anyMissing || noStores) {
    return (
      <div className="bg-white/50 border border-green-4/10 rounded-xl p-5">
        <p className="text-sm text-green-4/50">
          Fill in project details to see live pricing.
        </p>
      </div>
    );
  }

  let totalBase = 0;
  let totalDrive = 0;

  const tierBreakdowns = tierList.map(t => {
    const hours = t.projectTimeMinutes / 60;
    const tierBase = hourlyRate * hours * t.storeCount * t.numberOfVisits;
    const tierDriveRaw = driveTimeEnabled && driveTimeRate > 0 && t.driveTimeVisits > 0
      ? driveTimeRate * t.driveTimeVisits
      : 0;
    const tierDrive = driveTimeWaived ? 0 : tierDriveRaw;
    totalBase += tierBase;
    totalDrive += tierDrive;
    return { ...t, hours, tierBase, tierDrive, tierDriveRaw };
  });

  const effectiveAdmin = adminFeeEnabled && (adminFeeAmount || 0) > 0 ? (adminFeeAmount || 0) : 0;
  const effectiveMailing = mailingFeeEnabled && (mailingFeeAmount || 0) > 0 ? (mailingFeeAmount || 0) : 0;
  const totalCost = totalBase + totalDrive + effectiveAdmin + effectiveMailing;
  const multiTier = tierList.length > 1;
  const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div className="bg-white border border-green-4/10 rounded-xl p-5 shadow-sm">
      <h3 className="text-sm font-semibold text-green-4/70 uppercase tracking-wider mb-4">
        Pricing Breakdown
      </h3>

      <div className="space-y-3">
        <div className="flex justify-between text-sm">
          <span className="text-green-4/60">Hourly Rate</span>
          <span className="font-medium">${hourlyRate.toFixed(2)}/hr</span>
        </div>

        {/* Per-tier breakdown */}
        {tierBreakdowns.map((t, i) => (
          <div key={i} className={multiTier ? 'border border-green-4/10 rounded-lg p-3 space-y-2' : 'space-y-2'}>
            {multiTier && (
              <div className="text-xs font-semibold text-green-4/60 uppercase">{t.name}</div>
            )}
            <div className="flex justify-between text-sm">
              <span className="text-green-4/60">
                {t.hours.toFixed(2)} hrs &times; ${hourlyRate.toFixed(2)}/hr &times; {t.storeCount} stores &times; {t.numberOfVisits} visit(s)
              </span>
              <span className="font-medium">${fmt(t.tierBase)}</span>
            </div>
            {driveTimeEnabled && t.tierDriveRaw > 0 && (
              <div className="flex justify-between text-sm">
                <span className={`text-green-4/60 ${driveTimeWaived ? 'line-through' : ''}`}>
                  Drive Time: ${driveTimeRate.toFixed(2)} &times; {t.driveTimeVisits} excess visit(s)
                </span>
                <span className={`font-medium ${driveTimeWaived ? 'line-through text-green-4/40' : ''}`}>
                  {driveTimeWaived ? <><span className="no-underline text-orange-3 font-medium" style={{textDecoration:'none'}}>WAIVED</span></> : `$${fmt(t.tierDrive)}`}
                </span>
              </div>
            )}
            {multiTier && (
              <div className="flex justify-between text-sm font-medium border-t border-green-4/5 pt-1">
                <span className="text-green-4/60">{t.name} Subtotal</span>
                <span>${fmt(t.tierBase + t.tierDrive)}</span>
              </div>
            )}
          </div>
        ))}

        {/* Totals */}
        <div className="border-t-2 border-green-2 pt-3 mt-2 space-y-2">
          {multiTier && (
            <>
              <div className="flex justify-between text-sm">
                <span className="text-green-4/60">Base Labor Total</span>
                <span className="font-medium">${fmt(totalBase)}</span>
              </div>
              {driveTimeEnabled && totalDrive > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-green-4/60">Drive Time Total</span>
                  <span className="font-medium">${fmt(totalDrive)}</span>
                </div>
              )}
            </>
          )}
          {effectiveAdmin > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-green-4/60">Admin Fee</span>
              <span className="font-medium">${fmt(effectiveAdmin)}</span>
            </div>
          )}
          {effectiveMailing > 0 && (
            <div className="flex justify-between text-sm">
              <span className="text-green-4/60">Mailing Fee</span>
              <span className="font-medium">${fmt(effectiveMailing)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-bold">
            <span>Total Cost</span>
            <span className="text-green-3">${fmt(totalCost)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
