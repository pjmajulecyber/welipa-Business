from django.urls import path

from . import views

urlpatterns = [
    path("merchant", views.MerchantView.as_view()),
    path("merchant/kyb", views.KybView.as_view()),
    path("merchant/kyb/documents", views.KybDocumentsView.as_view()),
    path("merchant/kyb/submit", views.KybSubmitView.as_view()),
    path("merchant/kyb/requests/<uuid:rid>", views.KybRequestAnswerView.as_view()),
    path("branches", views.BranchesView.as_view()),
    path("branches/<uuid:bid>", views.BranchView.as_view()),
]
