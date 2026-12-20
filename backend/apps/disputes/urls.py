from django.urls import path

from . import views

urlpatterns = [
    path("disputes", views.DisputesView.as_view()),
    path("disputes/<uuid:did>", views.DisputeView.as_view()),
    path("disputes/<uuid:did>/evidence", views.DisputeEvidenceView.as_view()),
]
