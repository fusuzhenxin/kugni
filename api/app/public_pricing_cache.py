"""Bounded serialized snapshots prevent concurrent full-price rebuilds."""
import json
from threading import Lock
from time import monotonic

from fastapi import Response


class PricingSnapshotCache:
    def __init__(self, ttl=30, clock=monotonic):
        self.ttl = ttl
        self.clock = clock
        self.lock = Lock()
        self.entries = {}

    def response(self, summary, build):
        # Bound model variants as well as legacy full/summary snapshots.
        key = summary if isinstance(summary, tuple) else bool(summary)
        with self.lock:
            cached = self.entries.get(key)
            if cached is None or cached[0] <= self.clock():
                body = json.dumps(build(), ensure_ascii=False, allow_nan=False,
                                  separators=(',', ':')).encode('utf-8')
                if len(body) <= 8_000_000:
                    self.entries[key] = (self.clock() + self.ttl, body)
                    while len(self.entries) > 24 or sum(len(v[1]) for v in self.entries.values()) > 12_000_000:
                        self.entries.pop(next(iter(self.entries)))
                else:
                    self.entries.pop(key, None)
            else:
                body = cached[1]
        return Response(body, media_type='application/json',
                        headers={'Cache-Control': 'public, max-age=0, must-revalidate'})

    def clear(self):
        with self.lock:
            self.entries.clear()


pricing_snapshots = PricingSnapshotCache()
