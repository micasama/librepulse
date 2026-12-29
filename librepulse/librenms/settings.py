"""settings.py - where and how to reach the LibreNMS database.

The connection settings come from the `.env` file of LibreNMS (DB_HOST, DB_PORT, DB_SOCKET, DB_DATABASE, DB_USERNAME,
DB_PASSWORD), as LibreNMS itself uses them. An optional account file (same KEY=VALUE format) may replace the user name
and password with a read-only account created for this software; it is used only when it gives both.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import os

from .errors import ConfigurationError

DEFAULT_LIBRENMS_DIR = '/opt/librenms'


@dataclasses.dataclass(frozen=True)
class DbSettings:
    host: str = 'localhost'
    port: int = 3306
    socket: str = ''
    database: str = 'librenms'
    username: str = 'librenms'
    password: str = dataclasses.field(default='', repr=False)  # never printed
    source: str = ''  # file(s) the settings were read from

    def describe(self) -> str:
        """Where the connection goes, without the password: safe for logs and the interface."""
        where = self.socket or f'{self.host}:{self.port}'
        return f'{self.username}@{where}/{self.database}'


def read_key_values(path: str) -> dict[str, str]:
    """KEY=VALUE lines of a dotenv-style file; comments and blank lines ignored, surrounding quotes removed."""
    values = {}
    with open(path, encoding='utf-8', errors='replace') as f:  # an accent in a comment never stops the engine
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, value = line.split('=', 1)
            key = key.strip()
            if key.startswith('export '):
                key = key[7:].strip()
            value = value.strip()
            if len(value) >= 2 and value[0] == value[-1] and value[0] in '"\'':
                value = value[1:-1]
            values[key] = value
    return values


def load(librenms_dir: str | None = None, account_file: str | None = None) -> DbSettings:
    """Settings from `<librenms_dir>/.env`, then the read-only account of `account_file` if it gives both user and password."""
    librenms_dir = librenms_dir or os.environ.get('LIBRENMS_DIR') or DEFAULT_LIBRENMS_DIR
    env_path = os.path.join(librenms_dir, '.env')
    try:
        env = read_key_values(env_path)
    except OSError as err:
        raise ConfigurationError(f'cannot read the LibreNMS settings {env_path}: {err.strerror}') from err
    sources = [env_path]
    if account_file:
        try:
            account = read_key_values(account_file)
        except FileNotFoundError:
            account = {}
        except OSError as err:
            raise ConfigurationError(f'cannot read the database account file {account_file}: {err.strerror}') from err
        if account.get('DB_USERNAME') and account.get('DB_PASSWORD'):
            env.update(DB_USERNAME=account['DB_USERNAME'], DB_PASSWORD=account['DB_PASSWORD'])
            sources.append(account_file)
    try:
        port = int(env.get('DB_PORT') or 3306)
    except ValueError as err:
        raise ConfigurationError(f'DB_PORT is not a number in {env_path}') from err
    return DbSettings(
        host=env.get('DB_HOST') or 'localhost',
        port=port,
        socket=env.get('DB_SOCKET') or '',
        database=env.get('DB_DATABASE') or 'librenms',
        username=env.get('DB_USERNAME') or 'librenms',
        password=env.get('DB_PASSWORD') or '',
        source=' + '.join(sources),
    )
