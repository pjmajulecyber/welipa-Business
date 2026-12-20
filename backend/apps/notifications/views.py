from django.utils import timezone
from rest_framework.response import Response

from common.api import Api, ctx
from common.timeutil import iso

from .models import Notification


def present(n: Notification) -> dict:
    return {
        "id": str(n.id),
        "kind": n.kind,
        "title": n.title,
        "body": n.body,
        "at": iso(n.at),
        "read": n.read_at is not None,
        "target": {"type": n.target_type, "id": n.target_id} if n.target_type else None,
    }


class NotificationsView(Api):
    def get(self, request):
        c = ctx(request)
        return Response([present(n) for n in Notification.objects.filter(employee=c.employee)[:100]])


class NotificationReadView(Api):
    def post(self, request, nid):
        c = ctx(request)
        Notification.objects.filter(employee=c.employee, id=nid, read_at__isnull=True).update(read_at=timezone.now())
        return Response({})


class NotificationsReadAllView(Api):
    def post(self, request):
        c = ctx(request)
        Notification.objects.filter(employee=c.employee, read_at__isnull=True).update(read_at=timezone.now())
        return Response({})
