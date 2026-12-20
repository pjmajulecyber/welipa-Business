from django.urls import path

from . import views

urlpatterns = [
    path("dashboard", views.DashboardView.as_view()),
    path("reports/sales", views.SalesReportView.as_view()),
    path("reports/transactions.csv", views.TransactionsExportView.as_view()),
]
