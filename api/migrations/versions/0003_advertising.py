"""Advertising entry-level attribution; existing visitor history is preserved."""
from alembic import op
revision = '0003'
down_revision = '0002'
branch_labels = depends_on = None


def upgrade():
    from app.models import AdTrafficEvent
    AdTrafficEvent.__table__.create(op.get_bind(), checkfirst=True)


def downgrade():
    op.drop_table('ad_traffic_events')
