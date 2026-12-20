from django.urls import path

from . import views

urlpatterns = [
    path("settlements/summary", views.SummaryView.as_view()),
    path("settlements", views.SettlementsView.as_view()),
    path("settlements/<uuid:sid>", views.SettlementView.as_view()),
    path("settlement-accounts", views.AccountsView.as_view()),
    path("settlement-accounts/<uuid:aid>/primary", views.AccountPrimaryView.as_view()),
]
