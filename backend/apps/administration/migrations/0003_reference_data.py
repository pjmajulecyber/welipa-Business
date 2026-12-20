from django.db import migrations


def forward(apps, schema_editor):
    from apps.markets.seed import seed_reference_data

    seed_reference_data(apps)


class Migration(migrations.Migration):
    dependencies = [
        ("administration", "0002_initial"),
        ("markets", "0001_initial"),
        ("providers", "0001_initial"),
        ("fees", "0002_initial"),
    ]
    operations = [migrations.RunPython(forward, migrations.RunPython.noop)]
