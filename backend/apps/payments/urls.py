from django.urls import path

from . import views

urlpatterns = [
    path("capabilities", views.CapabilitiesView.as_view()),
    path("payments", views.PaymentsView.as_view()),
    path("payments/<uuid:pid>", views.PaymentView.as_view()),
    path("payments/<uuid:pid>/requery", views.RequeryView.as_view()),
    path("payments/<uuid:pid>/cancel", views.CancelView.as_view()),
    path("payments/<uuid:pid>/softpos-result", views.SoftPosResultView.as_view()),
    path("payments/<uuid:pid>/refunds", views.RefundsView.as_view()),
    path("payments/<uuid:pid>/receipt", views.PaymentReceiptView.as_view()),
    path("branches/<uuid:bid>/qr", views.StaticQrView.as_view()),
    path("payment-links", views.LinksView.as_view()),
    path("payment-links/<uuid:lid>", views.LinkView.as_view()),
    path("payment-links/<uuid:lid>/cancel", views.LinkCancelView.as_view()),
    path("receipts/<uuid:rid>", views.ReceiptView.as_view()),
    path("receipts/<uuid:rid>/pdf", views.ReceiptPdfView.as_view()),
    path("receipts/<uuid:rid>/share", views.ReceiptShareView.as_view()),
    path("sales", views.SalesView.as_view()),
    path("sales/<uuid:sid>", views.SaleView.as_view()),
    path("sales/<uuid:sid>/cancel", views.SaleCancelView.as_view()),
    # Public, customer-facing
    path("public/links/<str:slug>", views.PublicLinkView.as_view()),
    path("public/links/<str:slug>/pay", views.PublicLinkPayView.as_view()),
    # Provider callbacks
    path("payments/daraja/callback/<uuid:pid>/<str:token>", views.StkCallbackView.as_view()),
    path("payments/daraja/callback/<uuid:pid>/<str:token>/", views.StkCallbackView.as_view()),
    path("callbacks/mpesa/stk/<uuid:pid>/<str:token>", views.StkCallbackView.as_view()),  # earlier path, kept
    path("callbacks/mpesa/c2b/<uuid:config_id>/<str:token>/<str:kind>", views.C2BView.as_view()),
]
