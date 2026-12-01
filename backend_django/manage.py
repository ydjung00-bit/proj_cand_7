#!/usr/bin/env python
"""Django's command-line utility for administrative tasks."""
import os
import sys


def _auto_bootstrap_if_runserver() -> None:
    """When launched via single-command `manage.py runserver`, auto-migrate and seed if DB is missing."""
    if len(sys.argv) < 2 or sys.argv[1] != "runserver":
        return
    # Avoid duplicate execution inside Django's autoreloader child process
    if os.environ.get("RUN_MAIN") == "true":
        return

    from pathlib import Path
    import django
    from django.core.management import call_command

    db_path = Path(__file__).resolve().parent / "db.sqlite3"
    if not db_path.exists():
        print("🌊 [AgriSea Table] 초기 SQLite DB 생성 중 (migrate + seed_agrisea)...")
        django.setup()
        call_command("migrate", verbosity=0)
        call_command("seed_agrisea")


def main():
    """Run administrative tasks."""
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "agrisea_config.settings")
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Django를 불러올 수 없습니다. backend_django\\.venv 가상환경이 활성화되어 있는지 확인하세요."
        ) from exc

    _auto_bootstrap_if_runserver()
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
