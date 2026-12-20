from django.urls import path

from . import views

urlpatterns = [
    path("employees", views.EmployeesView.as_view()),
    path("employees/<uuid:eid>", views.EmployeeView.as_view()),
    path("employees/<uuid:eid>/revoke-sessions", views.EmployeeSessionsRevokeView.as_view()),
    path("roles", views.RolesView.as_view()),
    path("activity", views.ActivityView.as_view()),
    path("devices", views.DevicesView.as_view()),
    path("devices/<uuid:did>", views.DeviceView.as_view()),
    path("devices/<uuid:did>/softpos", views.DeviceSoftPosView.as_view()),
]
