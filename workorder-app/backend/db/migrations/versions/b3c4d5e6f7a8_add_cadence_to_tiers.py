"""add_cadence_to_tiers

Revision ID: b3c4d5e6f7a8
Revises: a2b3c4d5e6f7
Create Date: 2026-03-16 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b3c4d5e6f7a8'
down_revision: Union[str, None] = 'a2b3c4d5e6f7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table('service_level_tiers') as batch_op:
        batch_op.add_column(sa.Column('cadence', sa.String(length=50), nullable=True, server_default='Weekly'))


def downgrade() -> None:
    with op.batch_alter_table('service_level_tiers') as batch_op:
        batch_op.drop_column('cadence')
