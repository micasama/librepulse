"""errors.py - the only exceptions the LibreNMS access layer raises.

Callers catch `LibreNMSError` (or a subclass) and record an anomaly; they never need a bare `except Exception`.

micasama - GPL-3.0-or-later
"""


class LibreNMSError(Exception):
    """Base class: anything that prevents reading LibreNMS."""

    code = 'librenms.error'


class ConfigurationError(LibreNMSError):
    """Connection settings missing or unreadable (.env of LibreNMS, account file)."""

    code = 'librenms.config'


class DatabaseUnavailable(LibreNMSError):
    """Server unreachable, access denied, unknown database, connection lost or timed out."""

    code = 'db.unavailable'


class QueryError(LibreNMSError):
    """The server refused a query (unknown table or column, syntax, rights)."""

    code = 'db.query'


class SchemaError(LibreNMSError):
    """The database lacks something the software cannot work without (see schema.check())."""

    code = 'schema.blocking'
