# WELIPA Business API: one image for web, Celery worker and Celery beat.
FROM python:3.13-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --create-home --uid 10001 welipa

WORKDIR /app
COPY requirements/ requirements/
RUN pip install -r requirements/prod.txt

COPY --chown=welipa:welipa . .
RUN chmod +x scripts/*.sh

USER welipa
EXPOSE 8000
# Health: the web role serves /healthz (checked by the orchestrator; see docker-compose.yml).

ENTRYPOINT ["scripts/entrypoint.sh"]
CMD ["web"]
