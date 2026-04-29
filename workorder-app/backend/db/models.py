from datetime import datetime, date
from sqlalchemy import (
    Column, Integer, String, Text, Numeric, DateTime, Date, Boolean, ForeignKey,
)
from sqlalchemy.orm import DeclarativeBase, relationship


class Base(DeclarativeBase):
    pass


class WorkOrder(Base):
    __tablename__ = "work_orders"

    id = Column(Integer, primary_key=True, autoincrement=True)
    work_order_number = Column(String(50), unique=True, nullable=False)
    client_name = Column(String(255), nullable=False)
    client_email = Column(String(255))
    client_contact_name = Column(String(255))
    project_name = Column(String(255), nullable=False)
    project_type = Column(String(100), nullable=False)
    project_description = Column(Text)

    # Pricing inputs
    project_time_minutes = Column(Integer, nullable=False)
    number_of_visits = Column(Integer, nullable=False)
    store_count = Column(Integer, nullable=False)

    # Rate / pricing
    rate_name = Column(String(255), default="Standard Rate")
    hourly_rate = Column(Numeric(10, 2), nullable=False, default=46.00)
    drive_time_enabled = Column(Boolean, default=False)
    drive_time_rate = Column(Numeric(10, 2), default=0)
    drive_time_scope = Column(String(50), default="all")  # 'all' or 'zero_priority'
    drive_time_waived = Column(Boolean, default=False)

    # Payment terms
    payment_terms = Column(Integer, default=30)  # Net 30, 60, etc.

    # Optional fees
    admin_fee_enabled = Column(Boolean, default=False)
    admin_fee_amount = Column(Numeric(12, 2), default=0)
    mailing_fee_enabled = Column(Boolean, default=False)
    mailing_fee_amount = Column(Numeric(12, 2), default=0)

    # Pricing (calculated)
    base_labor_cost = Column(Numeric(12, 2), nullable=False)
    drive_time_charges = Column(Numeric(12, 2), nullable=False, default=0)
    total_cost = Column(Numeric(12, 2), nullable=False)

    # Dates
    project_start_date = Column(Date)
    project_end_date = Column(Date)

    # Status workflow
    status = Column(String(50), nullable=False, default="draft")

    # Approval tracking
    created_by = Column(String(255), nullable=False)
    internal_approver_email = Column(String(255))
    internal_approved_by = Column(String(255))
    internal_approved_at = Column(DateTime)
    internal_approval_notes = Column(Text)
    client_approved_at = Column(DateTime)
    client_approval_notes = Column(Text)

    # Timestamps
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    stores = relationship("WorkOrderStore", back_populates="work_order", cascade="all, delete-orphan")
    comments = relationship("WorkOrderComment", back_populates="work_order", cascade="all, delete-orphan")
    service_level_tiers = relationship(
        "ServiceLevelTier", back_populates="work_order", cascade="all, delete-orphan",
        order_by="ServiceLevelTier.sort_order",
    )


class ServiceLevelTier(Base):
    __tablename__ = "service_level_tiers"

    id = Column(Integer, primary_key=True, autoincrement=True)
    work_order_id = Column(Integer, ForeignKey("work_orders.id"), nullable=False)
    name = Column(String(255), nullable=False, default="Standard")
    number_of_visits = Column(Integer, nullable=False, default=1)
    cadence = Column(String(50), nullable=True, default="Weekly")
    project_time_minutes = Column(Integer, nullable=False)
    start_date = Column(Date, nullable=True)
    end_date = Column(Date, nullable=True)
    sort_order = Column(Integer, nullable=False, default=0)

    work_order = relationship("WorkOrder", back_populates="service_level_tiers")
    stores = relationship("WorkOrderStore", back_populates="service_level_tier")


class WorkOrderStore(Base):
    __tablename__ = "work_order_stores"

    id = Column(Integer, primary_key=True, autoincrement=True)
    work_order_id = Column(Integer, ForeignKey("work_orders.id"), nullable=False)
    service_level_tier_id = Column(Integer, ForeignKey("service_level_tiers.id"), nullable=True)
    store_id = Column(String(50), nullable=False)
    store_name = Column(String(255))
    store_number = Column(String(50))
    address = Column(String(500))
    city = Column(String(100))
    state = Column(String(50))
    zip = Column(String(20))
    region = Column(String(100))
    district = Column(String(100))
    chain_id = Column(String(100))  # StoreArtsChainId from Fabric
    store_priority = Column(Integer, default=1)  # 0 = rural/distant, 1 = standard
    store_frequency = Column(Integer, default=0)  # visits per 30 days from Fabric
    assigned_team = Column(String(255))
    assigned_team_lead = Column(String(255))
    execution_status = Column(String(50), default="pending")
    notes = Column(Text)

    work_order = relationship("WorkOrder", back_populates="stores")
    service_level_tier = relationship("ServiceLevelTier", back_populates="stores")


class MCCSubmission(Base):
    """Tracks each MCC store list publish to the warehouse."""
    __tablename__ = "mcc_submissions"

    id = Column(Integer, primary_key=True, autoincrement=True)
    client_name = Column(String(255), nullable=False)
    master_client_id = Column(String(100))
    team = Column(String(100), nullable=False)
    revenue_type = Column(String(50), nullable=False)
    coverage_type = Column(String(50), nullable=False)
    comment = Column(Text)
    store_count = Column(Integer, nullable=False, default=0)
    rows_published = Column(Integer, nullable=False, default=0)

    created_by = Column(String(255), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    tiers = relationship("MCCSubmissionTier", back_populates="submission", cascade="all, delete-orphan",
                         order_by="MCCSubmissionTier.sort_order")


class MCCSubmissionTier(Base):
    """Service level tier within an MCC submission."""
    __tablename__ = "mcc_submission_tiers"

    id = Column(Integer, primary_key=True, autoincrement=True)
    submission_id = Column(Integer, ForeignKey("mcc_submissions.id"), nullable=False)
    name = Column(String(255), nullable=False, default="Standard")
    cadence = Column(String(50), nullable=False, default="Weekly")
    number_of_visits = Column(Integer, nullable=False, default=1)
    time_minutes = Column(Integer, nullable=False, default=30)
    cost_per_call = Column(Numeric(10, 2), default=0)
    start_date = Column(Date, nullable=False)
    end_date = Column(Date, nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)

    submission = relationship("MCCSubmission", back_populates="tiers")
    stores = relationship("MCCSubmissionStore", back_populates="tier", cascade="all, delete-orphan")


class MCCSubmissionStore(Base):
    """Stores associated with an MCC submission tier."""
    __tablename__ = "mcc_submission_stores"

    id = Column(Integer, primary_key=True, autoincrement=True)
    tier_id = Column(Integer, ForeignKey("mcc_submission_tiers.id"), nullable=False)
    store_id = Column(String(50), nullable=False)
    chain_id = Column(String(100))
    store_frequency = Column(Integer, default=0)

    tier = relationship("MCCSubmissionTier", back_populates="stores")


class WorkOrderComment(Base):
    __tablename__ = "work_order_comments"

    id = Column(Integer, primary_key=True, autoincrement=True)
    work_order_id = Column(Integer, ForeignKey("work_orders.id"), nullable=False)
    author = Column(String(255), nullable=False)
    comment = Column(Text, nullable=False)
    comment_type = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    work_order = relationship("WorkOrder", back_populates="comments")
