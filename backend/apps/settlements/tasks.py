from celery import shared_task

from apps.merchants.models import Merchant

from . import services


@shared_task
def build_batches() -> int:
    n = 0
    for m in Merchant.objects.filter(status__in=[Merchant.Status.APPROVED, Merchant.Status.ACTIVE, Merchant.Status.SUSPENDED]):
        n += len(services.build_batches(m))
    return n
