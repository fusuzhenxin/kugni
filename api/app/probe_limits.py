"""Shared per-request budgets for queued model tests (not browser requests)."""
DEFAULT_TIMEOUT = 3600
MAX_TIMEOUT = 7200
POLL_SECONDS = 1
PROGRESS_SECONDS = 5


class ProbeCancelled(ValueError):
    pass


def failure_details(exc):
    """Only persist our own timing fields, never provider error bodies."""
    return {key: getattr(exc, key) for key in ['phase', 'elapsedMs', 'timeoutSeconds', 'receivedChars']
            if hasattr(exc, key)}
