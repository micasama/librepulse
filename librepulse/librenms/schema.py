"""schema.py - what the software reads in the LibreNMS database, declared once, and the check of a real database.

Every table and column the software reads is declared here, with the feature it serves:
  - required column: without it the table cannot be used, the feature is off;
  - optional column: the feature works without it, with the stated effect (degraded).
The query layer may only name tables and columns declared here (see `SchemaReport.has` and `identifier`).

The check reads information_schema once and reports, per feature: ok, degraded or off. A feature marked `core` being
off makes the whole report blocking: nothing useful can be produced.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import dataclasses
from typing import Any

from ..anomalies import AnomalyLog

REQUIRED, OPTIONAL = 'required', 'optional'


@dataclasses.dataclass(frozen=True)
class Feature:
    id: str
    title: str  # English, for logs; the interface translates `id`
    core: bool = False  # off -> nothing can be produced
    informative: bool = False  # only shown to the user: off -> an info anomaly, nothing is missing from the data


@dataclasses.dataclass(frozen=True)
class Table:
    name: str
    feature: str
    columns: dict[str, str]  # column -> REQUIRED | OPTIONAL
    effects: dict[str, str] = dataclasses.field(default_factory=dict)  # optional column -> effect when missing


FEATURES = [
    Feature('devices', 'Devices and their ports', core=True),
    Feature('neighbours', 'LLDP/CDP neighbours and links between switches'),
    Feature('mac_tables', 'Devices plugged into each port (MAC address tables)'),
    Feature('arp', 'IP address of each device (ARP tables)'),
    Feature('vlans', 'VLANs of the ports'),
    Feature('vlan_names', 'VLAN names'),
    Feature('stp', 'Spanning tree state of the ports'),
    Feature('stp_bridges', 'Spanning tree address of each switch', informative=True),
    Feature('storms', 'Broadcast received by each port (loops and storms)', informative=True),
    Feature('aggregates', 'Members of the aggregated links', informative=True),
    Feature('port_outages', 'Port outages (LibreNMS event log)'),
    Feature('device_outages', 'Outages of devices monitored by ping'),
    Feature('health', 'Processor, memory and sensors of the switches'),
    Feature('sensor_states', 'State sensors (power supplies, fans) translated by LibreNMS'),
    Feature('optics', 'Optical modules and their light levels'),
    Feature('volumes', 'Volumes of the servers and storage (space used)', informative=True),
    Feature('guests', 'Virtual machines of each host', informative=True),
    Feature('host_activity', 'Open sessions and processes of the servers', informative=True),
    Feature('consumables', 'Toners and paper of the printers', informative=True),
    Feature('syslog', 'Messages of the devices received by LibreNMS (syslog)', informative=True),
    Feature('locations', 'Location of the devices'),
    Feature('vendors', 'Manufacturer of each MAC address (OUI table)'),
    Feature('wifi_controllers', 'Wi-Fi controllers known to LibreNMS'),
    Feature('networks', 'IP networks known to LibreNMS'),
    Feature('poller', 'Health of the LibreNMS pollers'),
    Feature('librenms_version', 'Database schema version of LibreNMS', informative=True),
]

R, OPT = REQUIRED, OPTIONAL
TABLES = [
    Table(
        'devices',
        'devices',
        dict(
            device_id=R,
            hostname=R,
            sysName=R,
            type=R,
            disabled=R,
            status=R,
            display=OPT,
            ignore=OPT,
            os=OPT,
            hardware=OPT,
            version=OPT,
            features=OPT,
            serial=OPT,
            uptime=OPT,
            last_polled=OPT,
            last_discovered=OPT,
            status_reason=OPT,
            location_id=OPT,
            sysDescr=OPT,
            sysObjectID=OPT,
            ip=OPT,
        ),
        dict(
            display='the display name set in LibreNMS is not used',
            ignore='devices ignored in LibreNMS are not filtered out',
            os='ping-only devices are not filtered out and brands are guessed from the model only',
            hardware='no model, no faceplate layout from the model',
            version='no software version',
            features='the distribution of the Linux servers is not named',
            serial='no serial number',
            uptime='no uptime, port activity is less precise',
            last_polled='no last poll time, late polls are not detected',
            last_discovered='discovery delays are not detected',
            status_reason='no reason given for unreachable devices',
            location_id='no location',
            sysDescr='brands are guessed from the model only',
            sysObjectID='black and colour pages of the printers are not counted apart',
            ip='the management address of a device is known only when its hostname is an address',
        ),
    ),
    Table(
        'ports',
        'devices',
        dict(
            port_id=R,
            device_id=R,
            ifIndex=R,
            ifName=R,
            ifOperStatus=R,
            ifDescr=OPT,
            ifAlias=OPT,
            ifType=OPT,
            ifSpeed=OPT,
            ifDuplex=OPT,
            ifMtu=OPT,
            ifAdminStatus=OPT,
            ifVlan=OPT,
            ifTrunk=OPT,
            ifLastChange=OPT,
            ifPhysAddress=OPT,
            ifInOctets_rate=OPT,
            ifOutOctets_rate=OPT,
            ifInErrors_rate=OPT,
            ifOutErrors_rate=OPT,
            ifInUcastPkts_rate=OPT,
            ifOutUcastPkts_rate=OPT,
            poll_time=OPT,
            disabled=OPT,
            deleted=OPT,
        ),
        dict(
            ifAlias='no port descriptions',
            ifSpeed='no port speed',
            ifDuplex='half duplex is not detected',
            ifInOctets_rate='no traffic',
            ifOutOctets_rate='no traffic',
            ifInErrors_rate='no error rates',
            ifOutErrors_rate='no error rates',
            ifLastChange='port activity is less precise',
            deleted='ports deleted in LibreNMS are shown',
        ),
    ),
    Table(
        'links',
        'neighbours',
        dict(
            local_device_id=R,
            local_port_id=R,
            remote_port=R,
            protocol=OPT,
            remote_hostname=OPT,
            remote_platform=OPT,
            remote_version=OPT,
            remote_device_id=OPT,
            remote_port_id=OPT,
        ),
        dict(
            remote_device_id='neighbours are not matched with devices of LibreNMS: no links between switches',
            remote_hostname='neighbours have no name',
            remote_platform='neighbours have no platform',
            remote_version='a switch LibreNMS does not follow is not recognised by what it announces',
        ),
    ),
    Table(
        'ports_fdb',
        'mac_tables',
        dict(device_id=R, port_id=R, mac_address=R, updated_at=OPT),
        dict(updated_at='old MAC entries are not aged out and devices have no last-seen time'),
    ),
    Table(
        'ipv4_mac',
        'arp',
        dict(mac_address=R, ipv4_address=R, device_id=OPT, port_id=OPT),
        dict(
            device_id='the devices providing ARP tables are unknown',
            port_id='the link between two firewalls of a pair is not recognised',
        ),
    ),
    Table(
        'ports_vlans',
        'vlans',
        dict(device_id=R, port_id=R, vlan=R, untagged=OPT),
        dict(untagged='tagged and untagged VLANs are not told apart'),
    ),
    Table('vlans', 'vlan_names', dict(vlan_vlan=R, vlan_name=R)),
    Table(
        'ports_stp',
        'stp',
        dict(device_id=R, port_id=R, state=R, designatedBridge=OPT, vlan=OPT, forwardTransitions=OPT),
        dict(
            designatedBridge='links that LLDP does not report are not deduced from the spanning tree',
            vlan='the spanning tree instances (one per VLAN) are not told apart',
            forwardTransitions='ports that keep going to forwarding are not reported',
        ),
    ),
    Table(
        'stp',
        'stp_bridges',
        dict(device_id=R, bridgeAddress=R, topChanges=OPT, designatedRoot=OPT, priority=OPT),
        dict(
            topChanges='the topology changes of the spanning tree are not counted',
            designatedRoot='the root of the spanning tree is not known, the switch to start from when it keeps changing',
            priority='nothing says whether the root of the spanning tree was chosen',
        ),
    ),
    Table(
        'ports_statistics',
        'storms',
        dict(
            port_id=R,
            ifInBroadcastPkts_rate=R,
            ifOutBroadcastPkts_rate=OPT,
            ifInMulticastPkts_rate=OPT,
            ifInDiscards_rate=OPT,
        ),
    ),
    Table('ports_stack', 'aggregates', dict(device_id=R, high_port_id=R, low_port_id=R)),
    Table(
        'eventlog',
        'port_outages',
        dict(device_id=R, reference=R, message=R, datetime=R, type=OPT),
        dict(type='the changes of the spanning tree and of the port speeds are left out of the health report'),
    ),
    Table('syslog', 'syslog', dict(timestamp=R)),
    Table('device_outages', 'device_outages', dict(device_id=R, going_down=R, up_again=R)),
    Table(
        'processors',
        'health',
        dict(device_id=R, processor_usage=R, processor_descr=OPT),
        dict(processor_descr='the model of the processors of a server is not shown'),
    ),
    Table(
        'mempools',
        'health',
        dict(device_id=R, mempool_perc=R, mempool_deleted=OPT, mempool_class=OPT, mempool_total=OPT, mempool_used=OPT),
        dict(
            mempool_deleted='memory pools deleted in LibreNMS are counted',
            mempool_class='every memory pool counts, not only the system memory',
            mempool_total='the size of the memory of a server is not shown',
            mempool_used='the amount of cached memory of a server is not shown',
        ),
    ),
    Table(
        'sensors',
        'health',
        dict(
            device_id=R,
            sensor_class=R,
            sensor_descr=R,
            sensor_current=R,
            sensor_id=OPT,
            sensor_type=OPT,
            sensor_index=OPT,
            sensor_limit=OPT,
            sensor_limit_warn=OPT,
            sensor_limit_low=OPT,
            sensor_limit_low_warn=OPT,
            sensor_deleted=OPT,
            sensor_alert=OPT,
            group=OPT,
        ),
        dict(
            sensor_id='state sensors are not translated',
            sensor_type='the readings of a UPS are recognised by their name only',
            sensor_index='the readings of a UPS are recognised by their name only',
            sensor_limit='no high limit',
            sensor_limit_warn='no high warning limit',
            sensor_limit_low='no low limit',
            sensor_limit_low_warn='no low warning limit',
            sensor_deleted='sensors deleted in LibreNMS are shown',
            sensor_alert='sensors with alerts turned off are shown',
            group='the members of a firewall pair are not told apart',
        ),
    ),
    Table('sensors_to_state_indexes', 'sensor_states', dict(sensor_id=R, state_index_id=R)),
    Table(
        'state_translations',
        'sensor_states',
        dict(state_index_id=R, state_value=R, state_descr=R, state_generic_value=R),
    ),
    Table(
        'transceivers',
        'optics',
        dict(device_id=R, port_id=R, vendor=OPT, model=OPT, type=OPT, cable=OPT),
        dict(
            vendor='optical modules have no vendor',
            model='optical modules have no model',
            type='copper modules may be taken for optical ones',
            cable='copper modules may be taken for optical ones',
        ),
    ),
    Table(
        'storage',
        'volumes',
        dict(device_id=R, storage_descr=R, storage_size=R, storage_used=R, storage_perc=OPT),
        dict(storage_perc='the space used is computed from the sizes'),
    ),
    Table(
        'vminfo',
        'guests',
        dict(device_id=R, vmwVmDisplayName=R, vmwVmState=R, vmwVmGuestOS=OPT, vmwVmMemSize=OPT, vmwVmCpus=OPT),
        dict(
            vmwVmGuestOS='the system of the virtual machines is not shown',
            vmwVmMemSize='the memory of the virtual machines is not shown',
            vmwVmCpus='the processors of the virtual machines are not shown',
        ),
    ),
    Table('hrSystem', 'host_activity', dict(device_id=R, hrSystemNumUsers=R, hrSystemProcesses=R)),
    Table(
        'printer_supplies',
        'consumables',
        dict(device_id=R, supply_type=R, supply_descr=R, supply_current=R, supply_index=OPT),
        dict(supply_index='an alert of a printer is tied to its part by its text only'),
    ),
    Table('locations', 'locations', dict(id=R, location=R)),
    Table('vendor_ouis', 'vendors', dict(oui=R, vendor=R)),
    Table('access_points', 'wifi_controllers', dict(device_id=R)),
    Table('ipv4_networks', 'networks', dict(ipv4_network=R)),
    Table('poller_cluster', 'poller', dict(last_report=R)),
    Table('migrations', 'librenms_version', dict(id=R, migration=R)),
]
TABLE_BY_NAME = {t.name: t for t in TABLES}


@dataclasses.dataclass
class TableStatus:
    name: str
    present: bool
    missing_required: list[str]
    missing_optional: list[str]

    @property
    def usable(self) -> bool:
        return self.present and not self.missing_required


@dataclasses.dataclass
class FeatureStatus:
    id: str
    title: str
    status: str  # 'ok' | 'degraded' | 'off'
    missing: list[str]  # what turns the feature off: 'table' or 'table.column'
    effects: list[dict[str, str]]  # optional columns missing: {'column': 'table.column', 'effect': ...}


class SchemaReport:
    """Result of check(): which declared tables and columns exist, and what that means for each feature."""

    def __init__(
        self,
        columns: dict[str, set[str]],
        *,
        server_version: str = '',
        database: str = '',
        librenms_migration: str = '',
    ):
        self.columns = columns  # table -> columns present (declared tables only)
        self.server_version = server_version
        self.database = database
        self.librenms_migration = librenms_migration
        self.tables = {}
        for t in TABLES:
            cols = columns.get(t.name)
            present = cols is not None
            cols = cols or set()
            self.tables[t.name] = TableStatus(
                t.name,
                present,
                sorted(c for c, k in t.columns.items() if k == REQUIRED and c not in cols) if present else [],
                sorted(c for c, k in t.columns.items() if k == OPTIONAL and c not in cols) if present else [],
            )
        self.features = {}
        for f in FEATURES:
            missing, effects, off = [], [], False
            for t in TABLES:
                if t.feature != f.id:
                    continue
                st = self.tables[t.name]
                if not st.present:
                    missing.append(t.name)
                    off = True
                    continue
                if st.missing_required:
                    missing += [f'{t.name}.{c}' for c in st.missing_required]
                    off = True
                for c in st.missing_optional:
                    effects.append(dict(column=f'{t.name}.{c}', effect=t.effects.get(c, f'{t.name}.{c} is not used')))
            status = 'off' if off else 'degraded' if effects else 'ok'
            self.features[f.id] = FeatureStatus(f.id, f.title, status, missing, effects)

    # -- questions the query layer asks --------------------------------------------------------------------------
    def has(self, table: str, *columns: str) -> bool:
        """True when the table is usable and has all these columns (all must be declared)."""
        decl = TABLE_BY_NAME[table]
        for c in columns:
            if c not in decl.columns:
                raise KeyError(f'{table}.{c} is not declared in schema.py')
        return self.tables[table].usable and all(c in self.columns[table] for c in columns)

    def feature_on(self, feature: str) -> bool:
        return self.features[feature].status != 'off'

    @property
    def status(self) -> str:
        """'blocking' if a core feature is off, 'degraded' if anything is missing, else 'ok'."""
        if any(self.features[f.id].status == 'off' for f in FEATURES if f.core):
            return 'blocking'
        return 'ok' if all(self.features[f.id].status == 'ok' for f in FEATURES if not f.informative) else 'degraded'

    def to_dict(self) -> dict[str, Any]:
        """The `schema` document of the data contract."""
        return dict(
            status=self.status,
            database=dict(
                server_version=self.server_version, name=self.database, librenms_migration=self.librenms_migration
            ),
            features=[
                dict(id=s.id, status=s.status, missing=s.missing, effects=s.effects) for s in self.features.values()
            ],
            tables=[
                dict(
                    name=s.name,
                    present=s.present,
                    missing_required=s.missing_required,
                    missing_optional=s.missing_optional,
                )
                for s in self.tables.values()
            ],
        )

    def record(self, log: AnomalyLog) -> None:
        """One anomaly per missing thing: fatal for a core feature, error for a feature off, warning for a degraded one."""
        for f in FEATURES:
            s = self.features[f.id]
            if s.status == 'off':
                sev = 'fatal' if f.core else 'info' if f.informative else 'error'
                log.add(
                    'schema.feature_off',
                    sev,
                    f'{f.title}: off, missing {", ".join(s.missing)}',
                    source='librenms.schema',
                    subject=f.id,
                )
            elif s.status == 'degraded':
                for e in s.effects:
                    log.warning(
                        'schema.column_missing',
                        f'{e["column"]} missing: {e["effect"]}',
                        source='librenms.schema',
                        subject=e['column'],
                    )

    def text(self) -> str:
        """Human-readable report (command line)."""
        mark = {'ok': 'OK      ', 'degraded': 'DEGRADED', 'off': 'OFF     '}
        lines = [
            f'LibreNMS database: {self.database}  (server {self.server_version or "?"}'
            + (f', last LibreNMS migration {self.librenms_migration}' if self.librenms_migration else '')
            + ')',
            f'Schema check: {self.status.upper()}',
            '',
        ]
        for f in FEATURES:
            s = self.features[f.id]
            lines.append(f'  {mark[s.status]}  {f.title}')
            if s.status == 'off':
                lines.append(f'              missing: {", ".join(s.missing)}')
            for e in s.effects:
                lines.append(f'              {e["column"]} missing: {e["effect"]}')
        return '\n'.join(lines)


def check(db) -> SchemaReport:
    """Reads information_schema once (only the declared tables) and builds the report.
    A table the account may not read is absent from information_schema: it is reported missing, which is what it is."""
    names = [t.name for t in TABLES]
    rows = db.rows(
        'SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS '
        'WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (' + ', '.join(['%s'] * len(names)) + ')',
        names,
    )
    columns: dict[str, set[str]] = {}
    for r in rows:
        columns.setdefault(r['t'], set()).add(r['c'])
    migration = ''
    if {'id', 'migration'} <= columns.get('migrations', set()):
        migration = str(db.scalar('SELECT migration FROM migrations ORDER BY id DESC LIMIT 1') or '')
    return SchemaReport(
        columns,
        server_version=getattr(db, 'server_version', ''),
        database=db.settings.database if hasattr(db, 'settings') else '',
        librenms_migration=migration,
    )


def identifier(table: str, column: str | None = None) -> str:
    """Back-quoted identifier, only for declared names: the query layer never puts anything else in SQL text."""
    decl = TABLE_BY_NAME[table]
    if column is None:
        return f'`{table}`'
    if column not in decl.columns:
        raise KeyError(f'{table}.{column} is not declared in schema.py')
    return f'`{column}`'
