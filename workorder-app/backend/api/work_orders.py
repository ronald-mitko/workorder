from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import func
from datetime import datetime, date

from db.connection import get_db
from db.models import WorkOrder, WorkOrderStore, ServiceLevelTier
from services.pricing_engine import calculate_pricing, calculate_tiered_pricing
from auth.dependencies import get_current_user
from auth.models import UserInfo
from config import get_settings

router = APIRouter()


# --- Schemas ---

class StoreInput(BaseModel):
    store_id: str
    store_name: str
    store_number: str
    address: str
    city: str
    state: str
    zip: str
    region: str
    district: str
    chain_id: str = ""
    store_priority: int = 1
    store_frequency: int = 0


class ServiceLevelTierInput(BaseModel):
    name: str = "Standard"
    number_of_visits: int = 1
    cadence: str = "Weekly"
    project_time_minutes: int
    start_date: date | None = None
    end_date: date | None = None
    store_ids: list[str] = []  # store_id values assigned to this tier


class WorkOrderCreate(BaseModel):
    client_name: str
    client_email: str | None = None
    client_contact_name: str | None = None
    project_name: str
    project_type: str
    project_description: str | None = None
    project_time_minutes: int
    number_of_visits: int
    project_start_date: date | None = None
    project_end_date: date | None = None
    # Rate / pricing inputs
    rate_name: str = "Standard Rate"
    hourly_rate: float = 46.00
    drive_time_enabled: bool = False
    drive_time_rate: float = 0
    drive_time_scope: str = "all"  # 'all' or 'zero_priority'
    drive_time_waived: bool = False
    payment_terms: int = 30
    admin_fee_enabled: bool = False
    admin_fee_amount: float = 0
    mailing_fee_enabled: bool = False
    mailing_fee_amount: float = 0
    stores: list[StoreInput] = []
    service_level_tiers: list[ServiceLevelTierInput] | None = None


class WorkOrderUpdate(BaseModel):
    client_name: str | None = None
    client_email: str | None = None
    client_contact_name: str | None = None
    project_name: str | None = None
    project_type: str | None = None
    project_description: str | None = None
    project_time_minutes: int | None = None
    number_of_visits: int | None = None
    project_start_date: date | None = None
    project_end_date: date | None = None
    rate_name: str | None = None
    hourly_rate: float | None = None
    drive_time_enabled: bool | None = None
    drive_time_rate: float | None = None
    drive_time_scope: str | None = None
    drive_time_waived: bool | None = None
    payment_terms: int | None = None
    admin_fee_enabled: bool | None = None
    admin_fee_amount: float | None = None
    mailing_fee_enabled: bool | None = None
    mailing_fee_amount: float | None = None
    stores: list[StoreInput] | None = None
    service_level_tiers: list[ServiceLevelTierInput] | None = None


class WorkOrderListItem(BaseModel):
    id: int
    work_order_number: str
    client_name: str
    project_name: str
    project_type: str
    store_count: int
    total_cost: float
    status: str
    created_by: str
    created_at: datetime | None
    project_start_date: date | None
    project_end_date: date | None

    model_config = {"from_attributes": True}


class StoreResponse(BaseModel):
    id: int
    store_id: str
    store_name: str | None
    store_number: str | None
    address: str | None
    city: str | None
    state: str | None
    zip: str | None
    region: str | None
    district: str | None
    store_priority: int = 1
    store_frequency: int = 0
    service_level_tier_id: int | None = None
    service_level_tier_name: str | None = None

    model_config = {"from_attributes": True}


class ServiceLevelTierResponse(BaseModel):
    id: int
    name: str
    number_of_visits: int
    cadence: str = "Weekly"
    project_time_minutes: int
    start_date: date | None = None
    end_date: date | None = None
    sort_order: int
    store_count: int = 0

    model_config = {"from_attributes": True}


