from celery import shared_task

from . import services


@shared_task
def run_reconciliation() -> dict:
    r = services.run()
    return {"total": r.total_records, "matched": r.matched, "exceptions": r.exceptions_found}
