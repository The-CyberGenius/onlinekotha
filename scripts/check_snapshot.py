"""Exercise backups on disposable data, including a WAL and a media change."""
import sqlite3
import tempfile
import time
from pathlib import Path
from snapshot import snapshot

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    (root / 'data').mkdir()
    (root / 'src').mkdir()
    db = sqlite3.connect(root / 'data/kotha.db')
    db.execute('PRAGMA journal_mode=WAL')
    db.execute('CREATE TABLE users(id INTEGER)')
    db.execute('INSERT INTO users VALUES(42)')
    db.commit()
    media = root / 'src/sample.txt'
    media.write_text('hello')
    snapshot(root)
    assert next((root / 'backups/snapshots').iterdir()).joinpath('kotha.db').exists()
    volume = root / 'external'
    snapshot(root, volume)
    base = volume / 'onlinekotha-snapshots'
    first = next(base.iterdir())
    assert (first / 'src/sample.txt').read_text() == 'hello'
    restored = sqlite3.connect(first / 'kotha.db')
    assert restored.execute('SELECT id FROM users').fetchone() == (42,)
    restored.close()
    time.sleep(1.1)
    (root / 'data/dm_uploads').mkdir()
    (root / 'data/dm_uploads/new').write_bytes(b'file')
    snapshot(root, volume)
    latest = max(base.iterdir())
    assert (latest / 'data/dm_uploads/new').read_bytes() == b'file'
    assert not media.samefile(latest / 'src/sample.txt')
    db.close()