class WorkOrderDetail(BaseModel):
    id: int
    work_order_number: str
    client_name: str
    client_email: str | None
    client_contact_name: str | None
    project_name: str
    project_type: str
    project_description: str | None
    project_time_minutes: int
    number_of_visits: int
    store_count: int
    rate_name: str | None
    hourly_rate: float
    drive_time_enabled: bool
    drive_time_rate: float
    drive_time_scope: str
    drive_time_waived: bool = False
    payment_terms: int = 30
    admin_fee_enabled: bool = False
    admin_fee_amount: float = 0
    mailing_fee_enabled: bool = False
    mailing_fee_amount: float = 0
    base_labor_cost: float
    drive_time_charges: float
    total_cost: float
    project_start_date: date | None
    project_end_date: date | None
    status: str
    created_by: str
    internal_approver_email: str | None
    internal_approved_by: str | None
    internal_approved_at: datetime | None
    internal_approval_notes: str | None
    client_approved_at: datetime | None
    client_approval_notes: str | None
    created_at: datetime | None
    updated_at: datetime | None
    stores: list[StoreResponse]
    service_level_tiers: list[ServiceLevelTierResponse] = []

    model_config = {"from_attributes": True}


# --- Helpers ---

_CADENCE_PER_30D = {
    "daily": 30,
    "weekly": 4,
    "bi-weekly": 2,
    "monthly": 1,
    "quarterly": 1,      # conservative: treat as 1/month for frequency comparison
    "annually": 1,
    "full project duration": 1,
}


def _cadence_per_30d(cadence: str) -> int:
    return _CADENCE_PER_30D.get(cadence.lower(), 1)


def _calc_drive_time_visits(stores: list, cadence: str, number_of_visits: int) -> int:
    """
    For each store, if the project visits per 30 days exceeds the store's
    natural frequency, charge drive time for the excess visits over the
    full project duration.

    Returns total excess (drive-time-chargeable) visits across all stores.
    """
    cadence_rate = _cadence_per_30d(cadence)
    if cadence_rate <= 0 or number_of_visits <= 0:
        return 0

    # Actual visits per 30d can't exceed total visits
    # (e.g. 1 total visit with Weekly cadence = 1 visit, not 4)
    visits_per_30d = min(cadence_rate, number_of_visits)

    # Number of 30-day periods in the project
    periods = number_of_visits / visits_per_30d

    total_excess = 0
    for s in stores:
        freq = getattr(s, "store_frequency", 0) if hasattr(s, "store_frequency") else (s.get("store_frequency", 0) if isinstance(s, dict) else 0)
        excess_per_period = max(0, visits_per_30d - (freq or 0))
        total_excess += excess_per_period * periods

    import math
    return math.ceil(total_excess)

def _serialize_wo_detail(wo: WorkOrder) -> dict:
    """Convert a WorkOrder ORM object to a WorkOrderDetail-compatible dict."""
    tier_map = {t.id: t.name for t in wo.service_level_tiers}

    stores = []
    for s in wo.stores:
        d = {
            "id": s.id,
            "store_id": s.store_id,
            "store_name": s.store_name,
            "store_number": s.store_number,
            "address": s.address,
            "city": s.city,
            "state": s.state,
            "zip": s.zip,
            "region": s.region,
            "district": s.district,
            "chain_id": s.chain_id or "",
            "store_priority": s.store_priority or 1,
            "store_frequency": s.store_frequency or 0,
            "service_level_tier_id": s.service_level_tier_id,
            "service_level_tier_name": tier_map.get(s.service_level_tier_id),
        }
        stores.append(d)

    tiers = []
    for t in wo.service_level_tiers:
        tiers.append({
            "id": t.id,
            "name": t.name,
            "number_of_visits": t.number_of_visits,
            "cadence": t.cadence or "Weekly",
            "project_time_minutes": t.project_time_minutes,
            "start_date": t.start_date,
            "end_date": t.end_date,
            "sort_order": t.sort_order,
            "store_count": len(t.stores),
        })

    return {
        "id": wo.id,
        "work_order_number": wo.work_order_number,
        "client_name": wo.client_name,
        "client_email": wo.client_email,
        "client_contact_name": wo.client_contact_name,
        "project_name": wo.project_name,
        "project_type": wo.project_type,
        "project_description": wo.project_description,
        "project_time_minutes": wo.project_time_minutes,
        "number_of_visits": wo.number_of_visits,
        "store_count": wo.store_count,
        "rate_name": wo.rate_name,
        "hourly_rate": float(wo.hourly_rate),
        "drive_time_enabled": wo.drive_time_enabled,
        "drive_time_rate": float(wo.drive_time_rate or 0),
        "drive_time_scope": wo.drive_time_scope,
        "drive_time_waived": wo.drive_time_waived or False,
        "payment_terms": wo.payment_terms or 30,
        "admin_fee_enabled": wo.admin_fee_enabled or False,
        "admin_fee_amount": float(wo.admin_fee_amount or 0),
        "mailing_fee_enabled": wo.mailing_fee_enabled or False,
        "mailing_fee_amount": float(wo.mailing_fee_amount or 0),
        "base_labor_cost": float(wo.base_labor_cost),
        "drive_time_charges": float(wo.drive_time_charges),
        "total_cost": float(wo.total_cost),
        "project_start_date": wo.project_start_date,
        "project_end_date": wo.project_end_date,
        "status": wo.status,
        "created_by": wo.created_by,
        "internal_approver_email": wo.internal_approver_email,
        "internal_approved_by": wo.internal_approved_by,
        "internal_approved_at": wo.internal_approved_at,
        "internal_approval_notes": wo.internal_approval_notes,
        "client_approved_at": wo.client_approved_at,
        "client_approval_notes": wo.client_approval_notes,
        "created_at": wo.created_at,
        "updated_at": wo.updated_at,
        "stores": stores,
        "service_level_tiers": tiers,
    }


