"""Local recovery snapshots. Run under the deploy/maintenance lock."""
import os
import shutil
import sqlite3
import tempfile
from datetime import datetime, timezone
from pathlib import Path

MIB = 1024 ** 2


def snapshot(root, volume=None):
    os.umask(0o077)
    db = root / 'data/kotha.db'
    if not db.is_file() or not db.stat().st_size or not (root / 'src').is_dir():
        raise RuntimeError('Missing production database or chat storage')
    # Avoid filling the small root filesystem with duplicate media.
    base = volume / 'onlinekotha-snapshots' if volume else root / 'backups/snapshots'
    base.mkdir(parents=True, exist_ok=True, mode=0o700)
    if base.is_symlink() or base.stat().st_mode & 0o077:
        raise RuntimeError('Snapshot directory must be private')
    previous = sorted(p for p in base.glob('20??????T??????Z')
                      if p.is_dir() and not p.is_symlink() and (p / 'complete').is_file())
    now = datetime.now(timezone.utc)
    target = base / now.strftime('%Y%m%dT%H%M%SZ')
    reserve = max(512 * MIB, shutil.disk_usage(base).total // 10)

    def capacity(size):
        if shutil.disk_usage(base).free < reserve + size:
            raise RuntimeError('Insufficient free disk for a safe snapshot')

    capacity(db.stat().st_size + sum(p.stat().st_size for p in db.parent.glob('kotha.db-wal')))
    tmp = Path(tempfile.mkdtemp(dir=base))
    try:
        source = sqlite3.connect(db.as_uri() + '?mode=ro', uri=True)
        dest = sqlite3.connect(tmp / 'kotha.db')
        try:
            source.backup(dest)
            if dest.execute('PRAGMA quick_check').fetchall() != [('ok',)]:
                raise RuntimeError('SQLite quick_check failed')
            dest.execute('SELECT 1 FROM users LIMIT 1')
        finally:
            dest.close()
            source.close()
        count = 0
        folders = ('src', 'data', 'public/uploads') if volume else ()
        for folder in folders:
            start = root / folder
            if start.is_symlink():
                raise RuntimeError('Review linked storage before backup')
            if not start.exists():
                continue
            def propagate(error):
                raise error
            for parent, dirs, files in os.walk(start, onerror=propagate):
                relative = Path(parent).relative_to(root)
                (tmp / relative).mkdir(parents=True, exist_ok=True)
                if any((Path(parent) / d).is_symlink() for d in dirs):
                    raise RuntimeError('Unexpected directory link')
                for name in files:
                    src = Path(parent) / name
                    if src.parent == db.parent and name in ('kotha.db','kotha.db-wal','kotha.db-shm','kotha.db-journal'):
                        continue
                    if src.is_symlink() or not src.is_file():
                        raise RuntimeError('Unexpected file type')
                    out = tmp / relative / name
                    before = src.stat()
                    old = previous[-1] / relative / name if previous else None
                    if old and old.is_file() and old.stat().st_size == before.st_size and old.stat().st_mtime_ns == before.st_mtime_ns:
                        os.link(old, out)
                    else:
                        capacity(before.st_size)
                        shutil.copy2(src, out)
                    if out.stat().st_size != before.st_size or src.stat().st_mtime_ns != before.st_mtime_ns:
                        raise RuntimeError('Media changed during snapshot, retry')
                    count += 1
        (tmp / 'complete').write_text(str(count))
        tmp.rename(target)
        # Preserve one recovery point per UTC day plus the newest deployment.
        kept = set()
        for item in reversed(previous + [target]):
            day = item.name[:8]
            if day in kept or len(kept) >= 7:
                shutil.rmtree(item)
            else:
                kept.add(day)
        print('Backup verified: SQLite quick_check OK, media files:', count)
        if not volume:
            print('Database only. No dedicated media backup volume mounted.')
    finally:
        if tmp.exists():
            shutil.rmtree(tmp)


if __name__ == '__main__':
    root = Path.cwd().resolve()
    snapshot(root)
    volume = Path('/mnt/kotha-backups')
    if volume.is_mount() and volume.stat().st_dev != root.stat().st_dev:
        snapshot(root, volume)
    elif volume.exists():
        raise RuntimeError('Backup mount unavailable or shares root disk')
