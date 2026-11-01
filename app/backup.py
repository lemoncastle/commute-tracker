"""Make a consistent copy of the database (safe while the app is running).

    python -m app.backup            # writes <data dir>/backups/commutes-YYYY-MM-DD.db
"""

import sqlite3
from datetime import date

from .database import DB_PATH


def main() -> None:
    target_dir = DB_PATH.parent / "backups"
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"commutes-{date.today().isoformat()}.db"
    if target.exists():
        target.unlink()

    src = sqlite3.connect(DB_PATH)
    dst = sqlite3.connect(target)
    with dst:
        src.backup(dst)
    src.close()
    dst.close()
    print(f"Backup written to {target}")


if __name__ == "__main__":
    main()
