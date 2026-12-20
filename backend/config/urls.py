from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView


def health(request):
    from django.db import connection

    with connection.cursor() as c:
        c.execute("SELECT 1")
    return JsonResponse({"status": "ok"})


api = [
    path("", include("apps.accounts.urls")),
    path("", include("apps.merchants.urls")),
    path("", include("apps.team.urls")),
    path("", include("apps.payments.urls")),
    path("", include("apps.settlements.urls")),
    path("", include("apps.reconciliation.urls")),
    path("", include("apps.notifications.urls")),
    path("", include("apps.reports.urls")),
    path("", include("apps.disputes.urls")),
    path("", include("apps.administration.urls")),
]

urlpatterns = [
    path("api/v1/", include(api)),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="docs"),
    path("healthz", health),
]


def _json_404(request, exception=None):
    return JsonResponse({"error": {"code": "NOT_FOUND"}}, status=404)


def _json_500(request):
    return JsonResponse({"error": {"code": "SERVER_ERROR", "message": "Something went wrong on our side."}}, status=500)


handler404 = _json_404
handler500 = _json_500
