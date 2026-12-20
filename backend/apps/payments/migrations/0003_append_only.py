from django.db import migrations

from common.sql import append_only

forward, reverse = append_only("payments_paymentevent")


class Migration(migrations.Migration):
    dependencies = [("payments", "0002_initial")]
    operations = [migrations.RunSQL(forward, reverse)]
