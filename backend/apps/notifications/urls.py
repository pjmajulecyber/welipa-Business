from django.urls import path

from . import views

urlpatterns = [
    path("notifications", views.NotificationsView.as_view()),
    path("notifications/read-all", views.NotificationsReadAllView.as_view()),
    path("notifications/<uuid:nid>/read", views.NotificationReadView.as_view()),
]
