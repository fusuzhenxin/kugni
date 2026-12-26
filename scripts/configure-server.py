"""Generate private configuration; never print credentials or overwrite existing files."""
import argparse
import os
import secrets
from pathlib import Path
from urllib.parse import urlsplit
import ipaddress

from cryptography.fernet import Fernet
from dotenv import dotenv_values


def generate(output, source=None, preview_origin=''):
    output = Path(output)
    if output.exists(): raise SystemExit('Deployment configuration already exists; preserved.')
    original = dotenv_values(source) if source else {}
    key = original.get('ENCRYPTION_KEY') or Fernet.generate_key().decode()
    Fernet(key.encode())
    if preview_origin:
        parsed = urlsplit(preview_origin)
        if parsed.scheme != 'http' or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
            raise SystemExit('Preview origin must be an HTTP IP origin without a path.')
        ipaddress.ip_address(parsed.hostname)
    values = {
        'POSTGRES_PASSWORD': secrets.token_urlsafe(32), 'SECRET_KEY': secrets.token_urlsafe(48),
        'ENCRYPTION_KEY': key, 'REVALIDATE_SECRET': secrets.token_urlsafe(48),
        'BOOTSTRAP_EMAIL': original.get('BOOTSTRAP_EMAIL') or 'admin@kugni.com',
        'BOOTSTRAP_PASSWORD': 'Kg!' + secrets.token_urlsafe(24),
        'ENVIRONMENT': 'preview' if preview_origin else 'production',
        'BROWSER_ORIGIN': preview_origin or 'https://www.kugni.com',
        'COOKIE_SECURE': 'false' if preview_origin else 'true',
        'STORAGE_PATH': '/opt/kugni/shared/storage', 'WEB_PORT': '3001',
        'GEOIP_DATABASE': '/srv/storage/geoip/GeoLite2-City.mmdb',
        'DEPLOYMENT_IMPORT': '/srv/storage/import/business.jsonl.gz' if source else '',
    }
    for name in ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM']:
        if original.get(name): values[name] = original[name]
    if any('\n' in value or '\r' in value for value in values.values()): raise ValueError('Configuration values must be single-line.')
    output.parent.mkdir(parents=True, exist_ok=True)
    descriptor = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'w', encoding='utf-8', newline='\n') as stream:
        for name, value in values.items():
            stream.write(name + "='" + value.replace('\\', '\\\\').replace("'", "\\'") + "'\n")
    print('Private deployment configuration created. No secrets were printed.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', default=str(Path(__file__).resolve().parents[1] / 'production.env'))
    parser.add_argument('--source-env', type=Path)
    parser.add_argument('--preview-origin', default='')
    args = parser.parse_args()
    generate(args.output, args.source_env, args.preview_origin)
