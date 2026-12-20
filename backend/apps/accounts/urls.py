from django.urls import path

from . import views

urlpatterns = [
    path("auth/register", views.RegisterView.as_view()),
    path("auth/login", views.LoginView.as_view()),
    path("auth/recovery", views.RecoveryView.as_view()),
    path("auth/verify-phone", views.VerifyPhoneView.as_view()),
    path("auth/refresh", views.RefreshView.as_view()),
    path("auth/logout", views.LogoutView.as_view()),
    path("me", views.MeView.as_view()),
    path("me/active-branch", views.ActiveBranchView.as_view()),
    path("me/notification-settings", views.NotificationSettingsView.as_view()),
]
