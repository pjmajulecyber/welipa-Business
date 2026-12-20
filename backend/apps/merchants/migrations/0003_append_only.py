from django.db import migrations

from common.sql import append_only

forward, reverse = append_only("merchants_merchantstatusevent")


class Migration(migrations.Migration):
    dependencies = [("merchants", "0002_initial")]
    operations = [migrations.RunSQL(forward, reverse)]
