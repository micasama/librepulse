"""sitecustomize.py - regression bench - freezes the wall clock of the program under test (BENCH_NOW, Unix seconds).

Put on PYTHONPATH by run_legacy.py only. time.time(), datetime.now()/today()/utcnow() and date.today() return the bench
instant; monotonic clocks and sleeps are untouched (timeouts and thread pools keep working).
micasama - GPL-3.0-or-later
"""
import datetime as _dt
import os as _os
import time as _time

_NOW = float(_os.environ['BENCH_NOW'])
_time.time = lambda: _NOW
_time.time_ns = lambda: int(_NOW * 1_000_000_000)


class _DateTime(_dt.datetime):
    @classmethod
    def now(cls, tz=None):
        return cls.fromtimestamp(_NOW, tz)

    @classmethod
    def today(cls):
        return cls.fromtimestamp(_NOW)

    @classmethod
    def utcnow(cls):
        return cls.fromtimestamp(_NOW, _dt.timezone.utc).replace(tzinfo=None)


class _Date(_dt.date):
    @classmethod
    def today(cls):
        return cls.fromtimestamp(_NOW)


_dt.datetime = _DateTime
_dt.date = _Date
