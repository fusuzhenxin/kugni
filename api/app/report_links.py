"""Public provider links, without leaking a test endpoint or credentials."""
from urllib.parse import urlsplit

from .models import Record


def report_station(db, report):
    station = db.get(Record, report.station_id) if report.station_id else None
    if not station or station.module != 'stations' or station.status != '已收录':
        return None
    url = station.data.get('domain', '')
    if not isinstance(url, str) or any(ord(char) < 33 for char in url):
        return None
    try:
        parsed = urlsplit(url)
        if parsed.scheme not in ['http', 'https'] or not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
            return None
    except ValueError:
        return None
    return {'id': station.id, 'name': station.name, 'url': url}
