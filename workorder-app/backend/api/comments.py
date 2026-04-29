from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from datetime import datetime

from db.connection import get_db
from db.models import WorkOrder, WorkOrderComment
from auth.dependencies import get_current_user
from auth.models import UserInfo

router = APIRouter()


class CommentCreate(BaseModel):
    comment: str
    comment_type: str = "general"


class CommentResponse(BaseModel):
    id: int
    work_order_id: int
    author: str
    comment: str
    comment_type: str
    created_at: datetime | None

    model_config = {"from_attributes": True}


@router.get("/{work_order_id}/comments", response_model=list[CommentResponse])
def get_comments(
    work_order_id: int,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")
    return (
        db.query(WorkOrderComment)
        .filter(WorkOrderComment.work_order_id == work_order_id)
        .order_by(WorkOrderComment.created_at.asc())
        .all()
    )


@router.post("/{work_order_id}/comments", response_model=CommentResponse)
def add_comment(
    work_order_id: int,
    body: CommentCreate,
    db: Session = Depends(get_db),
    user: UserInfo = Depends(get_current_user),
):
    wo = db.query(WorkOrder).filter(WorkOrder.id == work_order_id).first()
    if not wo:
        raise HTTPException(status_code=404, detail="Work order not found")

    comment = WorkOrderComment(
        work_order_id=work_order_id,
        author=user.email,
        comment=body.comment,
        comment_type=body.comment_type,
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment
