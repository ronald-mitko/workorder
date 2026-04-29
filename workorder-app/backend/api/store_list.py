"""MCC Store List — publish/manage store lists in the warehouse."""

from datetime import datetime
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from db.connection import get_db
from db.models import MCCSubmission, MCCSubmissionTier, MCCSubmissionStore
from auth.dependencies import get_current_user
from auth.models import UserInfo

router = APIRouter()


# --- Schemas ---

class MCCStoreInput(BaseModel):
    store_id: str
    chain_id: str = ""
    store_frequency: int = 0


class MCCTierInput(BaseModel):
    name: str = "Standard"
    cadence: str = "Weekly"
    number_of_visits: int = 1
    time_minutes: int = 30
    cost_per_call: float = 0
    start_date: str  # YYYY-MM-DD
    end_date: str
    store_ids: list[str] = []


class MCCPublishRequest(BaseModel):
    client_name: str
    master_client_id: str = ""
    team: str
    revenue_type: str
    coverage_type: str
    comment: str = ""
    tiers: list[MCCTierInput]
    stores: list[MCCStoreInput]  # flat list of all stores (for chain_id / frequency lookup)


# --- List all submissions ---

@router.get("")
def list_submissions(
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    subs = db.query(MCCSubmission).order_by(MCCSubmission.updated_at.desc()).all()
    return [_serialize_list(s) for s in subs]


# --- Get single submission (with tiers and stores) ---

@router.get("/{submission_id}")
def get_submission(
    submission_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    sub = db.query(MCCSubmission).filter(MCCSubmission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")
    return _serialize_detail(sub)


# --- Publish (create new) ---

@router.post("/publish")
def publish(
    body: MCCPublishRequest,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    # Build store lookup for chain_id and frequency
    store_lookup = {s.store_id: s for s in body.stores}

    # Count total stores across tiers
    all_store_ids = set()
    for t in body.tiers:
        all_store_ids.update(t.store_ids)

    sub = MCCSubmission(
        client_name=body.client_name,
        master_client_id=body.master_client_id,
        team=body.team,
        revenue_type=body.revenue_type,
        coverage_type=body.coverage_type,
        comment=body.comment,
        store_count=len(all_store_ids),
        rows_published=0,
        created_by=user.email,
    )

    for i, t in enumerate(body.tiers):
        tier = MCCSubmissionTier(
            name=t.name,
            cadence=t.cadence,
            number_of_visits=t.number_of_visits,
            time_minutes=t.time_minutes,
            cost_per_call=Decimal(str(t.cost_per_call)),
            start_date=t.start_date,
            end_date=t.end_date,
            sort_order=i,
        )
        for sid in t.store_ids:
            sl = store_lookup.get(sid)
            tier.stores.append(MCCSubmissionStore(
                store_id=sid,
                chain_id=sl.chain_id if sl else "",
                store_frequency=sl.store_frequency if sl else 0,
            ))
        sub.tiers.append(tier)

    db.add(sub)
    db.flush()

    count = _publish_to_warehouse(body, sub, user.email)
    sub.rows_published = count
    db.commit()
    db.refresh(sub)

    return {"message": f"Published {count} rows to warehouse", "rows_inserted": count, "submission_id": sub.id}


# --- Update existing submission ---

@router.put("/{submission_id}/publish")
def update_and_publish(
    submission_id: int,
    body: MCCPublishRequest,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    sub = db.query(MCCSubmission).filter(MCCSubmission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")

    # Delete old warehouse rows
    from services.warehouse_service import delete_rows_by_source
    deleted = delete_rows_by_source(submission_id)

    store_lookup = {s.store_id: s for s in body.stores}
    all_store_ids = set()
    for t in body.tiers:
        all_store_ids.update(t.store_ids)

    # Update submission fields
    sub.client_name = body.client_name
    sub.master_client_id = body.master_client_id
    sub.team = body.team
    sub.revenue_type = body.revenue_type
    sub.coverage_type = body.coverage_type
    sub.comment = body.comment
    sub.store_count = len(all_store_ids)
    sub.updated_at = datetime.utcnow()

    # Replace tiers
    sub.tiers.clear()
    db.flush()

    for i, t in enumerate(body.tiers):
        tier = MCCSubmissionTier(
            submission_id=sub.id,
            name=t.name,
            cadence=t.cadence,
            number_of_visits=t.number_of_visits,
            time_minutes=t.time_minutes,
            cost_per_call=Decimal(str(t.cost_per_call)),
            start_date=t.start_date,
            end_date=t.end_date,
            sort_order=i,
        )
        for sid in t.store_ids:
            sl = store_lookup.get(sid)
            tier.stores.append(MCCSubmissionStore(
                store_id=sid,
                chain_id=sl.chain_id if sl else "",
                store_frequency=sl.store_frequency if sl else 0,
            ))
        sub.tiers.append(tier)

    count = _publish_to_warehouse(body, sub, user.email)
    sub.rows_published = count
    db.commit()
    db.refresh(sub)

    msg = f"Updated — published {count} rows to warehouse"
    if deleted > 0:
        msg += f" (replaced {deleted} existing rows)"
    return {"message": msg, "rows_inserted": count, "rows_deleted": deleted, "submission_id": sub.id}


# --- Delete submission + warehouse rows ---

@router.delete("/{submission_id}")
def delete_submission(
    submission_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    sub = db.query(MCCSubmission).filter(MCCSubmission.id == submission_id).first()
    if not sub:
        raise HTTPException(status_code=404, detail="Submission not found")

    from services.warehouse_service import delete_rows_by_source
    deleted = delete_rows_by_source(submission_id)

    db.delete(sub)
    db.commit()
    return {"message": f"Deleted submission and {deleted} warehouse rows"}


# --- Helpers ---

def _publish_to_warehouse(body: MCCPublishRequest, sub: MCCSubmission, author: str) -> int:
    """Expand tiers × stores into visit rows and insert into warehouse."""
    from services.warehouse_service import _expand_visit_rows, _load_calendar, insert_rows
    from datetime import date as date_type

    calendar = _load_calendar()
    store_lookup = {s.store_id: s for s in body.stores}
    all_rows = []

    for t in body.tiers:
        store_dicts = []
        for sid in t.store_ids:
            sl = store_lookup.get(sid)
            store_dicts.append({
                "store_id": sid,
                "chain_id": sl.chain_id if sl else "",
                "store_frequency": sl.store_frequency if sl else 0,
            })

        if not store_dicts:
            continue

        cadence = t.cadence if t.cadence != "1x per Cycle" else "Monthly"
        hours = t.time_minutes / 60.0
        hourly_rate = (t.cost_per_call / hours) if hours > 0 else 0

        tier_start = date_type.fromisoformat(t.start_date) if isinstance(t.start_date, str) else t.start_date
        tier_end = date_type.fromisoformat(t.end_date) if isinstance(t.end_date, str) else t.end_date

        rows = _expand_visit_rows(
            stores=store_dicts,
            tier_name=t.name,
            cadence=cadence,
            number_of_visits=t.number_of_visits,
            tier_start=tier_start,
            tier_end=tier_end,
            client_name=body.client_name,
            master_client_id=body.master_client_id,
            team=body.team,
            revenue_type=body.revenue_type,
            coverage_type=body.coverage_type,
            hourly_rate=hourly_rate,
            time_minutes=t.time_minutes,
            comment=body.comment or body.client_name,
            author=author,
            calendar=calendar,
            source_id=sub.id,
        )
        all_rows.extend(rows)

    return insert_rows(all_rows)


def _serialize_list(sub: MCCSubmission) -> dict:
    """Serialize for the list view."""
    # Summarize tiers
    tier_names = [t.name for t in sub.tiers]
    first_start = min((t.start_date for t in sub.tiers), default=None)
    last_end = max((t.end_date for t in sub.tiers), default=None)

    return {
        "id": sub.id,
        "client_name": sub.client_name,
        "master_client_id": sub.master_client_id or "",
        "team": sub.team,
        "revenue_type": sub.revenue_type,
        "coverage_type": sub.coverage_type,
        "comment": sub.comment or "",
        "tier_count": len(sub.tiers),
        "tier_names": tier_names,
        "start_date": str(first_start) if first_start else "",
        "end_date": str(last_end) if last_end else "",
        "store_count": sub.store_count,
        "rows_published": sub.rows_published,
        "created_by": sub.created_by,
        "created_at": sub.created_at.isoformat() if sub.created_at else "",
        "updated_at": sub.updated_at.isoformat() if sub.updated_at else "",
    }


def _serialize_detail(sub: MCCSubmission) -> dict:
    """Serialize with full tier and store data for editing."""
    d = _serialize_list(sub)
    d["tiers"] = []
    for t in sub.tiers:
        d["tiers"].append({
            "name": t.name,
            "cadence": t.cadence,
            "number_of_visits": t.number_of_visits,
            "time_minutes": t.time_minutes,
            "cost_per_call": float(t.cost_per_call or 0),
            "start_date": str(t.start_date),
            "end_date": str(t.end_date),
            "store_ids": [s.store_id for s in t.stores],
        })
    # Flat store list with metadata for lookup
    d["stores"] = []
    seen = set()
    for t in sub.tiers:
        for s in t.stores:
            if s.store_id not in seen:
                d["stores"].append({
                    "store_id": s.store_id,
                    "chain_id": s.chain_id or "",
                    "store_frequency": s.store_frequency or 0,
                })
                seen.add(s.store_id)
    return d
