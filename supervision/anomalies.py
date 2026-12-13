"""anomalies.py - visible anomalies instead of swallowed errors.

Every problem met during a run (database unreachable, missing column, unreadable SNMP answer, corrupt memory file...)
is recorded here with a stable code, a severity and its context, then written to the run's output
(`anomalies` document of the data contract). Nothing is hidden: code catches only the exceptions it expects and turns
them into an anomaly; anything unexpected stops the run with a traceback.

micasama - GPL-3.0-or-later
"""
from __future__ import annotations

import dataclasses
import enum
import sys
import time
from typing import Any, Iterable


class Severity(str, enum.Enum):
    """How much an anomaly affects the result.

    info      worth knowing, nothing is missing
    warning   one value or one item is missing or uncertain; the rest is complete
    error     a whole feature or device is missing from the result
    fatal     the run cannot produce a usable result
    """
    INFO = 'info'
    WARNING = 'warning'
    ERROR = 'error'
    FATAL = 'fatal'

    @property
    def rank(self) -> int:
        return ('info', 'warning', 'error', 'fatal').index(self.value)


@dataclasses.dataclass
class Anomaly:
    code: str                          # stable identifier, e.g. 'db.unreachable', 'schema.column_missing'
    severity: Severity
    message: str                       # English, one line, for logs; the interface translates `code`
    source: str = ''                   # component: 'librenms.db', 'librenms.schema', 'snmp', 'memory'...
    device_id: int | None = None
    subject: str = ''                  # what the anomaly is about: table.column, port name, file name...
    count: int = 1                     # identical anomalies are merged
    first_seen: int = 0                # Unix seconds
    last_seen: int = 0

    def key(self) -> tuple:
        return self.code, self.source, self.device_id, self.subject

    def to_dict(self) -> dict[str, Any]:
        d = dataclasses.asdict(self)
        d['severity'] = self.severity.value
        return d


class AnomalyLog:
    """Collects the anomalies of one run. Identical anomalies (same code, source, device and subject) are merged and counted."""

    def __init__(self, echo: bool = False, clock=time.time):
        self._items: dict[tuple, Anomaly] = {}
        self._echo = echo
        self._clock = clock

    def add(self, code: str, severity: Severity | str, message: str, *, source: str = '', device_id: int | None = None,
            subject: str = '') -> Anomaly:
        severity = Severity(severity)
        now = int(self._clock())
        new = Anomaly(code, severity, message, source, device_id, subject, 1, now, now)
        old = self._items.get(new.key())
        if old:
            old.count += 1
            old.last_seen = now
            old.message = message
            if severity.rank > old.severity.rank:
                old.severity = severity
            return old
        self._items[new.key()] = new
        if self._echo:
            where = f' [device {device_id}]' if device_id is not None else ''
            print(f'{severity.value.upper()} {code}{where}: {message}', file=sys.stderr)
        return new

    def info(self, code: str, message: str, **kw) -> Anomaly:
        return self.add(code, Severity.INFO, message, **kw)

    def warning(self, code: str, message: str, **kw) -> Anomaly:
        return self.add(code, Severity.WARNING, message, **kw)

    def error(self, code: str, message: str, **kw) -> Anomaly:
        return self.add(code, Severity.ERROR, message, **kw)

    def fatal(self, code: str, message: str, **kw) -> Anomaly:
        return self.add(code, Severity.FATAL, message, **kw)

    def extend(self, items: Iterable[Anomaly]) -> None:
        for a in items:
            for _ in range(a.count):
                self.add(a.code, a.severity, a.message, source=a.source, device_id=a.device_id, subject=a.subject)

    def __iter__(self):
        return iter(sorted(self._items.values(), key=lambda a: (-a.severity.rank, a.code, a.device_id or 0, a.subject)))

    def __len__(self) -> int:
        return len(self._items)

    def worst(self) -> Severity | None:
        return max((a.severity for a in self._items.values()), key=lambda s: s.rank, default=None)

    def to_list(self) -> list[dict[str, Any]]:
        return [a.to_dict() for a in self]
