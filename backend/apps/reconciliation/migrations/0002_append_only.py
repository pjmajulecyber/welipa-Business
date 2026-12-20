from django.db import migrations

from common.sql import append_only

forward, reverse = append_only("reconciliation_reconauditentry")


class Migration(migrations.Migration):
    dependencies = [("reconciliation", "0001_initial")]
    operations = [migrations.RunSQL(forward, reverse)]
