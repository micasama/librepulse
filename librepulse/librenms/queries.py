"""queries.py - every read of the LibreNMS database, one named method per need.

Rules:
  - values always go as parameters (%s), never into the SQL text;
  - table and column names come only from the declaration of schema.py (`identifier`, `_columns`);
  - a feature that the schema check found off returns an empty result: the check has already recorded why;
  - an optional column that is missing reads as None (or is left out of a filter), never as a made-up value;
  - times are returned as Unix seconds computed by the server (UNIX_TIMESTAMP), so that the database's time zone
    applies to the times it stores;
  - rows of a single LibreNMS table keep the LibreNMS column names (documented upstream); computed results use the
    English names given in each docstring.

Errors: DatabaseUnavailable and QueryError (errors.py) go up to the caller, which records an anomaly.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from ..analysis.networks import ipv4
from ..analysis.ports import is_aggregate, is_virtual
from ..anomalies import AnomalyLog
from .database import Database, placeholders, unix
from .errors import SchemaError
from .schema import TABLE_BY_NAME, SchemaReport, check, identifier

PORT_DOWN_MESSAGE = 'ifOperStatus: up -> down'  # event of a real port outage (the port was up before)
TOPOLOGY_MESSAGE = 'STP topology changed'
SPEED_MESSAGE = 'ifSpeed:'
PORT_UP_MESSAGE = 'ifOperStatus: % -> up'
DEVICE_DOWN_MESSAGE = 'status changed to Down'
DEVICE_UP_MESSAGE = 'status changed to Up'
MAC_MAX_AGE_DAYS = 7  # MAC table entries older than this are ignored
MACS_PER_QUERY = 1000

DEVICE_COLUMNS = (
    'device_id',
    'hostname',
    'sysName',
    'display',
    'hardware',
    'os',
    'version',
    'features',
    'serial',
    'uptime',
    'last_polled',
    'status',
    'status_reason',
    'location_id',
    'sysDescr',
    'type',
    'disabled',
    'ignore',
)
PORT_COLUMNS = (
    'port_id',
    'device_id',
    'ifIndex',
    'ifName',
    'ifDescr',
    'ifAlias',
    'ifType',
    'ifSpeed',
    'ifDuplex',
    'ifMtu',
    'ifOperStatus',
    'ifAdminStatus',
    'ifVlan',
    'ifTrunk',
    'ifLastChange',
    'ifPhysAddress',
    'ifInOctets_rate',
    'ifOutOctets_rate',
    'ifInErrors_rate',
    'ifOutErrors_rate',
    'ifInUcastPkts_rate',
    'ifOutUcastPkts_rate',
    'poll_time',
    'disabled',
    'deleted',
)
LINK_COLUMNS = (
    'local_port_id',
    'protocol',
    'remote_hostname',
    'remote_port',
    'remote_platform',
    'remote_version',
    'remote_device_id',
    'remote_port_id',
)
SENSOR_LIMITS = ('sensor_limit', 'sensor_limit_warn', 'sensor_limit_low', 'sensor_limit_low_warn')


def _ids(values: Iterable[Any]) -> list[int]:
    return sorted({int(v) for v in values if v not in (None, '', 0, '0')})


class LibreNMS:
    """Read access to LibreNMS. Build it with `open_librenms()`, which checks the schema first."""

    def __init__(self, db: Database, schema: SchemaReport):
        self.db = db
        self.schema = schema

    # -- helpers -----------------------------------------------------------------------------------------------------
    def _has(self, table: str, *columns: str) -> bool:
        return self.schema.has(table, *columns)

    def _columns(self, table: str, columns: Iterable[str], alias: str = '') -> str:
        """SELECT list: present columns as themselves, missing optional ones as NULL under the same name."""
        prefix = f'{alias}.' if alias else ''
        out = []
        for c in columns:
            ident = identifier(table, c)
            out.append(f'{prefix}{ident}' if self._has(table, c) else f'NULL AS {ident}')
        return ', '.join(out)

    def _switch_filter(self, reachable_only: bool) -> str:
        """Switches followed by the software: type 'network', enabled, not ignored, never a ping-only device
        (without SNMP it has neither ports nor MAC addresses). Only declared column names, no values."""
        sql = "type = 'network' AND disabled = 0"
        if reachable_only:
            sql += ' AND status = 1'
        if self._has('devices', 'ignore'):
            sql += ' AND `ignore` = 0'
        if self._has('devices', 'os'):
            sql += " AND COALESCE(os, '') <> 'ping'"
        return sql

    # -- devices -----------------------------------------------------------------------------------------------------
    def switches(self, reachable_only: bool = False) -> list[dict[str, Any]]:
        """Switches to draw: [{device_id, hardware}] ordered by device_id."""
        return self.db.rows(
            f"SELECT device_id, {self._columns('devices', ['hardware'])} FROM devices "
            f"WHERE {self._switch_filter(reachable_only)} ORDER BY device_id"
        )

    def enabled_device_ids(self, ids: Iterable[Any]) -> list[int]:
        """Those of `ids` that are enabled devices."""
        ids = _ids(ids)
        if not ids:
            return []
        return self.db.column(
            f'SELECT device_id FROM devices WHERE disabled = 0 AND device_id IN ({placeholders(ids)}) '
            'ORDER BY device_id',
            ids,
        )

    def device(self, device_id: int) -> dict[str, Any] | None:
        """One row of `devices` (DEVICE_COLUMNS; missing optional ones are None), last_polled_ts in Unix seconds."""
        extra = (
            ', UNIX_TIMESTAMP(last_polled) AS last_polled_ts'
            if self._has('devices', 'last_polled')
            else ', NULL AS last_polled_ts'
        )
        rows = self.db.rows(
            f"SELECT {self._columns('devices', DEVICE_COLUMNS)}{extra} FROM devices WHERE device_id = %s",
            [int(device_id)],
        )
        if not rows:
            return None
        r = rows[0]
        r['last_polled_ts'] = unix(r['last_polled_ts'])
        return r

    def management_addresses(self) -> dict[int, str]:
        """{device_id: IP address LibreNMS polls} (the hostname when it is an address, else the one it resolved)."""
        extra = 'INET6_NTOA(ip)' if self._has('devices', 'ip') else 'NULL'
        return {
            r['device_id']: r['hostname'] if ipv4(r['hostname'] or '') else (r['ip'] or '')
            for r in self.db.rows(f'SELECT device_id, hostname, {extra} AS ip FROM devices WHERE disabled = 0')
        }

    def device_names(self, ids: Iterable[Any]) -> dict[int, str]:
        """{device_id: sysName} of these devices."""
        ids = _ids(ids)
        if not ids:
            return {}
        return {
            r['device_id']: r['sysName']
            for r in self.db.rows(
                f'SELECT device_id, sysName FROM devices WHERE device_id IN ({placeholders(ids)})', ids
            )
        }

    def location(self, location_id: Any) -> str:
        """Location text of LibreNMS ('' when unknown)."""
        if not location_id or not self._has('locations', 'id', 'location'):
            return ''
        return self.db.scalar('SELECT location FROM locations WHERE id = %s', [int(location_id)]) or ''

    def typed_devices(self) -> list[dict[str, Any]]:
        """Enabled devices that have a LibreNMS type: [{device_id, hostname, type, os}] (recognition context)."""
        return self.db.rows(
            f"SELECT device_id, hostname, type, {self._columns('devices', ['os'])} FROM devices "
            "WHERE disabled = 0 AND type IS NOT NULL AND type <> '' ORDER BY device_id"
        )

    def wireless_controller_ids(self) -> set[int]:
        """Devices LibreNMS attaches access points to (table access_points), whatever the brand."""
        if not self._has('access_points', 'device_id'):
            return set()
        return set(self.db.column('SELECT DISTINCT device_id FROM access_points'))

    def ping_access_points(self) -> list[dict[str, Any]]:
        """Access points monitored by ping only: [{device_id, hostname, sysName, display, status, status_reason}]."""
        if not self._has('devices', 'os'):
            return []
        ignore = ' AND `ignore` = 0' if self._has('devices', 'ignore') else ''
        cols = self._columns('devices', ['device_id', 'hostname', 'sysName', 'display', 'status', 'status_reason'])
        return self.db.rows(
            f"SELECT {cols} FROM devices WHERE type = 'wireless' AND os = 'ping' AND disabled = 0{ignore} "
            'ORDER BY device_id'
        )

    # -- firewalls ---------------------------------------------------------------------------------------------------
    def firewalls(self) -> list[dict[str, Any]]:
        """Devices LibreNMS types as firewalls, any brand, ping-only ones included: rows of `devices` (DEVICE_COLUMNS)."""
        ignore = ' AND `ignore` = 0' if self._has('devices', 'ignore') else ''
        cols = self._columns('devices', DEVICE_COLUMNS)
        return self.db.rows(
            f"SELECT {cols} FROM devices WHERE type = 'firewall' AND disabled = 0{ignore} ORDER BY device_id"
        )

    # -- UPSs --------------------------------------------------------------------------------------------------------
    def power_devices(self) -> list[dict[str, Any]]:
        """Devices LibreNMS types as « power » (UPSs, and also outlet strips, transfer switches...), see devices_of_types."""
        return self.devices_of_types(['power'])

    def devices_of_types(self, types: Iterable[str]) -> list[dict[str, Any]]:
        """Enabled devices of these LibreNMS types: rows of `devices` (DEVICE_COLUMNS), last_polled_ts in Unix seconds."""
        types = sorted(set(types))
        return self._followed(f'type IN ({placeholders(types)})', types)

    def devices_but(self, types: Iterable[str], device_ids: Iterable[Any]) -> list[dict[str, Any]]:
        """Every other enabled device: neither of these types nor one of these devices, same rows. The type can be missing."""
        types, ids = sorted(set(types)), _ids(device_ids)
        rows = self._followed(f'(type IS NULL OR type NOT IN ({placeholders(types)}))', types)
        return [r for r in rows if r['device_id'] not in set(ids)]

    def printer_object_ids(self) -> dict[int, str]:
        """{device_id: sysObjectID}, '' when it is not known, of the printers read by SNMP."""
        cols = self._columns('devices', ('device_id', 'os', 'sysObjectID'))
        rows = self.db.rows(f"SELECT {cols} FROM devices WHERE type = 'printer' AND disabled = 0")
        return {r['device_id']: r['sysObjectID'] or '' for r in rows if r['os'] != 'ping'}

    def _followed(self, where: str, args: list[Any]) -> list[dict[str, Any]]:
        ignore = ' AND `ignore` = 0' if self._has('devices', 'ignore') else ''
        cols = self._columns('devices', DEVICE_COLUMNS)
        extra = 'UNIX_TIMESTAMP(last_polled)' if self._has('devices', 'last_polled') else 'NULL'
        rows = self.db.rows(
            f'SELECT {cols}, {extra} AS last_polled_ts FROM devices WHERE {where} '
            f'AND disabled = 0{ignore} ORDER BY device_id',
            args,
        )
        for r in rows:
            r['last_polled_ts'] = unix(r['last_polled_ts'])
        return rows

    def arp_of_devices(self, device_ids: Iterable[Any]) -> list[dict[str, Any]]:
        """ARP tables of these devices: [{device_id, port_id, mac_address, ipv4_address}]."""
        ids = _ids(device_ids)
        if not ids or not self._has('ipv4_mac', 'device_id'):
            return []
        cols = self._columns('ipv4_mac', ('device_id', 'port_id', 'mac_address', 'ipv4_address'))
        return self.db.rows(
            f'SELECT {cols} FROM ipv4_mac WHERE device_id IN ({placeholders(ids)}) ORDER BY device_id, ipv4_address',
            ids,
        )

    def addresses_of_macs(self, prefixes: Iterable[str], macs: Iterable[str]) -> dict[str, list[str]]:
        """{MAC (12 hex digits): [IP]} of the ARP tables, for the MACs that start with one of these 6-digit prefixes
        or are in `macs`."""
        prefixes, macs = sorted(set(prefixes)) or [''], sorted(set(macs)) or ['']
        if not self.schema.feature_on('arp'):
            return {}
        out: dict[str, list[str]] = {}
        for r in self.db.rows(
            'SELECT DISTINCT mac_address, ipv4_address FROM ipv4_mac WHERE '
            f'(LEFT(mac_address, 6) IN ({placeholders(prefixes)}) OR mac_address IN ({placeholders(macs)})) '
            "AND ipv4_address <> '0.0.0.0' ORDER BY mac_address, INET_ATON(ipv4_address)",
            prefixes + macs,
        ):
            out.setdefault(r['mac_address'].lower(), []).append(r['ipv4_address'])
        return out

    def mac_sightings(
        self, prefixes: Iterable[str], macs: Iterable[str], max_age_days: int = MAC_MAX_AGE_DAYS
    ) -> list[dict[str, Any]]:
        """Every port, aggregates included, where these MACs are seen: [{mac_address, device_id, port_id, port,
        description, oper_status, speed, aggregate, macs (number of MACs on the port)}]."""
        prefixes, macs = sorted(set(prefixes)) or [''], sorted(set(macs)) or ['']
        if not self.schema.feature_on('mac_tables'):
            return []
        age, params = self._fdb_age('f.', max_age_days)
        cols = self._columns('ports', ('ifAlias', 'ifSpeed', 'ifType'), 'p')
        rows = self.db.rows(
            f'SELECT DISTINCT f.mac_address, f.device_id, f.port_id, p.ifName, p.ifOperStatus, {cols} FROM ports_fdb f '
            'JOIN ports p ON p.port_id = f.port_id WHERE '
            f'(LEFT(f.mac_address, 6) IN ({placeholders(prefixes)}) OR f.mac_address IN ({placeholders(macs)})){age} '
            'ORDER BY f.mac_address, f.device_id, f.port_id',
            prefixes + macs + params,
        )
        ids = _ids(r['port_id'] for r in rows)
        if not ids:
            return []
        age, params = self._fdb_age('', max_age_days)
        counts = {
            r['port_id']: int(r['n'])
            for r in self.db.rows(
                'SELECT port_id, COUNT(DISTINCT mac_address) AS n FROM ports_fdb '
                f'WHERE port_id IN ({placeholders(ids)}){age} GROUP BY port_id',
                ids + params,
            )
        }
        return [
            dict(
                mac_address=r['mac_address'],
                device_id=r['device_id'],
                port_id=r['port_id'],
                port=r['ifName'],
                description=r['ifAlias'] or '',
                oper_status=r['ifOperStatus'],
                speed=r['ifSpeed'],
                aggregate='lag' in (r['ifType'] or '').lower(),
                macs=counts.get(r['port_id'], 0),
            )
            for r in rows
        ]

    def links_seen(self) -> list[dict[str, Any]]:
        """LLDP/CDP neighbours of every device: rows of `links` (LINK_COLUMNS)."""
        if not self.schema.feature_on('neighbours'):
            return []
        return self.db.rows(
            f"SELECT {self._columns('links', LINK_COLUMNS)} FROM links ORDER BY local_port_id, remote_port"
        )

    # -- ports -------------------------------------------------------------------------------------------------------
    def ports(self, device_id: int) -> list[dict[str, Any]]:
        """Rows of `ports` of a device (PORT_COLUMNS), deleted ports left out when LibreNMS marks them."""
        deleted = ' AND deleted = 0' if self._has('ports', 'deleted') else ''
        return self.db.rows(
            f"SELECT {self._columns('ports', PORT_COLUMNS)} FROM ports WHERE device_id = %s{deleted} ORDER BY port_id",
            [int(device_id)],
        )

    def ports_by_id(self, port_ids: Iterable[Any]) -> dict[int, dict[str, Any]]:
        """{port_id: row of `ports` (PORT_COLUMNS)}, aggregates included."""
        ids = _ids(port_ids)
        if not ids:
            return {}
        return {
            r['port_id']: r
            for r in self.db.rows(
                f"SELECT {self._columns('ports', PORT_COLUMNS)} FROM ports WHERE port_id IN ({placeholders(ids)})", ids
            )
        }

    def port_names(self, port_ids: Iterable[Any]) -> dict[int, str]:
        """{port_id: ifName} of these ports."""
        ids = _ids(port_ids)
        if not ids or not self._has('ports', 'ifName'):
            return {}
        rows = self.db.rows(f'SELECT port_id, ifName FROM ports WHERE port_id IN ({placeholders(ids)})', ids)
        return {r['port_id']: r['ifName'] or '' for r in rows}

    def interface_macs(self) -> list[dict[str, Any]]:
        """Addresses of the interfaces of every device: [{device_id, ifPhysAddress}]."""
        if not self._has('ports', 'ifPhysAddress'):
            return []
        return self.db.rows(
            "SELECT DISTINCT device_id, ifPhysAddress FROM ports WHERE ifPhysAddress IS NOT NULL AND ifPhysAddress <> ''"
        )

    def links(self, device_id: int) -> list[dict[str, Any]]:
        """LLDP/CDP neighbours seen by a device: rows of `links` (LINK_COLUMNS)."""
        if not self.schema.feature_on('neighbours'):
            return []
        return self.db.rows(
            f"SELECT {self._columns('links', LINK_COLUMNS)} FROM links WHERE local_device_id = %s "
            'ORDER BY local_port_id, remote_port',
            [int(device_id)],
        )

    def port_vlans(self, device_id: int | None = None) -> list[dict[str, Any]]:
        """[{device_id, port_id, vlan, untagged}] ordered by device, port, VLAN. `untagged` is None when LibreNMS
        does not record it: the analysis decides, the access layer does not guess."""
        if not self.schema.feature_on('vlans'):
            return []
        where, params = ('WHERE device_id = %s', [int(device_id)]) if device_id is not None else ('', [])
        return self.db.rows(
            f"SELECT device_id, port_id, vlan, {self._columns('ports_vlans', ['untagged'])} "
            f'FROM ports_vlans {where} ORDER BY device_id, port_id, vlan',
            params,
        )

    def vlan_names(self) -> list[dict[str, Any]]:
        """Names given to VLANs on any device: [{vlan, name}] (one row per device that names it)."""
        if not self.schema.feature_on('vlan_names'):
            return []
        return self.db.rows(
            "SELECT vlan_vlan AS vlan, vlan_name AS name FROM vlans "
            "WHERE vlan_name IS NOT NULL AND vlan_name <> '' ORDER BY vlan_vlan, vlan_name"
        )

    def stp_states(self, device_id: int) -> dict[int, str]:
        """{port_id: spanning tree state}."""
        if not self.schema.feature_on('stp'):
            return {}
        return {
            r['port_id']: r['state']
            for r in self.db.rows(
                'SELECT port_id, state FROM ports_stp WHERE device_id = %s ORDER BY port_id', [int(device_id)]
            )
        }

    def stp_ports(self) -> list[dict[str, Any]]:
        """Spanning tree of every port: [{device_id, vlan, port_id, state, designatedBridge}] ([] when LibreNMS does
        not record the designated bridge)."""
        if not self._has('ports_stp', 'designatedBridge'):
            return []
        return self.db.rows(
            f"SELECT device_id, {self._columns('ports_stp', ['vlan'])}, port_id, state, designatedBridge FROM ports_stp "
            "WHERE designatedBridge <> '' ORDER BY device_id, port_id"
        )

    def bridge_addresses(self) -> list[dict[str, Any]]:
        """Spanning tree address of the devices: [{device_id, bridgeAddress}], one row per instance."""
        if not self.schema.feature_on('stp_bridges'):
            return []
        return self.db.rows("SELECT DISTINCT device_id, bridgeAddress FROM stp WHERE bridgeAddress <> ''")

    def topology_changes(self) -> dict[int, int]:
        """{device_id: topology changes since the switch started}, all its spanning tree instances together."""
        if not self._has('stp', 'topChanges'):
            return {}
        return {
            r['device_id']: int(r['n'] or 0)
            for r in self.db.rows(
                'SELECT device_id, SUM(topChanges) AS n FROM stp GROUP BY device_id ORDER BY device_id'
            )
        }

    def spanning_tree_roots(self) -> list[dict[str, Any]]:
        """[{device_id, bridgeAddress, designatedRoot, priority}], one row per spanning tree instance."""
        if not self._has('stp', 'designatedRoot', 'priority'):
            return []
        return self.db.rows(
            'SELECT device_id, bridgeAddress, designatedRoot, priority FROM stp ORDER BY device_id, bridgeAddress'
        )

    def topology_change_days(self, days: int) -> dict[int, dict[int, tuple[int, int]]]:
        """{device_id: {days ago: (changes, those before 6 a.m.)}}, 0 for today. LibreNMS writes at most one line per poll,
        whatever the number of changes since the one before."""
        if not self._has('eventlog', 'type'):
            return {}
        out: dict[int, dict[int, tuple[int, int]]] = {}
        for r in self.db.rows(
            'SELECT device_id, DATEDIFF(NOW(), datetime) AS day, COUNT(*) AS n, SUM(HOUR(datetime) < 6) AS night '
            "FROM eventlog WHERE type = 'stp' AND message LIKE %s AND datetime >= CURDATE() - INTERVAL %s DAY "
            'GROUP BY device_id, day ORDER BY device_id, day',
            [TOPOLOGY_MESSAGE + '%', int(days)],
        ):
            if r['device_id']:
                out.setdefault(r['device_id'], {})[int(r['day'])] = (int(r['n']), int(r['night'] or 0))
        return out

    def ports_with_speed_change(self, port_ids: Iterable[Any], days: int) -> dict[int, int]:
        """{port_id: Unix time of the last change} of those of these ports whose speed changed in the last `days` days."""
        ids = _ids(port_ids)
        if not ids or not self._has('eventlog', 'type'):
            return {}
        rows = self.db.rows(
            'SELECT reference, UNIX_TIMESTAMP(MAX(datetime)) AS changed FROM eventlog WHERE datetime > NOW() - INTERVAL %s DAY '
            f"AND type = 'interface' AND message LIKE %s AND reference IN ({placeholders(ids)}) GROUP BY reference",
            [int(days), SPEED_MESSAGE + '%', *(str(i) for i in ids)],
        )
        return {int(r['reference']): unix(r['changed']) for r in rows if str(r['reference']).isdigit()}

    def events_since(self) -> int | None:
        """Unix time of the oldest line of the event log; None when it cannot say what changed."""
        if not self._has('eventlog', 'type'):
            return None
        oldest = self.db.scalar('SELECT UNIX_TIMESTAMP(MIN(datetime)) FROM eventlog')
        return unix(oldest) if oldest else None

    def syslog_last(self) -> int | None:
        """Unix time of the last syslog message received, 0 when there is none; None when it cannot be read."""
        if not self.schema.feature_on('syslog'):
            return None
        return unix(self.db.scalar('SELECT UNIX_TIMESTAMP(MAX(timestamp)) FROM syslog') or 0)

    def ping_only_network_devices(self) -> list[dict[str, Any]]:
        """Network devices LibreNMS only pings, without SNMP: [{device_id, name}]."""
        if not self._has('devices', 'os'):
            return []
        ignore = ' AND `ignore` = 0' if self._has('devices', 'ignore') else ''
        return self.db.rows(
            "SELECT device_id, COALESCE(NULLIF(sysName, ''), hostname) AS name FROM devices "
            f"WHERE type = 'network' AND os = 'ping' AND disabled = 0{ignore} ORDER BY device_id"
        )

    def spanning_trees(self) -> dict[int, dict[str, Any]]:
        """{device_id: {changes, root}}: topology changes since the switch started and address of the root, of the instance
        that changes the most (a switch with one tree per VLAN counts the same change in each of them)."""
        if not self._has('stp', 'topChanges'):
            return {}
        out: dict[int, dict[str, Any]] = {}
        for r in self.db.rows(
            f"SELECT device_id, topChanges, {self._columns('stp', ['designatedRoot'])} FROM stp ORDER BY device_id"
        ):
            changes = int(r['topChanges'] or 0)
            if r['device_id'] not in out or changes > out[r['device_id']]['changes']:
                out[r['device_id']] = dict(changes=changes, root=r['designatedRoot'] or '')
        return out

    def forward_transitions(self) -> dict[int, int]:
        """{port_id: times the port went to forwarding since the switch started}, read by LibreNMS at each discovery."""
        if not self._has('ports_stp', 'forwardTransitions'):
            return {}
        return {
            r['port_id']: int(r['n'] or 0)
            for r in self.db.rows(
                'SELECT port_id, SUM(forwardTransitions) AS n FROM ports_stp WHERE port_id > 0 '
                'GROUP BY port_id ORDER BY port_id'
            )
        }

    def broadcast_rates(self) -> dict[int, dict[str, Any]]:
        """{port_id: {broadcast, broadcast_out, multicast, discards, polled_at}}: packets received (and sent, for
        broadcast_out) per second at the last poll, for the ports whose switch counts its broadcast packets."""
        if not self.schema.feature_on('storms'):
            return {}
        cols = self._columns(
            'ports_statistics', ('ifInMulticastPkts_rate', 'ifInDiscards_rate', 'ifOutBroadcastPkts_rate'), 's'
        )
        rows = self.db.rows(
            f"SELECT s.port_id, s.ifInBroadcastPkts_rate, {cols}, {self._columns('ports', ['poll_time'], 'p')} "
            'FROM ports_statistics s JOIN ports p ON p.port_id = s.port_id '
            'WHERE s.ifInBroadcastPkts_rate IS NOT NULL ORDER BY s.port_id'
        )
        return {
            r['port_id']: dict(
                broadcast=r['ifInBroadcastPkts_rate'],
                broadcast_out=r['ifOutBroadcastPkts_rate'],
                multicast=r['ifInMulticastPkts_rate'],
                discards=r['ifInDiscards_rate'],
                polled_at=r['poll_time'],
            )
            for r in rows
        }

    def aggregate_members(self) -> dict[int, int]:
        """{port_id: port_id of the aggregate it belongs to} (ifStackTable). Only the aggregates and their physical
        ports: a VLAN interface is stacked on ports and on aggregates too. LibreNMS keeps the upper layer, the aggregate,
        in low_port_id; the types say it whatever the side."""
        if not self.schema.feature_on('aggregates') or not self._has('ports', 'ifType'):
            return {}
        members = {}
        for r in self.db.rows(
            'SELECT a.port_id AS a, a.ifType AS a_type, a.ifName AS a_name, b.port_id AS b, b.ifType AS b_type, '
            'b.ifName AS b_name FROM ports_stack s '
            'JOIN ports a ON a.port_id = s.low_port_id JOIN ports b ON b.port_id = s.high_port_id '
            "WHERE a.ifType IN ('ieee8023adLag', 'propVirtual') OR b.ifType IN ('ieee8023adLag', 'propVirtual') "
            'ORDER BY s.id'
        ):
            for aggregate, kind, name, port, other in (
                (r['a'], r['a_type'], r['a_name'], r['b'], r['b_type']),
                (r['b'], r['b_type'], r['b_name'], r['a'], r['a_type']),
            ):
                if is_aggregate(kind, name) and not is_virtual(other):
                    members[port] = aggregate
        return members

    def transceivers(self, device_id: int) -> list[dict[str, Any]]:
        """Modules of the cages: [{port_id, vendor, model, type, cable}]; `cable` says « Copper » for a copper one."""
        if not self.schema.feature_on('optics'):
            return []
        return self.db.rows(
            f"SELECT port_id, {self._columns('transceivers', ['vendor', 'model', 'type', 'cable'])} FROM transceivers "
            'WHERE device_id = %s ORDER BY port_id',
            [int(device_id)],
        )

    def optical_levels(self, device_id: int) -> list[dict[str, Any]]:
        """Light level sensors (class dbm): [{descr, value}]; the analysis matches them to ports by name."""
        if not self.schema.feature_on('health'):
            return []
        order = 'sensor_id' if self._has('sensors', 'sensor_id') else 'sensor_descr'
        return self.db.rows(
            "SELECT sensor_descr AS descr, sensor_current AS value FROM sensors "
            f"WHERE device_id = %s AND sensor_class = 'dbm' ORDER BY {order}",
            [int(device_id)],
        )

    # -- MAC and ARP tables ------------------------------------------------------------------------------------------
    def fdb_counts(self, device_id: int, max_age_days: int = MAC_MAX_AGE_DAYS) -> dict[int, int]:
        """{port_id: number of distinct MAC addresses seen on it in the last `max_age_days` days}."""
        if not self.schema.feature_on('mac_tables'):
            return {}
        age, params = self._fdb_age('', max_age_days)
        return {
            r['port_id']: int(r['n'])
            for r in self.db.rows(
                f'SELECT port_id, COUNT(DISTINCT mac_address) AS n FROM ports_fdb WHERE device_id = %s{age} GROUP BY port_id',
                [int(device_id)] + params,
            )
        }

    def _fdb_age(self, alias: str, days: int) -> tuple[str, list]:
        if not self._has('ports_fdb', 'updated_at'):
            return '', []
        return f' AND {alias}updated_at > NOW() - INTERVAL %s DAY', [int(days)]

    def fdb_entries(
        self, device_id: int, port_ids: Iterable[Any], max_age_days: int = MAC_MAX_AGE_DAYS
    ) -> list[dict[str, Any]]:
        """Devices seen on these ports: [{port_id, mac_address, ipv4 (list, sorted), last_seen (Unix seconds or None)}],
        one row per port and MAC address, ordered by port then MAC."""
        port_ids = _ids(port_ids)
        if not port_ids or not self.schema.feature_on('mac_tables'):
            return []
        arp = self.schema.feature_on('arp')
        ips = "GROUP_CONCAT(DISTINCT a.ipv4_address ORDER BY a.ipv4_address SEPARATOR ',')" if arp else "''"
        join = 'LEFT JOIN ipv4_mac a ON a.mac_address = f.mac_address' if arp else ''
        seen = 'UNIX_TIMESTAMP(MAX(f.updated_at))' if self._has('ports_fdb', 'updated_at') else 'NULL'
        age, params = self._fdb_age('f.', max_age_days)
        rows = self.db.rows(
            f'SELECT f.port_id, f.mac_address, {ips} AS ipv4, {seen} AS last_seen FROM ports_fdb f {join} '
            f'WHERE f.device_id = %s AND f.port_id IN ({placeholders(port_ids)}){age} '
            'GROUP BY f.port_id, f.mac_address ORDER BY f.port_id, f.mac_address',
            [int(device_id)] + port_ids + params,
        )
        for r in rows:
            r['ipv4'] = [x for x in (r['ipv4'] or '').split(',') if x]
            r['last_seen'] = unix(r['last_seen'])
        return rows

    def mac_table(self, max_age_days: int = MAC_MAX_AGE_DAYS) -> list[tuple[int, int, str]]:
        """(device_id, port_id, MAC address), once each, of every device seen in the last `max_age_days` days."""
        if not self.schema.feature_on('mac_tables'):
            return []
        age, params = self._fdb_age('', max_age_days)
        return [
            (r['device_id'], r['port_id'], r['mac_address'])
            for r in self.db.rows(
                f'SELECT DISTINCT device_id, port_id, mac_address FROM ports_fdb WHERE port_id > 0{age}', params
            )
        ]

    def mac_places(self, macs: Iterable[str], max_age_days: int = MAC_MAX_AGE_DAYS) -> dict[tuple[int, str], int]:
        """{(device_id, MAC): port_id} where each device last saw these addresses."""
        macs = sorted(set(macs))
        if not macs or not self.schema.feature_on('mac_tables'):
            return {}
        age, params = self._fdb_age('', max_age_days)
        order = 'updated_at, port_id' if self._has('ports_fdb', 'updated_at') else 'port_id'
        out = {}
        for start in range(0, len(macs), MACS_PER_QUERY):
            some = macs[start : start + MACS_PER_QUERY]
            for r in self.db.rows(
                f'SELECT device_id, mac_address, port_id FROM ports_fdb WHERE mac_address IN ({placeholders(some)}){age} '
                f'AND port_id > 0 ORDER BY {order}',
                some + params,
            ):
                out[(r['device_id'], r['mac_address'])] = r['port_id']  # the most recent wins
        return out

    def fdb_last_update(self) -> dict[int, int]:
        """{device_id: Unix time of the newest MAC table entry} (when the MAC table was last read)."""
        if not self._has('ports_fdb', 'updated_at'):
            return {}
        return {
            r['device_id']: unix(r['t'])
            for r in self.db.rows(
                'SELECT device_id, UNIX_TIMESTAMP(MAX(updated_at)) AS t FROM ports_fdb GROUP BY device_id'
            )
            if r['t'] is not None
        }

    def arp_entries(self) -> list[dict[str, str]]:
        """Current ARP entries of all devices: [{mac_address, ipv4_address}], placeholder addresses left out."""
        if not self.schema.feature_on('arp'):
            return []
        return self.db.rows(
            'SELECT mac_address, ipv4_address FROM ipv4_mac WHERE ipv4_address NOT LIKE %s '
            'AND mac_address NOT IN (%s, %s, %s) ORDER BY mac_address, ipv4_address',
            ['0.%', '', '000000000000', 'ffffffffffff'],
        )

    def arp_sources(self, limit: int) -> list[int]:
        """Enabled devices providing the most ARP entries (firewalls, core switches), most first."""
        if not self._has('ipv4_mac', 'device_id'):
            return []
        return self.db.column(
            'SELECT m.device_id FROM ipv4_mac m JOIN devices d ON d.device_id = m.device_id '
            'WHERE d.disabled = 0 GROUP BY m.device_id ORDER BY COUNT(*) DESC, m.device_id LIMIT %s',
            [int(limit)],
        )

    def vendor_ouis(self) -> dict[str, str]:
        """{OUI prefix in lower case: vendor}."""
        if not self.schema.feature_on('vendors'):
            return {}
        return {str(r['oui']).lower(): r['vendor'] for r in self.db.rows('SELECT oui, vendor FROM vendor_ouis')}

    def ipv4_networks(self) -> list[str]:
        """IP networks known to LibreNMS (CIDR text)."""
        if not self.schema.feature_on('networks'):
            return []
        return self.db.column('SELECT DISTINCT ipv4_network FROM ipv4_networks ORDER BY ipv4_network')

    # -- events and outages ------------------------------------------------------------------------------------------
    def port_outages(self, device_id: int, window_seconds: int | None = 86400) -> dict[int, dict[str, int]]:
        """Real port outages (event 'ifOperStatus: up -> down') per port: {port_id: {count, last}} within the last
        `window_seconds` (None: all the log). Events '-> down' without a previous state come from a bad discovery
        (SNMP timeout), not from an outage: the message filter leaves them out."""
        if not self.schema.feature_on('port_outages'):
            return {}
        window, params = (
            ('', [])
            if window_seconds is None
            else (' AND datetime > NOW() - INTERVAL %s SECOND', [int(window_seconds)])
        )
        out = {}
        for r in self.db.rows(
            'SELECT reference, COUNT(*) AS n, UNIX_TIMESTAMP(MAX(datetime)) AS last FROM eventlog '
            f'WHERE device_id = %s{window} AND message LIKE %s GROUP BY reference ORDER BY reference',
            [int(device_id)] + params + ['%' + PORT_DOWN_MESSAGE + '%'],
        ):
            ref = str(r['reference'] or '')
            if ref.isdigit():  # eventlog.reference holds the port_id for port events
                out[int(ref)] = dict(count=int(r['n']), last=unix(r['last']))
        return out

    def ports_up_at(self, port_ids: Iterable[int], window_seconds: int) -> dict[int, int]:
        """{port_id: Unix time it last came up} among `port_ids`, within the last `window_seconds` (event log)."""
        ids = [str(int(p)) for p in port_ids]
        if not ids or not self.schema.feature_on('port_outages'):
            return {}
        return {
            int(r['reference']): unix(r['t'])
            for r in self.db.rows(
                'SELECT reference, UNIX_TIMESTAMP(MAX(datetime)) AS t FROM eventlog '
                'WHERE datetime > NOW() - INTERVAL %s SECOND AND message LIKE %s '
                f'AND reference IN ({placeholders(ids)}) GROUP BY reference ORDER BY reference',
                [int(window_seconds), PORT_UP_MESSAGE, *ids],
            )
        }

    def loop_events(self, port_ids: Iterable[int], device_ids: Iterable[int], since: int) -> list[dict[str, Any]]:
        """What the event log says of these ports and switches from `since` (Unix time) on, oldest first: [{at, kind,
        device_id, port_id}], kind: port_up, port_down, switch_down, switch_up (port_id is None for the last two)."""
        ports, devices = [str(int(i)) for i in port_ids], [int(i) for i in device_ids]
        if not devices or not self.schema.feature_on('port_outages'):
            return []
        kinds = (('port_down', '%' + PORT_DOWN_MESSAGE + '%'), ('port_up', '%' + PORT_UP_MESSAGE + '%'))
        kinds += (('switch_down', '%' + DEVICE_DOWN_MESSAGE + '%'), ('switch_up', '%' + DEVICE_UP_MESSAGE + '%'))
        out = []
        for kind, message in kinds:
            ident, ids = ('reference', ports) if kind.startswith('port') else ('device_id', devices)
            if not ids:
                continue
            rows = self.db.rows(
                'SELECT device_id, reference, UNIX_TIMESTAMP(datetime) AS t FROM eventlog '
                f'WHERE device_id IN ({placeholders(devices)}) AND datetime >= FROM_UNIXTIME(%s) AND message LIKE %s '
                f'AND {ident} IN ({placeholders(ids)}) ORDER BY datetime DESC LIMIT 40',
                [*devices, int(since), message, *ids],
            )
            for r in rows:
                port = int(r['reference']) if ident == 'reference' else None
                out.append(dict(at=unix(r['t']), kind=kind, device_id=r['device_id'], port_id=port))
        return sorted(out, key=lambda e: (e['at'], e['kind']))

    def open_device_outages(self) -> dict[int, int]:
        """{device_id: Unix time the current outage began} for devices down now (device_outages, else the event log)."""
        if self.schema.feature_on('device_outages'):
            return {
                r['device_id']: int(r['t'])
                for r in self.db.rows(
                    'SELECT device_id, MAX(going_down) AS t FROM device_outages WHERE up_again IS NULL GROUP BY device_id '
                    'ORDER BY device_id'
                )
                if r['t']
            }
        if self.schema.feature_on('port_outages'):
            return {
                r['device_id']: unix(r['t'])
                for r in self.db.rows(
                    'SELECT device_id, UNIX_TIMESTAMP(MAX(datetime)) AS t FROM eventlog WHERE message LIKE %s '
                    'GROUP BY device_id ORDER BY device_id',
                    ['%' + DEVICE_DOWN_MESSAGE + '%'],
                )
                if r['t']
            }
        return {}

    def device_outage_counts(self, window_seconds: int = 86400) -> dict[int, int]:
        """{device_id: outages begun in the last `window_seconds`} (device_outages only)."""
        if not self.schema.feature_on('device_outages'):
            return {}
        return {
            r['device_id']: int(r['n'])
            for r in self.db.rows(
                'SELECT device_id, COUNT(*) AS n FROM device_outages WHERE going_down > UNIX_TIMESTAMP(NOW() - INTERVAL %s SECOND) '
                'GROUP BY device_id ORDER BY device_id',
                [int(window_seconds)],
            )
        }

    # -- health of the switches --------------------------------------------------------------------------------------
    def processor_usage(self, device_id: int) -> list[float]:
        """Usage (%) of each processor."""
        if not self._has('processors', 'device_id', 'processor_usage'):
            return []
        return [
            float(v)
            for v in self.db.column('SELECT processor_usage FROM processors WHERE device_id = %s', [int(device_id)])
            if v is not None
        ]

    def memory_usage(self, device_id: int) -> list[float]:
        """Usage (%) of each system memory pool (pools deleted in LibreNMS left out)."""
        if not self._has('mempools', 'device_id', 'mempool_perc'):
            return []
        sql = 'SELECT mempool_perc FROM mempools WHERE device_id = %s'
        if self._has('mempools', 'mempool_deleted'):
            sql += ' AND mempool_deleted = 0'
        if self._has('mempools', 'mempool_class'):
            sql += " AND (mempool_class = 'system' OR mempool_class IS NULL)"
        return [float(v) for v in self.db.column(sql, [int(device_id)]) if v is not None]

    def processors(self, device_id: int) -> list[dict[str, Any]]:
        """Processors: [{processor_usage, processor_descr}]."""
        if not self._has('processors', 'device_id', 'processor_usage'):
            return []
        cols = self._columns('processors', ('processor_usage', 'processor_descr'))
        return self.db.rows(f'SELECT {cols} FROM processors WHERE device_id = %s', [int(device_id)])

    def memory_pools(self, device_id: int) -> list[dict[str, Any]]:
        """Every memory pool: [{mempool_class, mempool_perc, mempool_total, mempool_used}] (pools deleted in LibreNMS left out)."""
        if not self._has('mempools', 'device_id', 'mempool_perc'):
            return []
        cols = self._columns('mempools', ('mempool_class', 'mempool_perc', 'mempool_total', 'mempool_used'))
        where = ' AND mempool_deleted = 0' if self._has('mempools', 'mempool_deleted') else ''
        return self.db.rows(f'SELECT {cols} FROM mempools WHERE device_id = %s{where}', [int(device_id)])

    def volumes(self, device_id: int) -> list[dict[str, Any]]:
        """Volumes and file systems: [{storage_descr, storage_size, storage_used, storage_perc}], sizes in bytes."""
        if not self.schema.feature_on('volumes'):
            return []
        cols = self._columns('storage', ('storage_descr', 'storage_size', 'storage_used', 'storage_perc'))
        return self.db.rows(f'SELECT {cols} FROM storage WHERE device_id = %s ORDER BY storage_descr', [int(device_id)])

    def guests(self, device_id: int) -> list[dict[str, Any]]:
        """Virtual machines of a host (VMware, Proxmox, libvirt, XCP-ng): rows of `vminfo`."""
        if not self.schema.feature_on('guests'):
            return []
        cols = self._columns('vminfo', ('vmwVmDisplayName', 'vmwVmGuestOS', 'vmwVmMemSize', 'vmwVmCpus', 'vmwVmState'))
        return self.db.rows(
            f'SELECT {cols} FROM vminfo WHERE device_id = %s ORDER BY vmwVmDisplayName', [int(device_id)]
        )

    def printer_supplies(self, device_id: int) -> list[dict[str, Any]]:
        """Toners, drums and paper trays of a printer: rows of `printer_supplies`."""
        if not self.schema.feature_on('consumables'):
            return []
        cols = self._columns('printer_supplies', ('supply_type', 'supply_descr', 'supply_current', 'supply_index'))
        return self.db.rows(
            f'SELECT {cols} FROM printer_supplies WHERE device_id = %s ORDER BY supply_type, supply_descr, supply_id',
            [int(device_id)],
        )

    def host_activity(self) -> dict[int, dict[str, int | None]]:
        """{device_id: {sessions, processes}} of the systems that count them (HOST-RESOURCES-MIB)."""
        if not self.schema.feature_on('host_activity'):
            return {}
        return {
            r['device_id']: dict(sessions=r['hrSystemNumUsers'], processes=r['hrSystemProcesses'])
            for r in self.db.rows(
                'SELECT device_id, hrSystemNumUsers, hrSystemProcesses FROM hrSystem ORDER BY device_id'
            )
        }

    def sensors(self, device_id: int, classes: Iterable[str], silenced: bool = False) -> list[dict[str, Any]]:
        """Sensors of these classes: [{sensor_class, sensor_type, sensor_index, sensor_descr, sensor_current, sensor_limit,
        sensor_limit_warn, sensor_limit_low, sensor_limit_low_warn, sensor_group, state_descr, state_generic_value}]. Sensors
        deleted in LibreNMS are left out, and those whose alerts are turned off there unless `silenced`. state_* are None when
        LibreNMS has no translation."""
        classes = sorted(set(classes))
        if not classes or not self._has('sensors', 'device_id', 'sensor_class', 'sensor_descr', 'sensor_current'):
            return []
        states = self.schema.feature_on('sensor_states') and self._has('sensors', 'sensor_id')
        join = (
            (
                'LEFT JOIN sensors_to_state_indexes si ON si.sensor_id = s.sensor_id LEFT JOIN state_translations t '
                'ON t.state_index_id = si.state_index_id AND t.state_value = s.sensor_current'
            )
            if states
            else ''
        )
        state_cols = (
            't.state_descr, t.state_generic_value' if states else 'NULL AS state_descr, NULL AS state_generic_value'
        )
        where = ''
        if self._has('sensors', 'sensor_deleted'):
            where += ' AND s.sensor_deleted = 0'
        if self._has('sensors', 'sensor_alert') and not silenced:
            where += ' AND s.sensor_alert = 1'
        order = 's.sensor_id' if self._has('sensors', 'sensor_id') else 's.sensor_descr'
        cols = self._columns(
            'sensors',
            ('sensor_class', 'sensor_type', 'sensor_index', 'sensor_descr', 'sensor_current', 'group') + SENSOR_LIMITS,
            's',
        )
        rows = self.db.rows(
            f'SELECT {cols}, {state_cols} FROM sensors s {join} WHERE s.device_id = %s{where} '
            f'AND s.sensor_class IN ({placeholders(classes)}) ORDER BY {order}',
            [int(device_id)] + classes,
        )
        for r in rows:
            r['sensor_group'] = r.pop('group')
        return rows

    # -- health of LibreNMS itself -----------------------------------------------------------------------------------
    def discovery_times(self) -> dict[int, int]:
        """{device_id: Unix time of the last discovery}."""
        if not self._has('devices', 'last_discovered'):
            return {}
        return {
            r['device_id']: unix(r['t'])
            for r in self.db.rows(
                'SELECT device_id, UNIX_TIMESTAMP(last_discovered) AS t FROM devices WHERE last_discovered IS NOT NULL '
                'ORDER BY device_id'
            )
        }

    def polling_summary(self, late_minutes: int = 15, stale_discovery_hours: int = 26) -> dict[str, int | None]:
        """{reachable, late_polls, stale_discoveries} over enabled, not ignored devices. A value is None when the
        column it needs is missing."""
        ignore = ' AND `ignore` = 0' if self._has('devices', 'ignore') else ''
        out: dict[str, int | None] = dict(reachable=None, late_polls=None, stale_discoveries=None)
        if self._has('devices', 'last_polled'):
            r = self.db.rows(
                'SELECT SUM(status = 1) AS reachable, SUM(status = 1 AND (last_polled IS NULL OR '
                f'last_polled < NOW() - INTERVAL %s MINUTE)) AS late FROM devices WHERE disabled = 0{ignore}',
                [int(late_minutes)],
            )[0]
            out.update(reachable=int(r['reachable'] or 0), late_polls=int(r['late'] or 0))
        if self._has('devices', 'last_discovered'):
            out['stale_discoveries'] = int(
                self.db.scalar(
                    f'SELECT COUNT(*) FROM devices WHERE disabled = 0 AND status = 1{ignore} AND (last_discovered IS NULL '
                    'OR last_discovered < NOW() - INTERVAL %s HOUR)',
                    [int(stale_discovery_hours)],
                )
                or 0
            )
        return out

    def poller_nodes(self, active_minutes: int = 5) -> dict[str, int] | None:
        """{total, active} poller nodes (distributed polling); None when LibreNMS has no poller_cluster table."""
        if not self.schema.feature_on('poller'):
            return None
        r = self.db.rows(
            'SELECT COUNT(*) AS total, SUM(last_report > NOW() - INTERVAL %s MINUTE) AS active FROM poller_cluster',
            [int(active_minutes)],
        )[0]
        return dict(total=int(r['total'] or 0), active=int(r['active'] or 0))


def open_librenms(settings, log: AnomalyLog, **db_options) -> LibreNMS:
    """Connects, checks the schema, records what is missing in `log`, and returns the access object.
    Raises DatabaseUnavailable (connection) or SchemaError (a core feature is off); the caller records it as fatal."""
    db = Database(settings, **db_options).connect()
    report = check(db)
    report.record(log)
    if report.status == 'blocking':
        db.close()
        off = [f'{s.title} ({", ".join(s.missing)})' for s in report.features.values() if s.status == 'off']
        raise SchemaError('the LibreNMS database lacks what the software needs: ' + '; '.join(off))
    return LibreNMS(db, report)


assert set(DEVICE_COLUMNS) <= set(TABLE_BY_NAME['devices'].columns)
assert set(PORT_COLUMNS) <= set(TABLE_BY_NAME['ports'].columns)
