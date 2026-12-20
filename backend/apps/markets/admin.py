from django.contrib import admin

from .models import Country, Currency, KybRequirement

admin.site.register(Currency)
admin.site.register(Country)
admin.site.register(KybRequirement)
