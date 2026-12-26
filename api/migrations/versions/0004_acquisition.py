"""Preserve existing traffic and add first-touch campaign attribution."""
from alembic import op
import sqlalchemy as sa
revision='0004'
down_revision='0003'
branch_labels=depends_on=None

def upgrade():
    for table in ['analytics_events','visitor_sessions']:
        op.add_column(table,sa.Column('attribution',sa.JSON(),nullable=False,server_default=sa.text("'{}'")))

def downgrade():
    for table in ['analytics_events','visitor_sessions']:
        with op.batch_alter_table(table) as batch:
            batch.drop_column('attribution')
