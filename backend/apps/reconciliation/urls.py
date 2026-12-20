from django.urls import path

from . import views

urlpatterns = [
    path("reconciliation/summary", views.SummaryView.as_view()),
    path("reconciliation/exceptions", views.ExceptionsView.as_view()),
    path("reconciliation/exceptions/<uuid:xid>", views.ExceptionView.as_view()),
    path("reconciliation/exceptions/<uuid:xid>/actions", views.ExceptionActionView.as_view()),
]
