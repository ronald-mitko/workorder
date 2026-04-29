"""add_service_level_tiers

Revision ID: a2b3c4d5e6f7
Revises: 10e302891d4d
Create Date: 2026-02-27 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a2b3c4d5e6f7'
down_revision: Union[str, None] = '10e302891d4d'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create service_level_tiers table
    op.create_table('service_level_tiers',
        sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
        sa.Column('work_order_id', sa.Integer(), nullable=False),
        sa.Column('name', sa.String(length=255), nullable=False),
        sa.Column('number_of_visits', sa.Integer(), nullable=False),
        sa.Column('project_time_minutes', sa.Integer(), nullable=False),
        sa.Column('sort_order', sa.Integer(), nullable=False, server_default='0'),
        sa.ForeignKeyConstraint(['work_order_id'], ['work_orders.id']),
        sa.PrimaryKeyConstraint('id')
    )

    # 2. Add service_level_tier_id column to work_order_stores (SQLite batch mode)
    with op.batch_alter_table('work_order_stores') as batch_op:
        batch_op.add_column(sa.Column('service_level_tier_id', sa.Integer(), nullable=True))
        batch_op.create_foreign_key(
            'fk_wos_service_level_tier',
            'service_level_tiers',
            ['service_level_tier_id'],
            ['id'],
        )

    # 3. Data migration: create a default tier for each existing work order
    connection = op.get_bind()
    work_orders = connection.execute(sa.text(
        "SELECT id, number_of_visits, project_time_minutes FROM work_orders"
    )).fetchall()

    for wo_id, num_visits, time_mins in work_orders:
        result = connection.execute(sa.text(
            "INSERT INTO service_level_tiers (work_order_id, name, number_of_visits, project_time_minutes, sort_order) "
            "VALUES (:wo_id, 'Standard', :visits, :time, 0)"
        ), {"wo_id": wo_id, "visits": num_visits, "time": time_mins})
        tier_id = result.lastrowid
        connection.execute(sa.text(
            "UPDATE work_order_stores SET service_level_tier_id = :tier_id WHERE work_order_id = :wo_id"
        ), {"tier_id": tier_id, "wo_id": wo_id})


def downgrade() -> None:
    with op.batch_alter_table('work_order_stores') as batch_op:
        batch_op.drop_constraint('fk_wos_service_level_tier', type_='foreignkey')
        batch_op.drop_column('service_level_tier_id')

    op.drop_table('service_level_tiers')
