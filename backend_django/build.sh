#!/usr/bin/env bash
set -o errexit

pip install -r requirements.txt
python manage.py collectstatic --noinput
python manage.py migrate --noinput
if [ -n "${DATA_GO_KR_API_KEY:-}" ]; then
  python manage.py seed_agrisea --masters-only
  python manage.py sync_public_auctions --days 30 --max-pages 60 --retrain || python manage.py seed_agrisea
else
  python manage.py seed_agrisea
fi
