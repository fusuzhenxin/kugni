"""Package the current working code, including new files, without local secrets/runtime."""
import argparse
import hashlib
import io
import json
import subprocess
import tarfile
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[1]
EXCLUDED = {'.git', '.runtime', '.next', 'node_modules', '.venv', '__pycache__', '.pytest_cache', 'storage', 'verification', 'test-results', 'playwright-report'}
PREFIXES = {'api', 'web', 'shared', 'scripts', 'docs'}
FILES = {'compose.yaml', '.dockerignore', 'README.md'}


def allowed(name):
    path = PurePosixPath(name)
    return (not path.is_absolute() and '..' not in path.parts and not set(path.parts) & EXCLUDED
            and not path.name.startswith('.env') and path.name not in ['production.env', 'LOCAL-ACCESS.md']
            and not path.name.endswith(('.db', '.sqlite', '.sqlite3', '.pyc', '.log', '.tsbuildinfo'))
            and (path.parts[0] in PREFIXES or name in FILES))


def package(output):
    output = Path(output)
    if output.exists(): raise ValueError('Release already exists; preserved.')
    names = subprocess.check_output(['git', 'ls-files', '--cached', '--others', '--exclude-standard', '-z'], cwd=ROOT).decode().split('\0')
    selected = sorted({name for name in names if name and allowed(name) and (ROOT / name).is_file() and not (ROOT / name).is_symlink()})
    if not selected: raise ValueError('No application source files found.')
    manifest = {'createdAt': datetime.now(UTC).isoformat(), 'files': []}
    output.parent.mkdir(parents=True, exist_ok=True)
    with tarfile.open(output, 'w:gz') as archive:
        for name in selected:
            data = (ROOT / name).read_bytes()
            entry = tarfile.TarInfo(name)
            entry.size, entry.mode = len(data), 0o755 if name.endswith('.sh') else 0o644
            archive.addfile(entry, io.BytesIO(data))
            manifest['files'].append({'path': name, 'sha256': hashlib.sha256(data).hexdigest()})
        data = json.dumps(manifest, ensure_ascii=False, indent=2).encode()
        entry = tarfile.TarInfo('RELEASE-MANIFEST.json'); entry.size = len(data); entry.mode = 0o644
        archive.addfile(entry, io.BytesIO(data))
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix(output.suffix + '.sha256').write_text(digest + '\n', encoding='ascii')
    print(json.dumps({'files': len(selected), 'bytes': output.stat().st_size, 'sha256': digest}))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(); parser.add_argument('output', type=Path)
    package(parser.parse_args().output)
