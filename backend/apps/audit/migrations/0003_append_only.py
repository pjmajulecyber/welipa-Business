from django.db import migrations

from common.sql import append_only

forward, reverse = append_only("audit_auditlog")


class Migration(migrations.Migration):
    dependencies = [("audit", "0002_initial")]
    operations = [migrations.RunSQL(forward, reverse)]
