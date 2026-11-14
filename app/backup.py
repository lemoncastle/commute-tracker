"""Make a consistent copy of the database (safe while the app is running).

    python -m app.backup            # writes <data dir>/backups/commutes-YYYY-MM-DD.db
"""

import sqlite3
from contextlib import closing
from datetime import date
from pathlib import Path
from tempfile import TemporaryDirectory

from .database import DB_PATH


def main() -> None:
    target_dir = DB_PATH.parent / "backups"
    target_dir.mkdir(parents=True, exist_ok=True)
    target = target_dir / f"commutes-{date.today().isoformat()}.db"
    with TemporaryDirectory(dir=target_dir) as temp_dir:
        temporary = Path(temp_dir) / target.name
        with (
            closing(sqlite3.connect(DB_PATH.resolve().as_uri() + "?mode=ro", uri=True)) as src,
            closing(sqlite3.connect(temporary)) as dst,
        ):
            src.backup(dst)
        temporary.replace(target)
    print(f"Backup written to {target}")


if __name__ == "__main__":
    main()
