"""database.py - one real connection to the LibreNMS database, parameterised queries only.

Uses PyMySQL (pure Python; Debian/Ubuntu package `python3-pymysql`, otherwise `pip install PyMySQL`), which talks to
MariaDB and MySQL. The session is read-only: the engine never changes LibreNMS through this connection. The one
exception is the separate `desk-map` command (outputs/librenms_map.py), which opens a writable session to rebuild its
own custom map, in one transaction (`writable=True`, `transaction()`, `execute()`).

Values are passed to the server separately from the SQL text (`%s` placeholders), never pasted into it. Table and
column names cannot be parameters: the query layer takes them only from the declared schema (schema.py).

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import contextlib
import datetime as dt
import decimal
import os
import ssl
import time
from collections.abc import Iterable, Iterator, Sequence
from typing import Any

from .errors import DatabaseUnavailable, QueryError
from .settings import DbSettings

try:
    import pymysql
    import pymysql.cursors
except ImportError:  # reported when a connection is attempted, so that --help and the tests of pure code still work
    pymysql = None

# MariaDB/MySQL error numbers that mean "cannot talk to the database" rather than "this query is wrong"
DEFAULT_SOCKETS = (
    '/run/mysqld/mysqld.sock',
    '/var/run/mysqld/mysqld.sock',
    '/var/lib/mysql/mysql.sock',
    '/tmp/mysql.sock',
)
_UNAVAILABLE = {1040, 1044, 1045, 1049, 1129, 1130, 1203, 1226, 2002, 2003, 2005, 2006, 2012, 2013, 2026, 2055}


def _default_socket() -> str:
    """'localhost' means the local socket for the mysql client and for PHP (LibreNMS), not TCP: same here."""
    for path in DEFAULT_SOCKETS:
        if os.path.exists(path):
            return path
    return ''


def _value(v: Any) -> Any:
    """Plain JSON-friendly Python values: Decimal -> int or float, bytes -> str. datetime is kept (the query layer
    asks the server for Unix seconds when it needs a time)."""
    if isinstance(v, decimal.Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    if isinstance(v, (bytes, bytearray)):
        return bytes(v).decode('utf-8', 'replace')
    return v


def _error(err: Exception, sql: str = '') -> Exception:
    code = err.args[0] if err.args and isinstance(err.args[0], int) else 0
    text = err.args[1] if len(err.args) > 1 else str(err)
    if code in _UNAVAILABLE or isinstance(err, pymysql.err.InterfaceError):
        return DatabaseUnavailable(f'database unavailable ({code}): {text}')
    first_line = ' '.join(sql.split())[:160]
    return QueryError(f'query refused ({code}): {text} -- {first_line}')


class Database:
    """A read-only session on the LibreNMS database.

        with Database(settings) as db:
            rows = db.rows('SELECT device_id, hostname FROM devices WHERE disabled = %s', (0,))

    `session_timestamp` and `time_zone` exist for the regression bench and tests (frozen NOW(), UTC); production
    leaves them unset so that NOW() and the stored LibreNMS times share the server's clock and time zone.
    """

    def __init__(
        self,
        settings: DbSettings,
        *,
        connect_timeout: int = 10,
        read_timeout: int = 120,
        session_timestamp: int | None = None,
        time_zone: str | None = None,
        writable: bool = False,
    ):
        self.settings = settings
        self.writable = writable
        self.connect_timeout = connect_timeout
        self.read_timeout = read_timeout
        self.session_timestamp = session_timestamp
        self.time_zone = time_zone
        self._conn = None
        self.queries = 0  # statistics for the run summary
        self.seconds = 0.0
        self.server_version = ''

    # -- connection ------------------------------------------------------------------------------------------------
    def connect(self) -> Database:
        if self._conn is not None:
            return self
        if pymysql is None:
            raise DatabaseUnavailable(
                'the PyMySQL module is not installed (package python3-pymysql, or pip install PyMySQL)'
            )
        s = self.settings
        kw = dict(
            user=s.username,
            password=s.password,
            database=s.database,
            charset='utf8mb4',
            autocommit=True,
            connect_timeout=self.connect_timeout,
            read_timeout=self.read_timeout,
            write_timeout=self.read_timeout,
            cursorclass=pymysql.cursors.DictCursor,
        )
        socket = s.socket or (_default_socket() if s.host == 'localhost' else '')
        if socket:
            kw['unix_socket'] = socket
        else:
            kw.update(host=s.host, port=s.port)
        try:
            self._conn = self._open(kw)
        except pymysql.MySQLError as err:
            raise _error(err) from err
        except OSError as err:  # socket file missing, DNS failure of the host name...
            raise DatabaseUnavailable(f'database unavailable: {err}') from err
        session = [] if self.writable else ['SET SESSION TRANSACTION READ ONLY']
        # lists of addresses (GROUP_CONCAT) are cut at 1024 characters by default on MySQL
        session.append('SET SESSION group_concat_max_len = 1048576')
        if self.time_zone:
            session.append('SET SESSION time_zone = %s')
        if self.session_timestamp is not None:
            session.append('SET SESSION timestamp = %s')
        params = iter([self.time_zone, self.session_timestamp])
        for statement in session:
            self._execute(statement, (next(params),) if '%s' in statement else ())
        self.server_version = str(self.scalar('SELECT VERSION()') or '')
        return self

    @staticmethod
    def _open(kw: dict[str, Any]):
        """MySQL 8 accounts (caching_sha2_password): over plain TCP, PyMySQL can only send the password with the
        optional `cryptography` package, which the Debian/Ubuntu package does not bring. An encrypted connection does
        not need it, and MySQL has a certificate of its own from the start. It is not verified (self-signed): no less
        safe than the public key PyMySQL would otherwise accept from the server without verifying it either."""
        try:
            return pymysql.connect(**kw)
        except RuntimeError as err:
            if 'cryptography' not in str(err):
                raise
        context = ssl.create_default_context()
        context.check_hostname = False
        context.verify_mode = ssl.CERT_NONE
        try:
            return pymysql.connect(**kw, ssl=context)
        except RuntimeError as err:
            raise DatabaseUnavailable(
                'this MySQL account needs an encrypted connection, or the package python3-cryptography'
            ) from err

    def close(self) -> None:
        if self._conn is not None:
            try:
                self._conn.close()
            except pymysql.MySQLError:
                pass  # closing a dead connection: nothing left to release
            self._conn = None

    def __enter__(self) -> Database:
        return self.connect()

    def __exit__(self, *exc) -> None:
        self.close()

    # -- queries ---------------------------------------------------------------------------------------------------
    def _execute(self, sql: str, params: Sequence[Any] | dict = (), *, last_id: bool = False):
        if self._conn is None:
            self.connect()
        start = time.monotonic()
        try:
            with self._conn.cursor() as cur:
                cur.execute(sql, params or None)
                result = cur.lastrowid if last_id else cur.fetchall()
        except pymysql.MySQLError as err:
            raise _error(err, sql) from err
        finally:
            self.queries += 1
            self.seconds += time.monotonic() - start
        return result

    def execute(self, sql: str, params: Sequence[Any] | dict = ()) -> int:
        """A change (writable session only): returns the id of the inserted row, 0 when there is none."""
        if not self.writable:
            raise QueryError('this session is read-only')
        return int(self._execute(sql, params, last_id=True) or 0)

    @contextlib.contextmanager
    def transaction(self) -> Iterator[Database]:
        """All the changes of the block, or none of them (rollback when the block raises)."""
        if not self.writable:
            raise QueryError('this session is read-only')
        self._execute('START TRANSACTION')
        done = False
        try:
            yield self
            self._execute('COMMIT')
            done = True
        finally:
            if not done and self._conn is not None:
                try:
                    self._execute('ROLLBACK')
                except DatabaseUnavailable:
                    pass  # the server drops an unfinished transaction with the connection

    def rows(self, sql: str, params: Sequence[Any] | dict = ()) -> list[dict[str, Any]]:
        """All rows as dicts (column label -> value)."""
        return [{k: _value(v) for k, v in r.items()} for r in self._execute(sql, params)]

    def column(self, sql: str, params: Sequence[Any] | dict = ()) -> list[Any]:
        """First column of every row."""
        return [_value(next(iter(r.values()))) for r in self._execute(sql, params)]

    def scalar(self, sql: str, params: Sequence[Any] | dict = ()) -> Any:
        """First column of the first row, None when there is no row."""
        r = self._execute(sql, params)
        return _value(next(iter(r[0].values()))) if r else None


def placeholders(values: Iterable[Any]) -> str:
    """'%s, %s, %s' for an IN (...) list; the caller passes the values as parameters. Never empty: callers check first."""
    n = len(list(values))
    if not n:
        raise ValueError('empty IN list')
    return ', '.join(['%s'] * n)


def unix(value: Any) -> int | None:
    """Unix seconds from what the server returned for UNIX_TIMESTAMP(...) (int, float or None)."""
    if value is None or value == '':
        return None
    if isinstance(value, dt.datetime):  # a naive datetime has no time zone: converting it here would guess one
        raise TypeError('ask the server for UNIX_TIMESTAMP(...) instead of converting a datetime')
    return int(float(value))
