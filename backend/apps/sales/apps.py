from django.apps import AppConfig


class Config(AppConfig):
    name = "apps.sales"
    label = "sales"
    default_auto_field = "django.db.models.BigAutoField"