def _generate_wo_number(db: Session) -> str:
    year = datetime.utcnow().year
    prefix = f"WO-{year}-"
    last = (
        db.query(WorkOrder)
        .filter(WorkOrder.work_order_number.like(f"{prefix}%"))
        .order_by(WorkOrder.id.desc())
        .first()
    )
    if last:
        last_num = int(last.work_order_number.split("-")[-1])
        return f"{prefix}{last_num + 1:04d}"
    return f"{prefix}0001"


# --- Endpoints ---

@router.get("", response_model=list[WorkOrderListItem])
def list_work_orders(
    status: str | None = Query(None),
    client: str | None = Query(None),
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    query = db.query(WorkOrder)
    if status:
        query = query.filter(WorkOrder.status == status)
    if client:
        query = query.filter(WorkOrder.client_name.ilike(f"%{client}%"))
    return query.order_by(WorkOrder.created_at.desc()).all()


@router.post("", response_model=WorkOrderDetail)
def create_work_order(
    body: WorkOrderCreate,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    store_count = len(body.stores)
    store_map = {s.store_id: s for s in body.stores}

    # Build tier inputs (default single tier if none provided)
    tier_inputs = body.service_level_tiers
    if not tier_inputs:
        tier_inputs = [ServiceLevelTierInput(
            name="Standard",
            number_of_visits=body.number_of_visits,
            project_time_minutes=body.project_time_minutes,
            store_ids=[s.store_id for s in body.stores],
        )]

    # Build pricing tier data
    pricing_tiers = []
    for ti in tier_inputs:
        tier_stores = [store_map[sid] for sid in ti.store_ids if sid in store_map]
        tier_store_count = len(tier_stores)
        # Calculate drive time visits based on store frequency vs project cadence
        dt_visits = _calc_drive_time_visits(tier_stores, ti.cadence, ti.number_of_visits)
        pricing_tiers.append({
            "name": ti.name,
            "project_time_minutes": ti.project_time_minutes,
            "number_of_visits": ti.number_of_visits,
            "store_count": tier_store_count,
            "drive_time_visits": dt_visits,
        })

    pricing = calculate_tiered_pricing(
        tiers=pricing_tiers,
        hourly_rate=Decimal(str(body.hourly_rate)),
        drive_time_enabled=body.drive_time_enabled and not body.drive_time_waived,
        drive_time_rate=Decimal(str(body.drive_time_rate)),
        admin_fee_enabled=body.admin_fee_enabled,
        admin_fee=Decimal(str(body.admin_fee_amount)),
        mailing_fee_enabled=body.mailing_fee_enabled,
        mailing_fee=Decimal(str(body.mailing_fee_amount)),
    )

    wo = WorkOrder(
        work_order_number=_generate_wo_number(db),
        client_name=body.client_name,
        client_email=body.client_email,
        client_contact_name=body.client_contact_name,
        project_name=body.project_name,
        project_type=body.project_type,
        project_description=body.project_description,
        project_time_minutes=tier_inputs[0].project_time_minutes,
        number_of_visits=tier_inputs[0].number_of_visits,
        store_count=store_count,
        rate_name=body.rate_name,
        hourly_rate=body.hourly_rate,
        drive_time_enabled=body.drive_time_enabled,
        drive_time_rate=body.drive_time_rate,
        drive_time_scope=body.drive_time_scope,
        drive_time_waived=body.drive_time_waived,
        payment_terms=body.payment_terms,
        admin_fee_enabled=body.admin_fee_enabled,
        admin_fee_amount=body.admin_fee_amount,
        mailing_fee_enabled=body.mailing_fee_enabled,
        mailing_fee_amount=body.mailing_fee_amount,
        base_labor_cost=pricing["base_labor_cost"],
        drive_time_charges=pricing["drive_time_charges"],
        total_cost=pricing["total_cost"],
        project_start_date=body.project_start_date,
        project_end_date=body.project_end_date,
        status="draft",
        created_by=user.email,
    )
    db.add(wo)
    db.flush()

    # Create service level tiers and assign stores
    for i, ti in enumerate(tier_inputs):
        tier = ServiceLevelTier(
            work_order_id=wo.id,
            name=ti.name,
            number_of_visits=ti.number_of_visits,
            cadence=ti.cadence,
            project_time_minutes=ti.project_time_minutes,
            start_date=ti.start_date,
            end_date=ti.end_date,
            sort_order=i,
        )
        db.add(tier)
        db.flush()

        for sid in ti.store_ids:
            s = store_map.get(sid)
            if not s:
                continue
            db.add(WorkOrderStore(
                work_order_id=wo.id,
                service_level_tier_id=tier.id,
                store_id=s.store_id,
                store_name=s.store_name,
                store_number=s.store_number,
                address=s.address,
                city=s.city,
                state=s.state,
                zip=s.zip,
                region=s.region,
                district=s.district,
                chain_id=s.chain_id,
                store_priority=s.store_priority,
                store_frequency=s.store_frequency,
            ))

    db.commit()
    db.refresh(wo)
    return _serialize_wo_detail(wo)


@router.get("/config/approvers")
def get_approvers(user: UserInfo = Depends(get_current_user)):
    """Return the list of configured internal approvers."""
    s = get_settings()
    approvers = [e.strip() for e in s.internal_approvers.split(",") if e.strip()]
    return approvers


@router.get("/config/clients")
def get_ref_clients(user: UserInfo = Depends(get_current_user)):
    """Return client list from Fabric t_Ref_Dim_Clients."""
    from services.warehouse_service import get_clients
    return get_clients()


@router.get("/config/periods")
def get_ref_periods(user: UserInfo = Depends(get_current_user)):
    """Return period list from Fabric dim_SynCalendarDates."""
    from services.warehouse_service import get_periods
    return get_periods()


@router.get("/{work_order_id}", response_model=WorkOrderDetail)
def get_work_order(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    return _serialize_wo_detail(wo)


@router.put("/{work_order_id}", response_model=WorkOrderDetail)
def update_work_order(
    work_order_id: int,
    body: WorkOrderUpdate,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    # Reset approval process if editing a non-draft work order
    old_status = wo.status
    if wo.status != "draft":
        wo.status = "draft"
        wo.internal_approver_email = None
        wo.internal_approved_by = None
        wo.internal_approved_at = None
        wo.internal_approval_notes = None
        wo.client_approved_at = None
        wo.client_approval_notes = None

        from db.models import WorkOrderComment
        db.add(WorkOrderComment(
            work_order_id=wo.id,
            author=user.email,
            comment=f"Work order edited (was {old_status.replace('_', ' ')}). Approval process reset.",
            comment_type="general",
        ))

    # Update scalar fields
    for field in [
        "client_name", "client_email", "client_contact_name",
        "project_name", "project_type", "project_description",
        "project_start_date", "project_end_date",
        "rate_name", "hourly_rate", "drive_time_enabled",
        "drive_time_rate", "drive_time_scope",
        "drive_time_waived", "payment_terms",
        "admin_fee_enabled", "admin_fee_amount",
        "mailing_fee_enabled", "mailing_fee_amount",
    ]:
        val = getattr(body, field)
        if val is not None:
            setattr(wo, field, val)

    # If tiers + stores were provided, replace them
    if body.service_level_tiers is not None and body.stores is not None:
        store_map = {s.store_id: s for s in body.stores}

        # Delete old tiers (cascade won't auto-delete stores since they FK to work_order too)
        db.query(WorkOrderStore).filter(WorkOrderStore.work_order_id == wo.id).delete()
        db.query(ServiceLevelTier).filter(ServiceLevelTier.work_order_id == wo.id).delete()

        tier_inputs = body.service_level_tiers
        wo.store_count = len(body.stores)

        # Create new tiers and stores
        for i, ti in enumerate(tier_inputs):
            tier = ServiceLevelTier(
                work_order_id=wo.id,
                name=ti.name,
                number_of_visits=ti.number_of_visits,
                cadence=ti.cadence,
                project_time_minutes=ti.project_time_minutes,
                sort_order=i,
            )
            db.add(tier)
            db.flush()

            for sid in ti.store_ids:
                s = store_map.get(sid)
                if not s:
                    continue
                db.add(WorkOrderStore(
                    work_order_id=wo.id,
                    service_level_tier_id=tier.id,
                    store_id=s.store_id,
                    store_name=s.store_name,
                    store_number=s.store_number,
                    address=s.address,
                    city=s.city,
                    state=s.state,
                    zip=s.zip,
                    region=s.region,
                    district=s.district,
                    chain_id=s.chain_id,
                    store_priority=s.store_priority,
                    store_frequency=s.store_frequency,
                ))

        # Set legacy fields from first tier
        if tier_inputs:
            wo.project_time_minutes = tier_inputs[0].project_time_minutes
            wo.number_of_visits = tier_inputs[0].number_of_visits

        # Build pricing tiers
        pricing_tiers = []
        for ti in tier_inputs:
            tier_stores = [store_map[sid] for sid in ti.store_ids if sid in store_map]
            tier_store_count = len(tier_stores)
            dt_visits = _calc_drive_time_visits(tier_stores, ti.cadence, ti.number_of_visits)
            pricing_tiers.append({
                "name": ti.name,
                "project_time_minutes": ti.project_time_minutes,
                "number_of_visits": ti.number_of_visits,
                "store_count": tier_store_count,
                "drive_time_visits": dt_visits,
            })

        pricing = calculate_tiered_pricing(
            tiers=pricing_tiers,
            hourly_rate=Decimal(str(wo.hourly_rate)),
            drive_time_enabled=(wo.drive_time_enabled or False) and not (wo.drive_time_waived or False),
            drive_time_rate=Decimal(str(wo.drive_time_rate or 0)),
            admin_fee_enabled=wo.admin_fee_enabled or False,
            admin_fee=Decimal(str(wo.admin_fee_amount or 0)),
            mailing_fee_enabled=wo.mailing_fee_enabled or False,
            mailing_fee=Decimal(str(wo.mailing_fee_amount or 0)),
        )
    else:
        # Legacy path: no tiers provided, recalculate from existing data
        if body.stores is not None:
            db.query(WorkOrderStore).filter(WorkOrderStore.work_order_id == wo.id).delete()
            for s in body.stores:
                db.add(WorkOrderStore(
                    work_order_id=wo.id,
                    store_id=s.store_id,
                    store_name=s.store_name,
                    store_number=s.store_number,
                    address=s.address,
                    city=s.city,
                    state=s.state,
                    zip=s.zip,
                    region=s.region,
                    district=s.district,
                    chain_id=s.chain_id,
                    store_priority=s.store_priority,
                    store_frequency=s.store_frequency,
                ))
            wo.store_count = len(body.stores)

        dt_visits = _calc_drive_time_visits(
            list(wo.stores), "Weekly", wo.number_of_visits,
        )

        pricing = calculate_tiered_pricing(
            tiers=[{
                "name": "Standard",
                "project_time_minutes": wo.project_time_minutes,
                "number_of_visits": wo.number_of_visits,
                "store_count": wo.store_count,
                "drive_time_visits": dt_visits,
            }],
            hourly_rate=Decimal(str(wo.hourly_rate)),
            drive_time_enabled=(wo.drive_time_enabled or False) and not (wo.drive_time_waived or False),
            drive_time_rate=Decimal(str(wo.drive_time_rate or 0)),
            admin_fee_enabled=wo.admin_fee_enabled or False,
            admin_fee=Decimal(str(wo.admin_fee_amount or 0)),
            mailing_fee_enabled=wo.mailing_fee_enabled or False,
            mailing_fee=Decimal(str(wo.mailing_fee_amount or 0)),
        )

    wo.base_labor_cost = pricing["base_labor_cost"]
    wo.drive_time_charges = pricing["drive_time_charges"]
    wo.total_cost = pricing["total_cost"]

    wo.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(wo)
    return _serialize_wo_detail(wo)


# --- Workflow Actions ---

class SubmitForApprovalRequest(BaseModel):
    internal_approver_email: str | None = None  # optional — falls back to configured approvers


class RevisionRequest(BaseModel):
    comment: str


@router.post("/{work_order_id}/submit-for-approval", response_model=WorkOrderDetail)
def submit_for_approval(
    work_order_id: int,
    body: SubmitForApprovalRequest | None = None,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status not in ("draft", "revision_requested"):
        raise HTTPException(status_code=400, detail=f"Cannot submit from status '{wo.status}'")

    # Use configured approvers, or fall back to body email
    s = get_settings()
    approvers = [e.strip() for e in s.internal_approvers.split(",") if e.strip()]
    if body and body.internal_approver_email:
        approvers = [body.internal_approver_email]
    if not approvers:
        raise HTTPException(status_code=400, detail="No approvers configured. Set INTERNAL_APPROVERS in .env")

    approver_list = ", ".join(approvers)
    wo.status = "pending_internal_approval"
    wo.internal_approver_email = approver_list
    wo.updated_at = datetime.utcnow()

    from db.models import WorkOrderComment
    db.add(WorkOrderComment(
        work_order_id=wo.id,
        author=user.email,
        comment=f"Submitted for approval to {approver_list}",
        comment_type="general",
    ))

    db.commit()
    db.refresh(wo)

    # Send email notification to each approver
    from services.email_service import send_approval_request_email
    for email in approvers:
        send_approval_request_email(wo, email)

    return _serialize_wo_detail(wo)


@router.post("/{work_order_id}/approve", response_model=WorkOrderDetail)
def approve_work_order(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status != "pending_internal_approval":
        raise HTTPException(status_code=400, detail=f"Cannot approve from status '{wo.status}'")

    wo.status = "internally_approved"
    wo.internal_approved_by = user.email
    wo.internal_approved_at = datetime.utcnow()
    wo.updated_at = datetime.utcnow()

    from db.models import WorkOrderComment
    db.add(WorkOrderComment(
        work_order_id=wo.id,
        author=user.email,
        comment="Work order approved",
        comment_type="general",
    ))

    db.commit()
    db.refresh(wo)

    from services.email_service import send_approved_email
    send_approved_email(wo)

    return _serialize_wo_detail(wo)


@router.post("/{work_order_id}/request-revision", response_model=WorkOrderDetail)
def request_revision(
    work_order_id: int,
    body: RevisionRequest,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status != "pending_internal_approval":
        raise HTTPException(status_code=400, detail=f"Cannot request revision from status '{wo.status}'")

    wo.status = "revision_requested"
    wo.internal_approval_notes = body.comment
    wo.updated_at = datetime.utcnow()

    from db.models import WorkOrderComment
    db.add(WorkOrderComment(
        work_order_id=wo.id,
        author=user.email,
        comment=body.comment,
        comment_type="internal_revision",
    ))

    db.commit()
    db.refresh(wo)

    from services.email_service import send_revision_requested_email
    send_revision_requested_email(wo, body.comment)

    return _serialize_wo_detail(wo)


@router.post("/{work_order_id}/send-to-client", response_model=WorkOrderDetail)
def send_to_client(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status != "internally_approved":
        raise HTTPException(status_code=400, detail=f"Cannot send to client from status '{wo.status}'")
    if not wo.client_email:
        raise HTTPException(status_code=400, detail="No client email on this work order")

    wo.status = "pending_client_approval"
    wo.updated_at = datetime.utcnow()

    from db.models import WorkOrderComment
    db.add(WorkOrderComment(
        work_order_id=wo.id,
        author=user.email,
        comment=f"Sent to client at {wo.client_email}",
        comment_type="general",
    ))

    db.commit()
    db.refresh(wo)

    from services.email_service import send_client_work_order_email
    from services.document_gen import generate_client_pdf
    pdf_bytes = generate_client_pdf(wo)
    send_client_work_order_email(wo, pdf_bytes)

    return _serialize_wo_detail(wo)


@router.post("/{work_order_id}/client-approved", response_model=WorkOrderDetail)
def mark_client_approved(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status != "pending_client_approval":
        raise HTTPException(status_code=400, detail=f"Cannot mark client approved from status '{wo.status}'")

    wo.status = "client_approved"
    wo.client_approved_at = datetime.utcnow()
    wo.updated_at = datetime.utcnow()

    from db.models import WorkOrderComment
    db.add(WorkOrderComment(
        work_order_id=wo.id,
        author=user.email,
        comment="Client approved",
        comment_type="general",
    ))

    db.commit()
    db.refresh(wo)
    return _serialize_wo_detail(wo)


@router.post("/{work_order_id}/client-revision", response_model=WorkOrderDetail)
def mark_client_revision(
    work_order_id: int,
    body: RevisionRequest,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status != "pending_client_approval":
        raise HTTPException(status_code=400, detail=f"Cannot mark client revision from status '{wo.status}'")

    wo.status = "client_revision_requested"
    wo.client_approval_notes = body.comment
    wo.updated_at = datetime.utcnow()

    from db.models import WorkOrderComment
    db.add(WorkOrderComment(
        work_order_id=wo.id,
        author=user.email,
        comment=body.comment,
        comment_type="client_revision",
    ))

    db.commit()
    db.refresh(wo)
    return _serialize_wo_detail(wo)


# --- Dispatch ---

@router.post("/{work_order_id}/dispatch", response_model=WorkOrderDetail)
def dispatch_work_order(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status != "client_approved":
        raise HTTPException(status_code=400, detail=f"Cannot dispatch from status '{wo.status}'")

    from services.dispatch_service import generate_all_packets, split_stores_by_region
    from services.email_service import send_dispatch_email
    from db.models import WorkOrderComment

    packets = generate_all_packets(wo)
    regions_dispatched = []

    for region, packet_bytes in packets.items():
        send_dispatch_email(wo, f"fieldteam-{region.lower().replace(' ', '')}@advantagesolutions.net", region, packet_bytes)
        regions_dispatched.append(region)

    wo.status = "dispatched"
    wo.updated_at = datetime.utcnow()

    db.add(WorkOrderComment(
        work_order_id=wo.id,
        author=user.email,
        comment=f"Dispatched to {len(packets)} region(s): {', '.join(regions_dispatched)}",
        comment_type="general",
    ))

    db.commit()
    db.refresh(wo)
    return _serialize_wo_detail(wo)


@router.get("/{work_order_id}/dispatch-preview")
def dispatch_preview(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    """Preview how stores will be split by region before dispatching."""
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    from services.dispatch_service import split_stores_by_region
    groups = split_stores_by_region(wo.stores)
    return {
        region: {
            "store_count": len(stores),
            "stores": [{"store_number": s.store_number, "store_name": s.store_name, "city": s.city, "state": s.state} for s in stores],
        }
        for region, stores in groups.items()
    }


@router.get("/{work_order_id}/dispatch-download")
def download_dispatch_packet(
    work_order_id: int,
    region: str = Query(...),
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    """Download a single region's field packet as Excel."""
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    from services.dispatch_service import split_stores_by_region, generate_field_packet
    groups = split_stores_by_region(wo.stores)
    if region not in groups:
        raise HTTPException(status_code=404, detail=f"No stores for region '{region}'")

    packet_bytes = generate_field_packet(wo, region, groups[region])
    safe_region = region.replace(" ", "_")
    filename = f"{wo.work_order_number}_{safe_region}_packet.xlsx"

    return Response(
        content=packet_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- Document Downloads ---

@router.get("/{work_order_id}/download")
def download_work_order(
    work_order_id: int,
    version: str = Query("internal", regex="^(internal|client)$"),
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    if version == "client":
        from services.document_gen import generate_client_pdf
        doc_bytes = generate_client_pdf(wo)
        if doc_bytes is None:
            raise HTTPException(status_code=500, detail="PDF generation failed")
        filename = f"{wo.work_order_number}_client.pdf"
        media_type = "application/pdf"
    else:
        from services.document_gen import generate_internal_docx
        doc_bytes = generate_internal_docx(wo)
        filename = f"{wo.work_order_number}.docx"
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

    return Response(
        content=doc_bytes,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{work_order_id}/store-list-csv")
def download_store_list_csv(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    import csv
    import io

    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    tier_map = {t.id: t.name for t in wo.service_level_tiers}

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Store ID", "Store Number", "Store Name", "Address", "City", "State", "Zip",
        "Region", "District", "Priority", "Frequency", "Service Level",
    ])
    for s in wo.stores:
        writer.writerow([
            s.store_id, s.store_number, s.store_name, s.address,
            s.city, s.state, s.zip, s.region, s.district,
            s.store_priority or 1, s.store_frequency or 0,
            tier_map.get(s.service_level_tier_id, ""),
        ])

    csv_bytes = output.getvalue().encode("utf-8-sig")
    filename = f"{wo.work_order_number}_store_list.csv"
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.delete("/{work_order_id}")
def delete_work_order(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    if wo.status != "draft":
        raise HTTPException(status_code=400, detail="Only draft work orders can be deleted")
    db.delete(wo)
    db.commit()
    return {"message": "Work order deleted"}


# --- Publish to Warehouse ---

class PublishRequest(BaseModel):
    team: str  # "Syndicated Grocery" or "Ethnic Sales"
    revenue_type: str  # "Billable" or "Commission"
    coverage_type: str  # "Continuity" or "Project"
    master_client_id: str = ""


@router.post("/{work_order_id}/publish-to-warehouse")
def publish_to_warehouse(
    work_order_id: int,
    body: PublishRequest,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    from db.models import MCCSubmission, MCCSubmissionTier, MCCSubmissionStore
    from services.warehouse_service import publish_work_order

    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    tiers = list(wo.service_level_tiers)
    if not tiers:
        raise HTTPException(status_code=400, detail="No service level tiers found")

    # Create MCC submission with tiers mirroring the work order
    sub = MCCSubmission(
        client_name=wo.client_name,
        master_client_id=body.master_client_id,
        team=body.team,
        revenue_type=body.revenue_type,
        coverage_type=body.coverage_type,
        comment=f"WO-{wo.work_order_number}: {wo.project_name}",
        store_count=len(wo.stores),
        rows_published=0,
        created_by=user.email,
    )

    for i, wo_tier in enumerate(tiers):
        hours = wo_tier.project_time_minutes / 60.0
        cost_per_call = float(wo.hourly_rate) * hours
        mcc_tier = MCCSubmissionTier(
            name=wo_tier.name,
            cadence=wo_tier.cadence or "Weekly",
            number_of_visits=wo_tier.number_of_visits,
            time_minutes=wo_tier.project_time_minutes,
            cost_per_call=cost_per_call,
            start_date=wo_tier.start_date or wo.project_start_date,
            end_date=wo_tier.end_date or wo.project_end_date,
            sort_order=i,
        )
        for s in wo.stores:
            if s.service_level_tier_id == wo_tier.id:
                mcc_tier.stores.append(MCCSubmissionStore(
                    store_id=s.store_id,
                    chain_id=s.chain_id or "",
                    store_frequency=s.store_frequency or 0,
                ))
        sub.tiers.append(mcc_tier)

    db.add(sub)
    db.flush()

    # Group stores by tier for warehouse publish
    stores_by_tier = {}
    for s in wo.stores:
        tid = s.service_level_tier_id
        if tid not in stores_by_tier:
            stores_by_tier[tid] = []
        stores_by_tier[tid].append({
            "store_id": s.store_id,
            "chain_id": s.chain_id or "",
            "store_frequency": s.store_frequency or 0,
        })

    count = publish_work_order(
        wo=wo,
        tiers=tiers,
        stores_by_tier=stores_by_tier,
        publish_opts={
            "team": body.team,
            "revenue_type": body.revenue_type,
            "coverage_type": body.coverage_type,
            "master_client_id": body.master_client_id,
        },
        author=user.email,
        source_id=sub.id,
    )

    sub.rows_published = count
    db.commit()
    db.refresh(sub)

    return {"message": f"Published {count} rows to warehouse", "rows_inserted": count, "submission_id": sub.id}
