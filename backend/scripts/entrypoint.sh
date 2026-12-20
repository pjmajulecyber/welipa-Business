#!/bin/sh
# Usage: entrypoint.sh web | worker | beat | migrate | <any command>
set -eu

case "${1:-web}" in
  web)
    # Migrations run as a separate release step (`migrate`) in staging/production.
    if [ "${RUN_MIGRATIONS_ON_START:-0}" = "1" ]; then python manage.py migrate --noinput; fi
    exec gunicorn config.wsgi:application \
      --bind 0.0.0.0:8000 \
      --workers "${WEB_CONCURRENCY:-3}" \
      --timeout 60 \
      --forwarded-allow-ips="${FORWARDED_ALLOW_IPS:-127.0.0.1}" \
      --access-logfile - ;;
  worker)
    exec celery -A config worker --loglevel "${LOG_LEVEL:-INFO}" --concurrency "${CELERY_CONCURRENCY:-2}" ;;
  beat)
    exec celery -A config beat --loglevel "${LOG_LEVEL:-INFO}" --schedule /tmp/celerybeat-schedule ;;
  migrate)
    exec python manage.py migrate --noinput ;;
  *)
    exec "$@" ;;
esac
