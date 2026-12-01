import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.services.seed_data import main, seed_database

__all__ = ["seed_database", "main"]

if __name__ == "__main__":
    main()
