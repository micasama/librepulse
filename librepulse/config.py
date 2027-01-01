"""config.py - settings of the collection engine (what is specific to one organisation lives here, never in the code).

The file has one `KEY = VALUE` per line; `#` starts a comment. Repeated keys (ENTITY, NAMING_PATTERN, VENDOR_TYPE)
add one item each. Every key is optional.

    ORGANISATION = Example Organisation            name shown by the interface
    ENTITY = HQ ; ^sw-hq ; Headquarters ; offices  groups of switches: id ; regex on the switch name ; full name ; icon
                                                   (configuration order; a last group catches the remaining switches)
    NAMING_PATTERN = pc-#### : workstation         host name shape (digits as #) -> device type
    VENDOR_TYPE = Acme Imaging : printer           vendor (word match) -> device type, added to the sure vendors
    WATCH_KEYWORDS = uplink|core|server            regex on port descriptions: an outage there deserves an alert
    END_DEVICE_NEIGHBOURS = sep|axis               regex on LLDP/CDP names of end devices (not network devices)
    POE = yes                                      read PoE and combo port media by SNMP (through `lnms snmp:walk`)
    POE_MINUTES = 15                               at most one SNMP reading per this many minutes
    PROGRAMS = yes                                 read the services, processes and software of the servers by SNMP (through
                                                   `lnms snmp:walk`), to watch those chosen in the interface
    PAGE_COUNTERS = yes                            read the page counters of the printers by SNMP, once an hour (through
                                                   `lnms snmp:walk`), for their page and the report of the copies
    BROADCAST_STORM = 1000                         broadcast packets per second received by a port that make a storm
                                                   (loop); at least 100
    LOOP_WATCH = yes                               while a loop lasts, read the broadcast of the ports it goes through every
                                                   15 seconds by SNMP (through `lnms snmp:get`)
    UNUSED_DAYS = 30                               a port down for this long is listed as unused

Where things are on the server (written by install.sh; the defaults below are those of a standard installation):

    LIBRENMS_DIR = /opt/librenms                   LibreNMS folder (.env, lnms)
    ACCOUNT_FILE = /etc/librepulse/db-account.env database account of this software (DB_USERNAME, DB_PASSWORD)
    DATA_DIR = /var/lib/librepulse/data           documents of the data contract, read by the interface
    STATE_DIR = /var/lib/librepulse/state         private memory of the engine and of the server tasks
    USERS_DIR = /var/lib/librepulse/users         dashboards of each LibreNMS user (api.php), one file per account
    REQUESTS_DIR = /var/lib/librepulse/requests   requests left by the interface (api.php), done by `tasks`
    ROOT_DIR = /var/lib/librepulse/root           written by root only: history of the service restarts,
                                                   end of the system logs asked by an administrator, updates
    BACKUP_DIR = /var/lib/librepulse/backups      daily backups
    BACKUP_DAYS = 7                                backups kept
    RESTART_SERVICES = yes                         administrators may restart a stopped service from the interface
    SYSTEM_LOGS = yes                              administrators may read the end of the system logs (web server, PHP,
                                                   database, cron, journal) from the interface
    SELF_UPDATE = yes                              administrators may update LibrePulse from the interface
    DESK_MAP = no                                  draws the "desk switches" map in LibreNMS every Monday (the only
                                                   thing ever written there; install.sh --desk-map gives the rights)
    NEWS = yes                                     reads the public security alerts and technology news every hour
                                                   (CERT-FR, CISA, NVD, RSS); no: the server never asks the Internet
    NEWS_PROXY = http://proxy.example:3128         proxy of these readings, instead of the one set in the interface
    CERTIFICATE_URL = https://librenms.example     HTTPS address whose certificate is checked (empty: APP_URL of
                                                   LibreNMS when it starts with https://)

A bad line is skipped and recorded as an anomaly (`config.invalid`); the rest of the file still applies.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
import os
import re

from .analysis.loops import DEFAULT_THRESHOLD
from .analysis.recognition import DEVICE_TYPES, valid_shape, vendor_word_pattern
from .anomalies import AnomalyLog

DEFAULT_WATCH_KEYWORDS = (
    r'interco|liaison|uplink|trunk|c(?:oe|œ)ur|backbone|fibre|serveur|srv|esx|vmware|baie|stockage|san\b|'
    r'nas\b|firewall|pare-feu|routeur|box|onduleur|borne|wifi|wi-fi|camera|caméra|video|vidéo'
)
DEFAULT_END_DEVICE_NEIGHBOURS = r'mitel|axis|snc-|sep|linux'
DEFAULT_ORGANISATION = 'LibrePulse'
DEFAULT_PATHS = dict(
    LIBRENMS_DIR='/opt/librenms',
    ACCOUNT_FILE='/etc/librepulse/db-account.env',
    DATA_DIR='/var/lib/librepulse/data',
    STATE_DIR='/var/lib/librepulse/state',
    USERS_DIR='/var/lib/librepulse/users',
    REQUESTS_DIR='/var/lib/librepulse/requests',
    ROOT_DIR='/var/lib/librepulse/root',
    BACKUP_DIR='/var/lib/librepulse/backups',
)


@dataclasses.dataclass(frozen=True)
class Entity:
    id: str
    pattern: re.Pattern
    full_name: str
    icon: str


@dataclasses.dataclass
class EngineConfig:
    organisation: str = DEFAULT_ORGANISATION
    entities: list[Entity] = dataclasses.field(default_factory=list)
    naming_patterns: dict[str, str] = dataclasses.field(default_factory=dict)  # shape -> device type
    vendor_types: list[tuple[str, re.Pattern]] = dataclasses.field(default_factory=list)
    watch_keywords: re.Pattern = dataclasses.field(default_factory=lambda: re.compile(DEFAULT_WATCH_KEYWORDS, re.I))
    end_device_neighbours: re.Pattern = dataclasses.field(
        default_factory=lambda: re.compile('^(' + DEFAULT_END_DEVICE_NEIGHBOURS + ')', re.I)
    )
    poe: bool = True
    poe_minutes: int = 15
    programs: bool = True
    page_counters: bool = True
    unused_days: int = 30
    broadcast_storm: int = DEFAULT_THRESHOLD  # unless « Paramètres > Seuils d'alerte » says otherwise
    loop_watch: bool = True
    paths: dict[str, str] = dataclasses.field(default_factory=lambda: dict(DEFAULT_PATHS))
    backup_days: int = 7
    restart_services: bool = True
    system_logs: bool = True
    self_update: bool = True
    desk_map: bool = False
    news: bool = True
    news_proxy: str = ''
    certificate_url: str = ''

    def __post_init__(self):
        if not self.entities:
            self.entities = complete_entities([])

    def entity_of(self, switch_name: str) -> Entity:
        """First entity whose pattern matches the switch name (the last one catches everything)."""
        return next(e for e in self.entities if e.pattern.search(switch_name or ''))


def complete_entities(entities: list[Entity]) -> list[Entity]:
    """Adds a catch-all group when the last configured one does not take every switch."""
    if entities and entities[-1].pattern.pattern == '.':
        return entities
    if not entities:
        return [Entity('Network', re.compile('.'), 'All switches', 'site')]
    return entities + [Entity('Others', re.compile('.'), 'Other switches', 'site')]


def _bool(value: str) -> bool | None:
    v = value.strip().lower()
    if v in ('yes', 'true', '1', 'on'):
        return True
    if v in ('no', 'false', '0', 'off'):
        return False
    return None


def parse(text: str, log: AnomalyLog, source: str = 'configuration') -> EngineConfig:
    """EngineConfig from the text of the file. Pure: no file access."""
    conf = EngineConfig()
    entities: list[Entity] = []

    def bad(lineno: int, key: str, why: str) -> None:
        log.warning(
            'config.invalid',
            f'{source} line {lineno}: {key}: {why}; line ignored',
            source='config',
            subject=f'{source}:{lineno}',
        )

    for lineno, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        if '=' not in line:
            bad(lineno, line[:30], 'expected KEY = VALUE')
            continue
        key, value = (x.strip() for x in line.split('=', 1))
        key = key.upper()
        if key == 'ORGANISATION':
            conf.organisation = value or DEFAULT_ORGANISATION
        elif key == 'ENTITY':
            parts = [x.strip() for x in value.split(';')]
            if len(parts) < 2 or not parts[0]:
                bad(lineno, key, 'expected id ; regex ; full name ; icon')
                continue
            try:
                rx = re.compile(parts[1] or '.', re.I)
            except re.error as err:
                bad(lineno, key, f'invalid regex ({err})')
                continue
            entities.append(
                Entity(
                    parts[0],
                    rx,
                    parts[2] if len(parts) > 2 and parts[2] else parts[0],
                    parts[3] if len(parts) > 3 and parts[3] else 'site',
                )
            )
        elif key == 'NAMING_PATTERN':
            shape, _, dtype = value.rpartition(':')
            shape, dtype = shape.strip().lower(), dtype.strip()
            if dtype not in DEVICE_TYPES or not valid_shape(shape):
                bad(lineno, key, 'expected "shape : device type" with a known type')
                continue
            conf.naming_patterns[shape] = dtype
        elif key == 'VENDOR_TYPE':
            vendor, _, dtype = value.rpartition(':')
            vendor, dtype = vendor.strip(), dtype.strip()
            if dtype not in DEVICE_TYPES or not 2 <= len(vendor) <= 60:
                bad(lineno, key, 'expected "vendor : device type" with a known type')
                continue
            conf.vendor_types.append((dtype, vendor_word_pattern(vendor)))
        elif key in ('WATCH_KEYWORDS', 'END_DEVICE_NEIGHBOURS'):
            if not value:
                continue
            try:
                rx = re.compile(value if key == 'WATCH_KEYWORDS' else '^(' + value + ')', re.I)
            except re.error as err:
                bad(lineno, key, f'invalid regex ({err})')
                continue
            if key == 'WATCH_KEYWORDS':
                conf.watch_keywords = rx
            else:
                conf.end_device_neighbours = rx
        elif key in DEFAULT_PATHS:
            if not value.startswith('/') or '\x00' in value:
                bad(lineno, key, 'expected an absolute path')
                continue
            conf.paths[key] = value.rstrip('/') or '/'
        elif key == 'CERTIFICATE_URL':
            if value and not re.fullmatch(r'https://[A-Za-z0-9.\-\[\]:]+(/\S*)?', value):
                bad(lineno, key, 'expected an https:// address')
                continue
            conf.certificate_url = value
        elif key == 'NEWS_PROXY':
            if value and not re.fullmatch(r'http://[^\s/]+/?', value):
                bad(lineno, key, 'expected http://host:port')
                continue
            conf.news_proxy = value
        elif key in (
            'POE',
            'PROGRAMS',
            'PAGE_COUNTERS',
            'LOOP_WATCH',
            'RESTART_SERVICES',
            'SYSTEM_LOGS',
            'SELF_UPDATE',
            'DESK_MAP',
            'NEWS',
        ):
            b = _bool(value)
            if b is None:
                bad(lineno, key, 'expected yes or no')
                continue
            setattr(conf, key.lower(), b)
        elif key in ('POE_MINUTES', 'UNUSED_DAYS', 'BACKUP_DAYS', 'BROADCAST_STORM'):
            try:
                n = int(value)
            except ValueError:
                bad(lineno, key, 'expected a whole number')
                continue
            if key == 'POE_MINUTES':
                conf.poe_minutes = max(5, n)
            elif key == 'BROADCAST_STORM':
                conf.broadcast_storm = max(100, n)
            elif key == 'BACKUP_DAYS':
                conf.backup_days = min(365, max(1, n))
            else:
                conf.unused_days = max(1, n)
        else:
            bad(lineno, key, 'unknown key')
    conf.entities = complete_entities(entities)
    return conf


def load(path: str | None, log: AnomalyLog) -> EngineConfig:
    """EngineConfig from a file; defaults (and an anomaly) when the file cannot be read."""
    if not path:
        return EngineConfig()
    try:
        with open(path, 'rb') as f:
            raw = f.read()
    except OSError as err:
        log.error(
            'config.unreadable',
            f'cannot read {path}: {err.strerror}; default settings used',
            source='config',
            subject=path,
        )
        return EngineConfig()
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:  # saved by an old Windows editor: only its accents differ
        text = raw.decode('cp1252', 'replace')
        log.warning(
            'config.encoding',
            f'{path} is not saved as UTF-8: read as Windows-1252, check its accents',
            source='config',
            subject=path,
        )
    return parse(text, log, source=os.path.basename(path))
