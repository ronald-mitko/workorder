from decimal import Decimal


def calculate_pricing(
    project_time_minutes: int,
    number_of_visits: int,
    store_count: int,
    hourly_rate: Decimal,
    drive_time_enabled: bool = False,
    drive_time_rate: Decimal = Decimal(0),
    drive_time_store_count: int = 0,
) -> dict:
    """
    Core pricing calculation. Pure function — no DB access.

    - base_labor_cost = hourly_rate * hours * store_count * visits
    - drive_time_charges = drive_time_rate * applicable_stores * visits  (if enabled)
    - total = base + drive_time
    """
    project_time_hours = Decimal(project_time_minutes) / Decimal(60)

    base_labor_cost = hourly_rate * project_time_hours * store_count * number_of_visits

    drive_time_charges = Decimal(0)
    if drive_time_enabled and drive_time_rate > 0 and drive_time_store_count > 0:
        drive_time_charges = drive_time_rate * drive_time_store_count * number_of_visits

    total_cost = base_labor_cost + drive_time_charges

    return {
        "hourly_rate": float(hourly_rate),
        "project_time_hours": float(round(project_time_hours, 2)),
        "base_labor_cost": float(round(base_labor_cost, 2)),
        "drive_time_enabled": drive_time_enabled,
        "drive_time_rate": float(drive_time_rate),
        "drive_time_store_count": drive_time_store_count,
        "drive_time_charges": float(round(drive_time_charges, 2)),
        "store_count": store_count,
        "total_cost": float(round(total_cost, 2)),
    }


def calculate_tiered_pricing(
    tiers: list[dict],
    hourly_rate: Decimal,
    drive_time_enabled: bool = False,
    drive_time_rate: Decimal = Decimal(0),
    admin_fee_enabled: bool = False,
    admin_fee: Decimal = Decimal(0),
    mailing_fee_enabled: bool = False,
    mailing_fee: Decimal = Decimal(0),
) -> dict:
    """
    Calculate pricing across multiple service level tiers.

    Each tier dict must contain:
      - name: str
      - project_time_minutes: int
      - number_of_visits: int
      - store_count: int
      - drive_time_visits: int  (total excess visits needing drive time, pre-calculated)

    Returns totals + per-tier breakdowns.
    """
    total_base = Decimal(0)
    total_drive = Decimal(0)
    tier_breakdowns = []

    for tier in tiers:
        hours = Decimal(tier["project_time_minutes"]) / Decimal(60)
        store_count = tier["store_count"]
        visits = tier["number_of_visits"]

        tier_base = hourly_rate * hours * store_count * visits
        total_base += tier_base

        tier_drive = Decimal(0)
        dt_visits = tier.get("drive_time_visits", 0)
        if drive_time_enabled and drive_time_rate > 0 and dt_visits > 0:
            tier_drive = drive_time_rate * dt_visits
            total_drive += tier_drive

        tier_breakdowns.append({
            "name": tier.get("name", ""),
            "project_time_minutes": tier["project_time_minutes"],
            "project_time_hours": float(round(hours, 2)),
            "store_count": store_count,
            "number_of_visits": visits,
            "drive_time_visits": dt_visits,
            "base_labor_cost": float(round(tier_base, 2)),
            "drive_time_charges": float(round(tier_drive, 2)),
            "tier_total": float(round(tier_base + tier_drive, 2)),
        })

    effective_admin = admin_fee if admin_fee_enabled else Decimal(0)
    effective_mailing = mailing_fee if mailing_fee_enabled else Decimal(0)
    total_cost = total_base + total_drive + effective_admin + effective_mailing

    return {
        "hourly_rate": float(hourly_rate),
        "base_labor_cost": float(round(total_base, 2)),
        "drive_time_enabled": drive_time_enabled,
        "drive_time_rate": float(drive_time_rate),
        "drive_time_charges": float(round(total_drive, 2)),
        "admin_fee_enabled": admin_fee_enabled,
        "admin_fee_amount": float(effective_admin),
        "mailing_fee_enabled": mailing_fee_enabled,
        "mailing_fee_amount": float(effective_mailing),
        "total_cost": float(round(total_cost, 2)),
        "tier_breakdowns": tier_breakdowns,
    }
