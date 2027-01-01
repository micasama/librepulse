"""scenario.py - regression bench - a fake but rich LibreNMS database, fully deterministic.

Builds, in memory, everything a collector run needs besides the code itself:
  - rows for the LibreNMS tables (schema: schema/librenms-schema.sql + schema/librenms-patch.sql);
  - SNMP answers for the fake `lnms snmp:walk` (PoE and MAU tables);
  - the private configuration file, the manual corrections and the collector's memory files (state from "previous runs").

Every name, address and vendor prefix is invented (documentation and private ranges only).
The clock is frozen at NOW: every timestamp below is relative to it. Each case is listed in SCENARIO.md.

micasama - GPL-3.0-or-later
"""

import datetime as dt
import json

NOW = dt.datetime(2026, 12, 1, 12, 0, 0)  # frozen clock of the bench (UTC)
NOW_TS = int(NOW.replace(tzinfo=dt.UTC).timestamp())
DAY = 86400


def ago(seconds):
    """'YYYY-MM-DD HH:MM:SS' (UTC), seconds before NOW."""
    return (NOW - dt.timedelta(seconds=seconds)).strftime('%Y-%m-%d %H:%M:%S')


# ---------------------------------------------------------------- vendors (invented prefixes, real vendor names: detection data)
VENDORS = {
    '0a': ('00163a', 'Mitel Networks Corporation'),  # phones (sure)
    '0b': ('00163b', 'Axis Communications AB'),  # cameras (sure)
    '0c': ('00163c', 'HP Inc.'),  # PCs (probable)
    '0d': ('00163d', 'Dell Inc.'),  # PCs (probable)
    '0e': ('00163f', 'Ruckus Wireless'),  # access points (sure)
    '0f': ('001640', 'TP-LINK TECHNOLOGIES CO.,LTD.'),  # unmanaged desk switch
    '10': ('001641', 'Canon Inc.'),  # printers (sure)
    '11': ('001642', 'Siemens AG'),  # building automation (sure)
    '12': ('001643', 'Raspberry Pi Trading Ltd'),  # mini-PC (sure)
    '13': ('001644', 'Hewlett Packard Enterprise'),  # servers (probable)
    '14': ('001645', 'Apple, Inc.'),  # probable PC
    '15': ('001646', 'Lenovo'),  # probable PC
    '16': ('001647', 'Ingenico'),  # payment terminal (sure)
}
OUI_MAS = ('0016480', 'Acme Imaging Systems')  # 7-hex (MA-M) prefix, made a printer by CONSTRUCTEUR_TYPE
VMWARE = '005056'  # virtualisation prefix (rule, not a vendor row)


def mac(kind, n):
    """12-hex MAC (LibreNMS storage format) of the n-th device of a vendor kind ('0a'…), 'vm', 'acme' or 'rand'."""
    if kind == 'vm':
        p = VMWARE
    elif kind == 'acme':
        return OUI_MAS[0] + f'{n:05x}'
    elif kind == 'rand':
        return 'da' + f'{n:010x}'  # locally administered: random MAC (phones, recent laptops)
    else:
        p = VENDORS[kind][0]
    return p + f'{n:06x}'


def colons(m):
    return ':'.join(m[i : i + 2] for i in range(0, 12, 2))


# ---------------------------------------------------------------- table builder
DEFAULTS = {
    'devices': dict(status_reason='', type='network', disabled=0, ignore=0, status=1, display=''),
    'links': dict(active=1, remote_version='', protocol='lldp', remote_platform=None, remote_port_id=None),
    'sensors': dict(
        sensor_oid='.1.3.6.1.4.1.99999', sensor_type='bench', poller_type='snmp', sensor_alert=1, sensor_deleted=0
    ),
    'processors': dict(
        processor_oid='.1.3.6.1.4.1.99999.1', processor_index='1', processor_type='bench', processor_descr='CPU'
    ),
    'mempools': dict(
        mempool_index='1',
        mempool_type='bench',
        mempool_descr='Memory',
        mempool_used=0,
        mempool_free=0,
        mempool_total=0,
        mempool_class='system',
        mempool_deleted=0,
    ),
    'ports_stp': dict(
        priority=128,
        enable='enabled',
        pathCost=20000,
        designatedRoot='0',
        designatedCost=0,
        designatedBridge='0',
        designatedPort=0,
        forwardTransitions=1,
    ),
    'access_points': dict(radio_number=1, type='bench', interference=0, deleted=0),
    'transceivers': dict(index='1'),
    'locations': dict(timestamp=ago(30 * DAY)),
}
KEYS = {
    'devices': 'device_id',
    'ports': 'port_id',
    'locations': 'id',
    'sensors': 'sensor_id',
    'state_indexes': 'state_index_id',
    'custom_maps': 'custom_map_id',
}


class Db:
    def __init__(self):
        self.rows = {}
        self.next = {}

    def add(self, table, **row):
        r = dict(DEFAULTS.get(table, {}), **row)
        k = KEYS.get(table)
        if k and k not in r:
            r[k] = self.next.get(table, 1)
        if k:
            self.next[table] = max(self.next.get(table, 1), r[k] + 1)
        self.rows.setdefault(table, []).append(r)
        return r.get(k) if k else None

    def sql(self):
        out = ['SET FOREIGN_KEY_CHECKS=0;']
        for t in sorted(self.rows):
            for r in self.rows[t]:
                cols = ','.join(f'`{c}`' for c in r)
                out.append(f'INSERT INTO `{t}` ({cols}) VALUES ({",".join(lit(v) for v in r.values())});')
        return '\n'.join(out) + '\n'


def lit(v):
    if v is None:
        return 'NULL'
    if isinstance(v, bool):
        return '1' if v else '0'
    if isinstance(v, (int, float)):
        return repr(v)
    return "'" + str(v).replace('\\', '\\\\').replace("'", "''") + "'"


# ---------------------------------------------------------------- scenario
class Scenario:
    def __init__(self):
        self.db = Db()
        self.snmp = {}  # device_id -> {oid: lnms table text}
        self.dns = {}  # ip -> name ('' = no PTR record)
        self.arp_memory = {}  # mac -> [ip, unix time] (collector memory of previous runs)
        self.activity = {}  # port_id -> [last seen active, tracked since, updated]
        self.ap_places = {}  # ip -> [switch file, switch name, port, port_id, unix time]
        self.neighbours = {}  # switch file -> neighbour count at previous run
        self.ifindex = {}  # port_id -> ifIndex
        self.ports_by_name = {}  # (device_id, ifName) -> port_id
        self._build()

    # --- helpers
    def device(self, hostname, sysname, **kw):
        loc = kw.pop('location', None)
        if loc:
            kw['location_id'] = self.db.add('locations', location=loc)
        kw.setdefault('last_polled', ago(120))
        kw.setdefault('last_discovered', ago(3 * 3600))
        kw.setdefault('uptime', 90 * DAY)
        return self.db.add('devices', hostname=hostname, sysName=sysname, ip=None, inserted=ago(400 * DAY), **kw)

    def port(self, dev, ifindex, name, alias=None, **kw):
        """A port row. alias None = LibreNMS default (the interface name), '' = empty description."""
        r = dict(
            ifType='ethernetCsmacd',
            ifOperStatus='up',
            ifAdminStatus='up',
            ifSpeed=1_000_000_000,
            ifDuplex='fullDuplex',
            ifMtu=1500,
            ifDescr=name,
            ifLastChange=100,
            ifInOctets_rate=0,
            ifOutOctets_rate=0,
            ifInErrors_rate=0,
            ifOutErrors_rate=0,
            ifInUcastPkts_rate=0,
            ifOutUcastPkts_rate=0,
            ifVlan='1',
            ifPhysAddress=None,
            poll_time=NOW_TS - 120,
            disabled=0,
            deleted=0,
            ignore=0,
        )
        r.update(kw)
        pid = self.db.add(
            'ports', device_id=dev, ifIndex=ifindex, ifName=name, ifAlias=name if alias is None else alias, **r
        )
        self.ifindex[pid] = ifindex
        self.ports_by_name[(dev, name)] = pid
        return pid

    def pid(self, dev, name):
        return self.ports_by_name[(dev, name)]

    def link(self, dev, port_name, remote_host, remote_port, remote_dev=0, remote_port_name=None, **kw):
        rp = self.ports_by_name.get((remote_dev, remote_port_name or remote_port)) if remote_dev else None
        self.db.add(
            'links',
            local_device_id=dev,
            local_port_id=self.pid(dev, port_name),
            remote_hostname=remote_host,
            remote_port=remote_port,
            remote_device_id=remote_dev,
            remote_port_id=rp,
            **kw,
        )

    def fdb(self, dev, port_name, macs, vlan=10, age=600):
        p = self.pid(dev, port_name)
        for m in macs:
            self.db.add(
                'ports_fdb',
                port_id=p,
                mac_address=m,
                vlan=vlan,
                device_id=dev,
                created_at=ago(30 * DAY),
                updated_at=ago(age),
            )

    def arp(self, dev, port_name, m, ip, name=''):
        self.db.add(
            'ipv4_mac', port_id=self.pid(dev, port_name), device_id=dev, mac_address=m, ipv4_address=ip, context_name=''
        )
        self.dns[ip] = name

    def vlans(self, dev, port_name, untagged=None, tagged=()):
        p = self.pid(dev, port_name)
        if untagged:
            self.db.add(
                'ports_vlans',
                device_id=dev,
                port_id=p,
                vlan=untagged,
                baseport=self.ifindex[p],
                untagged=1,
                state='forwarding',
            )
        for v in tagged:
            self.db.add(
                'ports_vlans',
                device_id=dev,
                port_id=p,
                vlan=v,
                baseport=self.ifindex[p],
                untagged=0,
                state='forwarding',
            )

    def event(self, dev, message, seconds_ago, port_name=None, type_='interface'):
        ref = self.pid(dev, port_name) if port_name else None
        self.db.add(
            'eventlog', device_id=dev, datetime=ago(seconds_ago), message=message, type=type_, reference=ref, severity=3
        )

    def sensor(self, dev, cls, descr, current, **kw):
        kw.setdefault('sensor_index', str(self.db.next.get('sensors', 1)))
        return self.db.add(
            'sensors',
            device_id=dev,
            sensor_class=cls,
            sensor_descr=descr,
            sensor_current=current,
            **kw,
        )

    def state_sensor(self, dev, descr, value, index_id, **kw):
        sid = self.sensor(dev, 'state', descr, value, **kw)
        self.db.add('sensors_to_state_indexes', sensor_id=sid, state_index_id=index_id)

    def walk(self, dev, oid, rows):
        """Fake `lnms snmp:walk -i -o values` table for a device and OID."""
        width = max([len(o) for o, _ in rows] + [3]) + 2
        lines = [
            f'device-{dev}:',
            '+' + '-' * width + '+-------+',
            '| OID'.ljust(width + 1) + '| Value |',
            '+' + '-' * width + '+-------+',
        ]
        lines += [f'| {o}'.ljust(width + 1) + f'| {v} |' for o, v in rows]
        lines.append('+' + '-' * width + '+-------+')
        self.snmp.setdefault(str(dev), {})[oid] = '\n'.join(lines) + '\n'

    # --- the network
    def _build(self):
        db = self.db
        for _kind, (oui, vendor) in sorted(VENDORS.items()):
            db.add('vendor_ouis', oui=oui, vendor=vendor)
        db.add('vendor_ouis', oui=OUI_MAS[0], vendor=OUI_MAS[1])
        # state translations used by the health sensors (generic: 0 ok, 1 warning, 2 critical, 3 unknown)
        psu = db.add('state_indexes', state_name='benchPowerStatus')
        for v, d, g in ((1, 'active', 0), (2, 'deactive', 2), (3, 'failed', 2), (4, 'absent', 3)):
            db.add('state_translations', state_index_id=psu, state_descr=d, state_value=v, state_generic_value=g)
        stk = db.add('state_indexes', state_name='benchStackPort')
        for v, d, g in ((1, 'up', 0), (2, 'down', 2)):
            db.add('state_translations', state_index_id=stk, state_descr=d, state_value=v, state_generic_value=g)
        for net in (
            '10.98.0.0/24',
            '10.98.10.0/24',
            '10.98.20.0/24',
            '10.98.30.0/24',
            '10.98.40.0/24',
            '10.99.0.0/24',
            '127.0.0.0/8',
        ):
            db.add('ipv4_networks', ipv4_network=net, context_name='')

        # ===== core-1: IRF stack, 2 members, 24 copper + 4 SFP+ each
        core = self.device(
            '10.98.0.1',
            'core-1',
            os='comware',
            hardware='5130 24G 4SFP+ EI',
            version='7.1.070',
            serial='BENCH-CORE-1',
            location='Building A, server room',
            display='core-1',
            sysDescr='Comware Software, Version 7.1.070',
        )
        idx = 1
        for m in (1, 2):
            for n in range(1, 25):
                self.port(core, idx, f'GigabitEthernet{m}/0/{n}', ifLastChange=50_000)
                idx += 1
            for n in range(25, 29):
                self.port(core, idx, f'Ten-GigabitEthernet{m}/0/{n}', ifSpeed=10_000_000_000, ifLastChange=50_000)
                idx += 1
        self.port(
            core, 900, 'Bridge-Aggregation1', alias='to sw-hq-stack', ifType='ieee8023adLag', ifSpeed=20_000_000_000
        )
        self.port(core, 901, 'Vlan-interface10', ifType='l3ipvlan')
        self.port(core, 902, 'InLoopBack0', ifType='softwareLoopback')
        self.port(core, 903, 'NULL0', ifType='other')
        self.port(core, 904, 'M-GigabitEthernet0/0/0', alias='', ifType='ethernetCsmacd')  # management port: not drawn
        self.port(core, 905, 'Ten-GigabitEthernet1/0/25.10', ifType='l2vlan')  # sub-interface: ignored

        # ===== sw-hq-stack: IRF stack, 3 members, 48 copper PoE + 4 SFP+ each
        hq = self.device(
            '10.98.0.2',
            'sw-hq-stack',
            os='comware',
            hardware='5130 48G PoE+ 4SFP+ (370W) EI',
            version='7.1.070',
            serial='BENCH-HQ-STACK',
            location='Building A, floor 1',
            sysDescr='Comware Software, Version 7.1.070',
        )
        idx = 1
        for m in (1, 2, 3):
            for n in range(1, 49):
                self.port(hq, idx, f'GigabitEthernet{m}/0/{n}', alias='', ifVlan='10', ifLastChange=200_000)
                idx += 1
            for n in range(49, 53):
                self.port(
                    hq,
                    idx,
                    f'Ten-GigabitEthernet{m}/0/{n}',
                    alias='',
                    ifSpeed=10_000_000_000,
                    ifOperStatus='down',
                    ifLastChange=200_000,
                )
                idx += 1
        self.port(hq, 900, 'Bridge-Aggregation1', alias='uplink core', ifType='ieee8023adLag', ifSpeed=20_000_000_000)

        # ===== sw-hq-1: ProCurve with dual-personality ports 21-24 (copper or SFP), trunk Trk1, named VLAN interfaces
        pc = self.device(
            '10.98.0.3',
            'sw-hq-1',
            os='procurve',
            hardware='2920-24G-PoE+ Switch(J9727A)',
            version='WB.16.10.0025',
            serial='BENCH-HQ-1',
            location='Building A, floor 2',
            sysDescr='HP J9727A 2920-24G-PoE+ Switch, revision WB.16.10',
        )
        for n in range(1, 25):
            self.port(pc, n, str(n), alias='', ifVlan='10', ifLastChange=1_000)
        self.port(pc, 289, 'Trk1', alias='to core', ifType='ieee8023adLag', ifSpeed=2_000_000_000)
        self.port(pc, 300, 'DEFAULT_VLAN', ifType='propVirtual')
        self.port(pc, 301, 'SERVERS 2', ifType='l3ipvlan')  # would read as "port 2" without the ifType rule
        self.port(pc, 302, '402', ifType='l2vlan')  # VLAN named with digits only

        # ===== sw-site-1: FastEthernet access switch, gigabit uplinks, CDP towards the core
        cs = self.device(
            '10.98.30.2',
            'sw-site-1',
            os='ios',
            hardware='WS-C2960-24TT-L',
            version='15.0(2)SE11',
            serial='BENCH-SITE-1',
            location='Remote site 1',
            sysDescr='Cisco IOS Software, C2960 Software (C2960-LANBASEK9-M), Version 15.0(2)SE11',
        )
        for n in range(1, 25):
            self.port(cs, n, f'FastEthernet0/{n}', alias='', ifSpeed=100_000_000, ifVlan='10', ifLastChange=5_000)
        self.port(cs, 25, 'GigabitEthernet0/1', alias='uplink core', ifLastChange=5_000)
        self.port(cs, 26, 'GigabitEthernet0/2', alias='', ifOperStatus='down', ifLastChange=5_000)
        self.port(cs, 100, 'Vlan1', ifType='propVirtual')

        # ===== sw-site-2: unreachable (ICMP), ports kept from its last poll
        down = self.device(
            '10.98.30.3',
            'sw-site-2',
            os='comware',
            hardware='',
            version='5.20',
            sysDescr='HP 1920-8G Switch Software Version 5.20.99, Release 1116',
            status=0,
            status_reason='icmp',
            last_polled=ago(2 * DAY),
            location='Hangzhou, China',
        )  # LibreNMS placeholder location
        for n in range(1, 11):
            self.port(down, n, f'GigabitEthernet1/0/{n}', alias='', ifOperStatus='up' if n in (1, 9) else 'down')

        # ===== sw-dc-1: modern 48-port with 10/25G servers and virtual machines
        cx = self.device(
            '10.98.10.2',
            'sw-dc-1',
            os='arubaos-cx',
            hardware='6300M 48G 4SFP56',
            version='FL.10.13',
            serial='BENCH-DC-1',
            location='Building B, data centre',
            sysDescr='Aruba 6300M 48G FL.10.13',
        )
        for n in range(1, 53):
            self.port(
                cx,
                n,
                f'1/1/{n}',
                alias='',
                ifSpeed=1_000_000_000 if n <= 48 else 25_000_000_000,
                ifVlan='20',
                ifOperStatus='up' if n <= 6 or n >= 49 else 'down',
                ifLastChange=10_000,
            )
        self.port(cx, 1001, 'lag1', alias='to core', ifType='ieee8023adLag', ifSpeed=50_000_000_000)
        self.port(cx, 1002, 'mgmt', alias='')

        # ===== sw-annex-1: small switch whose LLDP table came back empty (neighbours lost)
        an = self.device(
            '10.98.40.2',
            'sw-annex-1',
            os='comware',
            hardware='5130 24G 4SFP+ EI',
            version='7.1.070',
            serial='BENCH-ANNEX-1',
        )
        for n in range(1, 25):
            self.port(an, n, f'GigabitEthernet1/0/{n}', alias='', ifVlan='10', ifOperStatus='up' if n <= 4 else 'down')
        for n in range(25, 29):
            self.port(
                an,
                n + 100,
                f'Ten-GigabitEthernet1/0/{n}',
                alias='',
                ifSpeed=10_000_000_000,
                ifOperStatus='up' if n == 25 else 'down',
            )

        # ===== devices that are not followed as switches
        self.device('10.98.40.9', 'sw-ping-only', os='ping', hardware='')  # ping only: never a switch
        self.device('10.98.40.10', 'sw-disabled', os='comware', disabled=1)
        self.device('10.98.40.11', 'sw-ignored', os='comware', ignore=1)
        fw = self.device('10.98.0.254', 'fw-1', type='firewall', os='fortigate', hardware='FortiGate 100F')
        self.port(fw, 1, 'port1', alias='to core')
        self.port(fw, 2, 'port2', alias='wan')
        srv = self.device('10.98.10.10', 'srv-1', type='server', os='linux', hardware='Generic x86')
        self.port(srv, 2, 'eth0', alias='')
        wlc = self.device('10.98.10.20', 'wlc-1', type='wireless', os='generic', hardware='Wireless controller')
        self.port(wlc, 1, 'eth0', alias='')
        self.device('10.98.20.50', 'prn-hall', type='printer', os='ping', hardware='')
        aps = {}
        for host, sysname, display, status, reason in (
            ('10.98.20.11', 'ap-hall', 'AP Hall', 1, ''),  # located by ARP + MAC table
            ('10.98.20.12', 'ap-office', '', 0, 'icmp'),  # offline: last place from memory
            ('10.98.30.11', '10.98.30.11', '', 1, ''),  # announces itself in LLDP (name from LLDP)
            ('10.98.20.14', 'ap-lost', '{{ $sysName }}', 1, ''),  # online, never seen on a switch
            ('10.98.20.15', 'ap-storeroom', '', 0, 'icmp'),
        ):  # offline, never located
            aps[sysname] = self.device(
                host,
                sysname,
                type='wireless',
                os='ping',
                hardware='',
                display=display,
                status=status,
                status_reason=reason,
            )
        for i, name in enumerate(('ap-hall', 'ap-office', 'ap-site')):
            db.add('access_points', device_id=wlc, name=name, mac_addr=colons(mac('0e', i + 1)), channel=36)

        # ===== links (LLDP / CDP), seen from both ends when both are followed
        # core <-> sw-hq-stack: aggregate of two 10G members, one per stack member
        self.link(
            core,
            'Ten-GigabitEthernet1/0/25',
            'sw-hq-stack',
            'Ten-GigabitEthernet1/0/49',
            hq,
            remote_platform='Comware 7.1',
        )
        self.link(
            core,
            'Ten-GigabitEthernet2/0/25',
            'sw-hq-stack',
            'Ten-GigabitEthernet2/0/49',
            hq,
            remote_platform='Comware 7.1',
        )
        self.link(hq, 'Ten-GigabitEthernet1/0/49', 'core-1', 'Ten-GigabitEthernet1/0/25', core)
        self.link(hq, 'Ten-GigabitEthernet2/0/49', 'core-1', 'Ten-GigabitEthernet2/0/25', core)
        for name in ('Ten-GigabitEthernet1/0/49', 'Ten-GigabitEthernet2/0/49'):
            p = db.rows['ports'][self.pid(hq, name) - 1]
            p.update(
                ifOperStatus='up',
                ifInOctets_rate=150_000_000,
                ifOutOctets_rate=40_000_000,
                ifInUcastPkts_rate=120_000,
                ifOutUcastPkts_rate=60_000,
                ifAlias='uplink core',
            )
        # the ports of these aggregates are known to LibreNMS (upper layer in low_port_id); those of the other switches
        # are not: deduced on sw-hq-stack (description, speeds), unknown on sw-hq-1
        for dev, whole, names in (
            (core, 'Bridge-Aggregation1', ('Ten-GigabitEthernet1/0/25', 'Ten-GigabitEthernet2/0/25')),
            (cx, 'lag1', ('1/1/49', '1/1/50')),
        ):
            for name in names:
                high, low = self.pid(dev, name), self.pid(dev, whole)
                db.add(
                    'ports_stack',
                    device_id=dev,
                    high_ifIndex=self.ifindex[high],
                    high_port_id=high,
                    low_ifIndex=self.ifindex[low],
                    low_port_id=low,
                    ifStackStatus='active',
                )
        # core <-> sw-dc-1: 25G aggregate
        self.link(core, 'Ten-GigabitEthernet1/0/26', 'sw-dc-1', '1/1/49', cx)
        self.link(cx, '1/1/49', 'core-1', 'Ten-GigabitEthernet1/0/26', core)
        self.link(cx, '1/1/50', 'core-1', 'Ten-GigabitEthernet2/0/26', core)  # seen from one end only
        # core <-> sw-hq-1: dual-personality port 24 used with an SFP
        self.link(core, 'GigabitEthernet1/0/24', 'sw-hq-1', '24', pc)
        self.link(pc, '24', 'core-1', 'GigabitEthernet1/0/24', core)
        # core <-> sw-site-1: CDP from the Cisco side, LLDP from the core
        self.link(core, 'GigabitEthernet2/0/24', 'sw-site-1', 'GigabitEthernet0/1', cs)
        self.link(
            cs,
            'GigabitEthernet0/1',
            'core-1.example.net',
            'GigabitEthernet2/0/24',
            core,
            protocol='cdp',
            remote_platform='HPE 5130 24G 4SFP+ EI',
        )
        # core <-> sw-site-2 (unreachable): link down, real outages
        self.link(core, 'GigabitEthernet1/0/23', 'sw-site-2', 'GigabitEthernet1/0/1', down)
        # core <-> firewall and server: known to LibreNMS but not switches (extra nodes on the map)
        self.link(core, 'Ten-GigabitEthernet1/0/28', 'fw-1', 'port1', fw, remote_platform='FortiGate 100F')
        self.link(cx, '1/1/1', 'srv-1', 'eth0', srv, remote_platform='Linux 6.1')
        # neighbours unknown to LibreNMS
        self.link(pc, '7', 'mini-switch', 'gi1', 0, remote_platform='Unmanaged L2')  # network: alert-worthy, not on map
        self.link(pc, '5', 'linux-box', 'enp3s0', 0, remote_platform='Linux')  # VOISINS_NON_RESEAU: not network
        # end devices announcing themselves in LLDP with their MAC as port id
        self.link(cs, 'FastEthernet0/7', 'mitel-6920', colons(mac('0a', 1)), 0, remote_platform='Mitel 6920')
        self.link(cs, 'FastEthernet0/8', '', colons(mac('0e', 3)), 0, remote_platform='Ruckus R550 access point')
        self.link(cs, 'FastEthernet0/9', 'axis-cam-entry', colons(mac('0b', 1)), 0, remote_platform='AXIS P3245')
        # sw-annex-1 had 4 neighbours at the previous run and has none now (vp)
        self.neighbours['sw-annex-1'] = 4
        self.neighbours['sw-dc-1'] = 2

        # ===== traffic, errors, speeds (core and access)
        P = {r['port_id']: r for r in db.rows['ports']}

        def upd(dev, name, **kw):
            P[self.pid(dev, name)].update(kw)

        upd(
            core,
            'Ten-GigabitEthernet1/0/25',
            ifAlias='uplink sw-hq-stack',
            ifInOctets_rate=40_000_000,
            ifOutOctets_rate=150_000_000,
            ifInUcastPkts_rate=60_000,
            ifOutUcastPkts_rate=120_000,
        )
        upd(
            core,
            'Ten-GigabitEthernet1/0/26',
            ifAlias='* sw-dc-1 *',
            ifSpeed=25_000_000_000,
            ifInOctets_rate=900_000_000,
            ifOutOctets_rate=2_900_000_000,
            ifInUcastPkts_rate=400_000,
            ifOutUcastPkts_rate=800_000,
            ifInErrors_rate=3.5,
        )
        upd(
            core,
            'GigabitEthernet1/0/23',
            ifAlias='to sw-site-2',
            ifOperStatus='down',
            ifLastChange=90 * DAY * 100 - 7200 * 100,
            ifInErrors_rate=4321.0,
        )  # errors frozen at the last active poll
        upd(core, 'GigabitEthernet1/0/24', ifAlias='sw-hq-1')
        upd(core, 'GigabitEthernet2/0/24', ifAlias='sw-site-1 (fibre)')
        upd(core, 'Ten-GigabitEthernet1/0/28', ifAlias='firewall')
        upd(
            core, 'GigabitEthernet1/0/5', ifAlias='GigabitEthernet1/0/5 Interface'
        )  # Comware default description: hidden
        upd(core, 'GigabitEthernet1/0/6', ifAlias='nas backup')  # critical word in description
        upd(
            core, 'GigabitEthernet1/0/7', ifAlias='<b>office</b> "quoted"', ifSpeed=10_000_000, ifDuplex='halfDuplex'
        )  # 10 Mb/s
        upd(core, 'GigabitEthernet1/0/8', ifSpeed=100_000_000)  # 100 Mb/s on a gigabit port
        upd(
            core,
            'GigabitEthernet1/0/9',
            ifInErrors_rate=12.5,
            ifOutErrors_rate=0.5,
            ifInUcastPkts_rate=1_000,
            ifOutUcastPkts_rate=1_000,
        )
        upd(core, 'GigabitEthernet1/0/10', ifAdminStatus='down', ifOperStatus='down', ifAlias='disabled by admin')
        for n in range(11, 23):
            upd(core, f'GigabitEthernet1/0/{n}', ifOperStatus='down')
        for n in range(1, 24):
            upd(core, f'GigabitEthernet2/0/{n}', ifOperStatus='down' if n > 3 else 'up')
        for n in (27, 28):
            upd(core, f'Ten-GigabitEthernet2/0/{n}', ifOperStatus='down')
        upd(core, 'Ten-GigabitEthernet1/0/27', ifOperStatus='down')
        upd(core, 'Ten-GigabitEthernet2/0/26', ifSpeed=25_000_000_000, ifAlias='sw-dc-1')
        db.add(
            'transceivers',
            device_id=core,
            port_id=self.pid(core, 'Ten-GigabitEthernet1/0/25'),
            vendor='GENERIC',
            model='SFP-10G-SR',
        )
        db.add(
            'transceivers',
            device_id=core,
            port_id=self.pid(core, 'Ten-GigabitEthernet1/0/26'),
            vendor='GENERIC',
            model='SFP28-25G-SR',
        )
        db.add(
            'transceivers',
            device_id=core,
            port_id=self.pid(core, 'GigabitEthernet2/0/24'),
            vendor='',
            model='SFP-1G-LX',
            index='2',
        )

        # sw-hq-stack: access ports, mostly PCs and phones; member 3 mostly unused
        for m in (1, 2, 3):
            for n in range(1, 49):
                name = f'GigabitEthernet{m}/0/{n}'
                up = (m < 3 and n <= 30) or (m == 3 and n <= 4)
                upd(
                    hq,
                    name,
                    ifOperStatus='up' if up else 'down',
                    ifInOctets_rate=(m * 1000 + n) * 125 if up else 0,
                    ifOutOctets_rate=(m * 1000 + n) * 250 if up else 0,
                    ifInUcastPkts_rate=50 if up else 0,
                    ifOutUcastPkts_rate=60 if up else 0,
                )
        upd(hq, 'GigabitEthernet1/0/1', ifAlias='reception')
        upd(hq, 'GigabitEthernet2/0/10', ifAlias='meeting room')  # flapping port (real outages)
        upd(hq, 'GigabitEthernet1/0/40', ifAlias='wifi hall')  # access point port, critical by description
        upd(hq, 'GigabitEthernet1/0/40', ifOperStatus='up')
        upd(hq, 'GigabitEthernet1/0/41', ifAlias='wifi office', ifOperStatus='down')

        # sw-hq-1 (ProCurve)
        for n in range(1, 25):
            upd(pc, str(n), ifOperStatus='up' if n <= 12 or n in (21, 22, 24) else 'down')
        upd(pc, '3', ifAlias='printer floor 2')
        upd(pc, '5', ifAlias='lab bench')
        upd(pc, '7', ifAlias='unmanaged switch room 12')
        upd(pc, '11', ifSpeed=100_000_000)  # 2920 is gigabit: slow port flagged
        upd(pc, '21', ifAlias='fibre to annex')
        upd(pc, '22', ifAlias='')
        upd(pc, '24', ifAlias='uplink core')
        upd(pc, '23', ifAdminStatus='down')

        # sw-site-1 (Cisco): 100 Mb/s is the normal speed of FastEthernet, never flagged
        for n in range(1, 25):
            upd(cs, f'FastEthernet0/{n}', ifOperStatus='up' if n <= 14 else 'down')
        upd(cs, 'FastEthernet0/5', ifAlias='desk switch suspected')
        upd(cs, 'FastEthernet0/6', ifAlias='')
        upd(cs, 'FastEthernet0/7', ifAlias='phone')
        upd(cs, 'FastEthernet0/8', ifAlias='wifi corridor')
        upd(cs, 'FastEthernet0/9', ifAlias='camera entry')
        upd(cs, 'FastEthernet0/10', ifSpeed=10_000_000, ifDuplex='halfDuplex')

        # sw-dc-1: servers, VM hosts
        upd(
            cx,
            '1/1/1',
            ifAlias='srv-1',
            ifSpeed=10_000_000_000,
            ifInOctets_rate=500_000_000,
            ifOutOctets_rate=200_000_000,
        )
        upd(cx, '1/1/2', ifAlias='esx-01 vmnic0', ifSpeed=10_000_000_000)
        upd(cx, '1/1/3', ifAlias='esx-02 vmnic0', ifSpeed=10_000_000_000)
        upd(cx, '1/1/49', ifAlias='core-1', ifInOctets_rate=2_900_000_000, ifOutOctets_rate=900_000_000)
        upd(cx, '1/1/50', ifAlias='core-1')
        upd(cx, '1/1/51', ifOperStatus='down')
        upd(cx, '1/1/52', ifOperStatus='down', ifAdminStatus='down')

        # ===== spanning tree, VLANs
        db.add('ports_stp', device_id=pc, port_id=self.pid(pc, '24'), vlan=1, port_index=24, state='forwarding')
        db.add('ports_stp', device_id=pc, port_id=self.pid(pc, '7'), vlan=1, port_index=7, state='blocking')
        for dev, names in (
            (
                core,
                [
                    'Ten-GigabitEthernet1/0/25',
                    'Ten-GigabitEthernet2/0/25',
                    'Ten-GigabitEthernet1/0/26',
                    'GigabitEthernet1/0/24',
                    'GigabitEthernet2/0/24',
                ],
            ),
            (hq, ['Ten-GigabitEthernet1/0/49', 'Ten-GigabitEthernet2/0/49']),
            (pc, ['24']),
            (cs, ['GigabitEthernet0/1']),
            (cx, ['1/1/49', '1/1/50']),
        ):
            for n in names:
                self.vlans(dev, n, untagged=1, tagged=(10, 20, 30, 99))
        for m in (1, 2):
            for n in range(1, 31):
                self.vlans(hq, f'GigabitEthernet{m}/0/{n}', untagged=10, tagged=(30,) if n % 3 == 0 else ())
        for n in range(1, 13):
            self.vlans(pc, str(n), untagged=10)
        for n in range(1, 15):
            self.vlans(cs, f'FastEthernet0/{n}', untagged=10 if n != 7 else 30)
        for n in range(1, 7):
            self.vlans(cx, f'1/1/{n}', untagged=20)
        for dev, names in (
            (core, {1: 'default', 10: 'USERS', 20: 'SERVERS', 30: 'VOICE', 99: 'MGMT'}),
            (hq, {1: 'default', 10: 'USERS', 30: 'VOICE', 99: 'MGMT'}),
            (pc, {1: 'DEFAULT_VLAN', 10: 'Users', 30: 'VOICE', 99: 'MGMT'}),
            (cs, {1: 'default', 10: 'USERS', 30: 'VOICE'}),
            (cx, {1: 'default', 20: 'SERVERS', 99: 'MGMT'}),
        ):
            for v, n in names.items():
                db.add('vlans', device_id=dev, vlan_vlan=v, vlan_domain=1, vlan_name=n, vlan_type='ethernet')

        # ===== end devices: MAC tables, ARP, DNS names
        # sw-hq-stack members 1-2 ports 1-30: PCs (names from naming rules), phones on every third port
        k = 0
        for m in (1, 2):
            for n in range(1, 31):
                k += 1
                name = f'GigabitEthernet{m}/0/{n}'
                kind = '0c' if k % 2 else '0d'
                pc_mac, ip = mac(kind, k), f'10.98.20.{100 + k}'
                self.fdb(hq, name, [pc_mac])
                self.arp(
                    core, 'Ten-GigabitEthernet1/0/25', pc_mac, ip, f'pc-{1000 + k}' if k % 5 else f'desktop-a{k:03d}'
                )
                if n % 3 == 0:
                    ph = mac('0a', 100 + k)
                    self.fdb(hq, name, [ph], vlan=30)
                    self.arp(core, 'Ten-GigabitEthernet1/0/25', ph, f'10.98.21.{k}', '')
        # same PCs also learnt on the uplinks (more than 30 MACs: links, not detailed)
        upl = [r['mac_address'] for r in db.rows['ports_fdb'] if r['device_id'] == hq]
        self.fdb(hq, 'Ten-GigabitEthernet1/0/49', [mac('13', 900 + i) for i in range(5)])  # core-side MACs
        self.fdb(core, 'Ten-GigabitEthernet1/0/25', upl)
        # member 3: a laptop with a random MAC, a VM, a payment terminal, a manual correction
        self.fdb(hq, 'GigabitEthernet3/0/1', [mac('rand', 1)])
        self.arp(core, 'Ten-GigabitEthernet1/0/25', mac('rand', 1), '10.98.20.201', '')
        self.fdb(hq, 'GigabitEthernet3/0/2', [mac('16', 1)])
        self.arp(core, 'Ten-GigabitEthernet1/0/25', mac('16', 1), '10.98.20.202', 'pos-shop')
        self.fdb(hq, 'GigabitEthernet3/0/3', [mac('acme', 1)])  # Acme Imaging -> printer (CONSTRUCTEUR_TYPE)
        self.arp(
            core, 'Ten-GigabitEthernet1/0/25', mac('acme', 1), '10.98.20.203', 'host-10-98-20-203'
        )  # fabricated PTR
        self.fdb(hq, 'GigabitEthernet3/0/4', [mac('15', 1)])  # manual correction (see manual())
        self.arp(core, 'Ten-GigabitEthernet1/0/25', mac('15', 1), '10.98.20.204', 'lab-07')
        # access points: ap-hall on GE1/0/40 found through ARP + MAC table; ap-office remembered; clients behind ap-hall
        self.fdb(hq, 'GigabitEthernet1/0/40', [mac('0e', 1), mac('14', 1), mac('rand', 2)])
        self.arp(core, 'Ten-GigabitEthernet1/0/25', mac('0e', 1), '10.98.20.11', 'ap-hall')
        self.arp(core, 'Ten-GigabitEthernet1/0/25', mac('14', 1), '10.98.20.240', 'macbook-guest')
        self.arp_memory[mac('0e', 2)] = ['10.98.20.12', NOW_TS - 5 * DAY]  # ap-office: only in the ARP memory
        self.arp_memory[mac('0c', 999)] = ['10.98.20.99', NOW_TS - 40 * DAY]  # older than 30 days: forgotten
        self.dns['10.98.20.12'] = 'ap-office'
        self.dns['10.98.20.99'] = 'old-pc'
        self.ap_places['10.98.20.12'] = [
            'sw-hq-stack',
            'sw-hq-stack',
            'GE1/0/41',
            self.pid(hq, 'GigabitEthernet1/0/41'),
            NOW_TS - 6 * DAY,
        ]
        self.ap_places['10.98.20.13'] = [
            'sw-hq-1',
            'sw-hq-1',
            '20',
            self.pid(pc, '20'),
            NOW_TS - 120 * DAY,
        ]  # older than 90 days
        # stale MAC entry (> 7 days): not counted
        self.fdb(hq, 'GigabitEthernet2/0/31', [mac('0c', 500)], age=10 * DAY)
        self.dns['10.98.20.11'] = 'ap-hall'

        # sw-hq-1 (ProCurve): printers, a lab bench, an unmanaged switch with several vendors, mixed ports
        self.fdb(pc, '1', [mac('10', 1)])
        self.arp(fw, 'port1', mac('10', 1), '10.98.20.51', 'mfp0001')  # printer by default hostname
        self.fdb(pc, '2', [mac('11', 1)])
        self.arp(fw, 'port1', mac('11', 1), '10.98.20.52', 'desktop-b001')  # name says PC, vendor says automation
        self.fdb(pc, '3', [mac('10', 2)])
        self.arp(fw, 'port1', mac('10', 2), '10.98.20.50', 'prn-hall')  # followed by LibreNMS (printer)
        self.fdb(pc, '4', [mac('12', 1)])
        self.arp(fw, 'port1', mac('12', 1), '10.98.20.53', '')
        self.fdb(pc, '5', [mac('0d', 300)])
        self.arp(fw, 'port1', mac('0d', 300), '10.98.20.54', 'linux-box')
        self.fdb(pc, '7', [mac('0f', 1), mac('0c', 301), mac('0d', 301), mac('15', 301)])  # desk switch: TP-Link seen
        for i, m in enumerate([mac('0c', 301), mac('0d', 301), mac('15', 301)]):
            self.arp(fw, 'port1', m, f'10.98.20.{60 + i}', f'pc-{2000 + i}')
        self.fdb(
            pc, '8', [mac('0c', 310), mac('0d', 311), mac('15', 312), mac('14', 313), mac('12', 314)]
        )  # 5 MACs, 5 vendors
        self.fdb(pc, '9', [mac('0c', 320), mac('0d', 321), mac('0c', 322)])  # 3 MACs, 2 vendors
        self.fdb(pc, '10', [mac('0a', 330), mac('0a', 331), mac('0c', 332)])  # 2 phones + PC
        self.fdb(pc, '11', [mac('0c', 340)])
        self.arp(fw, 'port1', mac('0c', 340), '10.98.20.70', 'pc-3001')
        self.fdb(pc, '12', [mac('vm', 1)])
        self.arp(fw, 'port1', mac('vm', 1), '10.98.10.101', 'vm-app-1')
        self.fdb(pc, '21', [mac('0c', 350)])
        self.fdb(pc, '22', [mac('0d', 351)])
        self.fdb(pc, '24', [mac('13', 900 + i) for i in range(40)])  # uplink: > 30 MACs

        # sw-site-1 (Cisco): phone, AP and camera announced in LLDP, a desk switch, false outages
        self.fdb(cs, 'FastEthernet0/1', [mac('0c', 400)])
        self.arp(fw, 'port1', mac('0c', 400), '10.98.30.101', 'pc-4001')
        self.fdb(cs, 'FastEthernet0/5', [mac('0f', 2), mac('0c', 401), mac('0d', 402)])
        self.fdb(cs, 'FastEthernet0/6', [mac('0a', 403), mac('0a', 404), mac('0a', 405)])  # 3 phones: desk switch
        self.fdb(cs, 'FastEthernet0/7', [mac('0a', 1)], vlan=30)
        self.fdb(cs, 'FastEthernet0/8', [mac('0e', 3), mac('rand', 3), mac('0c', 406)])  # AP + its Wi-Fi clients
        self.arp(fw, 'port1', mac('0e', 3), '10.98.30.11', '')
        self.fdb(cs, 'FastEthernet0/9', [mac('0b', 1)])
        self.arp(fw, 'port1', mac('0b', 1), '10.98.30.12', 'axis-accc8e000001')
        self.fdb(cs, 'GigabitEthernet0/1', [mac('13', 950 + i) for i in range(35)])

        # sw-dc-1: server known to LibreNMS, VM hosts
        self.fdb(cx, '1/1/1', [mac('13', 1)])
        self.arp(fw, 'port1', mac('13', 1), '10.98.10.10', 'srv-1')
        self.fdb(cx, '1/1/2', [mac('13', 2)] + [mac('vm', 10 + i) for i in range(4)])
        for i in range(4):
            self.arp(fw, 'port1', mac('vm', 10 + i), f'10.98.10.{110 + i}', f'vm-{i + 1:02d}')
        self.fdb(cx, '1/1/3', [mac('13', 3)] + [mac('vm', 20 + i) for i in range(40)])  # > 30 VMs: not detailed
        self.fdb(cx, '1/1/4', [mac('12', 2)])  # no IP known

        # sw-annex-1: a couple of PCs
        self.fdb(an, 'GigabitEthernet1/0/1', [mac('0c', 600)])
        self.arp(fw, 'port1', mac('0c', 600), '10.98.40.101', 'pc-6001')
        self.fdb(an, 'GigabitEthernet1/0/2', [mac('0d', 601)])
        self.arp(fw, 'port1', mac('0d', 601), '10.98.40.102', 'pc-6002')

        # names of the switches themselves and of the other devices
        for ip, n in (
            ('10.98.0.1', 'core-1'),
            ('10.98.0.2', 'sw-hq-stack'),
            ('10.98.0.254', 'fw-1'),
            ('10.98.20.14', 'ap-lost'),
            ('10.98.20.15', ''),
            ('10.98.30.11', ''),
        ):
            self.dns.setdefault(ip, n)

        # ===== events: real and false outages
        # real: "ifOperStatus: up -> down"
        for h in (2, 5, 9):
            self.event(core, 'ifOperStatus: up -> down', h * 3600, 'GigabitEthernet1/0/23')
        for i in range(12):
            self.event(hq, 'ifOperStatus: up -> down', 1800 + i * 5400, 'GigabitEthernet2/0/10')
            self.event(
                hq, 'ifOperStatus: down -> up', 1700 + i * 5400, 'GigabitEthernet2/0/10'
            )  # recovery: not an outage
        self.event(hq, 'ifOperStatus: up -> down', 30 * 3600, 'GigabitEthernet3/0/20')  # 30 h ago: outside 24 h
        self.event(hq, 'ifOperStatus: up -> down', 4 * 3600, 'GigabitEthernet1/0/40')  # AP port: alert-worthy
        self.event(pc, 'ifOperStatus: up -> down', 3 * 3600, '21')  # fibre link: alert-worthy
        self.event(cx, 'ifOperStatus: up -> down', 6 * 3600, '1/1/1')  # server
        # false: no previous state (SNMP timeout during discovery), lowerLayerDown, recovery, admin, other field
        for h in range(5):
            self.event(cs, 'ifOperStatus:  -> down', (h + 1) * 3000, 'FastEthernet0/3')
        self.event(cs, 'ifOperStatus: lowerLayerDown -> down', 7200, 'FastEthernet0/4')
        self.event(pc, 'ifOperStatus: down -> up', 3600, '3')
        self.event(pc, 'ifAdminStatus: up -> down', 3600, '23')
        self.event(pc, 'ifAlias: x -> down', 3600, '4')
        self.event(down, 'Device status changed to Down from icmp check.', 2 * DAY, type_='system')
        self.event(cs, 'Device rebooted after 245 days', 26 * 3600, type_='reboot')
        # access point outages (device_outages: unix timestamps)
        ap = aps
        db.add('device_outages', device_id=ap['ap-office'], going_down=NOW_TS - 3 * 3600, up_again=None)
        db.add('device_outages', device_id=ap['ap-office'], going_down=NOW_TS - 8 * 3600, up_again=NOW_TS - 7 * 3600)
        db.add(
            'device_outages', device_id=ap['ap-hall'], going_down=NOW_TS - 5 * 3600, up_again=NOW_TS - 5 * 3600 + 300
        )
        db.add('device_outages', device_id=ap['ap-hall'], going_down=NOW_TS - 3 * DAY, up_again=NOW_TS - 3 * DAY + 60)
        db.add('device_outages', device_id=ap['ap-storeroom'], going_down=NOW_TS - 20 * DAY, up_again=None)

        # ===== port activity memory (free ports): last seen active
        def act(dev, name, seen_days, since_days=200):
            self.activity[str(self.pid(dev, name))] = [
                NOW_TS - seen_days * DAY if seen_days is not None else 0,
                NOW_TS - since_days * DAY,
                NOW_TS - 300,
            ]

        for n in (5, 6, 7, 8, 20):
            upd(hq, f'GigabitEthernet3/0/{n}', ifLastChange=0)  # no last change known (LibreNMS 0): the memory decides
        act(hq, 'GigabitEthernet3/0/5', 40)  # free for 30 days
        act(hq, 'GigabitEthernet3/0/6', 100)  # free for 90 days
        act(hq, 'GigabitEthernet3/0/7', 3)  # recently used: not free
        act(hq, 'GigabitEthernet3/0/8', None)  # never seen active
        act(hq, 'GigabitEthernet3/0/20', 60)  # memory older than the last outage (30 h): outage wins
        act(pc, '20', 45)
        act(core, 'GigabitEthernet2/0/10', None, 10)  # never active, tracked for 10 days only
        self.activity['999999'] = [
            NOW_TS - 100 * DAY,
            NOW_TS - 300 * DAY,
            NOW_TS - 70 * DAY,
        ]  # vanished port: forgotten

        # ===== health
        db.add('processors', device_id=core, processor_usage=92)
        db.add('processors', device_id=core, processor_usage=12, processor_index='2')
        db.add('processors', device_id=pc, processor_usage=99)
        db.add('processors', device_id=cs, processor_usage=7)
        db.add('mempools', device_id=core, mempool_perc=41)
        db.add('mempools', device_id=cx, mempool_perc=95)
        db.add(
            'mempools', device_id=cx, mempool_perc=99, mempool_class='virtual', mempool_index='2'
        )  # not system memory
        db.add('mempools', device_id=hq, mempool_perc=99, mempool_deleted=1, mempool_index='3')  # deleted
        db.add('mempools', device_id=hq, mempool_perc=38)
        self.sensor(
            core, 'temperature', 'Hotspot 1', 80, sensor_limit=75, sensor_limit_warn=70
        )  # over a plausible limit
        self.sensor(core, 'temperature', 'Inflow', 31, sensor_limit=38, sensor_limit_low=20)  # implausible limit: ok
        self.state_sensor(core, 'Power Supply 1', 3, psu)  # failed
        self.state_sensor(core, 'Power Supply 2', 1, psu)
        self.state_sensor(core, 'Stack port 1', 2, stk)  # other state: warning
        self.sensor(core, 'dbm', 'Ten-GigabitEthernet1/0/25 Receive Power', -3.2)
        self.sensor(core, 'dbm', 'Ten-GigabitEthernet1/0/26 Receive Power', -14.7)
        self.sensor(core, 'current', 'Ten-GigabitEthernet1/0/25 Bias Current', 0.006)  # optic module: skipped
        self.sensor(core, 'voltage', 'Board 3.3V', 3.31)
        self.sensor(hq, 'temperature', 'Hotspot 1', 48, sensor_limit=50)  # limit < 55: default limits
        self.sensor(hq, 'temperature', 'Hotspot 2', 68, sensor_limit=70)  # warning
        self.state_sensor(hq, 'Power Supply 2', 2, psu)  # deactive: reminder
        self.state_sensor(hq, 'Power Supply 3', 4, psu)  # absent (unknown): skipped
        self.sensor(hq, 'power', 'PoE budget', 211.4)
        self.sensor(pc, 'fanspeed', 'Fan 1', 0, sensor_limit_low=1000)  # stopped: failure
        self.sensor(pc, 'fanspeed', 'Fan 2', 0)  # stopped, no minimum
        self.sensor(pc, 'temperature', 'Chassis', 39)
        self.sensor(pc, 'temperature', 'Chassis', 39)  # duplicate row
        self.sensor(cx, 'temperature', 'CPU', 90, sensor_alert=0)  # alert disabled
        self.sensor(cx, 'temperature', 'Old sensor', 99, sensor_deleted=1)
        self.sensor(cx, 'humidity', 'Room', 45)
        self.sensor(cx, 'temperature', 'Inlet', 24)

        self._ups()
        self._equipment()

        # ===== SNMP answers of the fake lnms
        poe = '1.3.6.1.2.1.105.1.1.1.6'
        rows = []
        for m in (1, 2, 3):
            for n in range(1, 49):
                p = self.pid(hq, f'GigabitEthernet{m}/0/{n}')
                st = '3' if (m < 3 and n <= 30 and n % 3 == 0) or n == 40 and m == 1 else '2'
                if m == 3 and n == 9:
                    st = 'otherFault(6)'
                if m == 3 and n == 10:
                    st = '1'
                rows.append((f'.{poe}.{m}.{self.ifindex[p]}', st))
        self.walk(hq, poe, rows)
        self.walk(
            pc,
            poe,
            [(f'{poe}.1.{n}', 'deliveringPower(3)' if n in (1, 3, 10) else 'searching(2)') for n in range(1, 25)],
        )
        self.snmp.setdefault(str(cs), {})[poe] = 'No Such Object available on this agent at this OID\n'
        self.snmp.setdefault(str(an), {})[poe] = 'SNMP command failed!\nTimeout: No Response from udp:10.98.40.2:161\n'
        mau = '1.3.6.1.2.1.26.2.1.1.3'
        self.walk(
            pc,
            mau,
            [
                (f'{mau}.21.1', '1.3.6.1.2.1.26.4.23'),
                (f'{mau}.22.1', 'IANA-MAU-MIB::dot3MauType1000BaseTFD'),
                (f'{mau}.24.1', '1.3.6.1.2.1.26.4.23'),
            ],
        )

    def _ups(self):
        """Two UPSs, one of the standard UPS-MIB on battery, one APC that does not answer any more, and an outlet strip."""
        db = self.db
        states = {}
        for name, values in (
            ('upsBatteryStatusState', ((2, 'Normal', 0), (3, 'Low', 1))),
            ('upsOutputSourceState', ((3, 'Normal', 0), (5, 'Battery', 2))),
            ('upsBasicOutputStatus', ((2, 'onLine', 0), (3, 'onBattery', 1))),
        ):
            states[name] = db.add('state_indexes', state_name=name)
            for v, d, g in values:
                db.add(
                    'state_translations',
                    state_index_id=states[name],
                    state_descr=d,
                    state_value=v,
                    state_generic_value=g,
                )
        ups = self.device(
            '10.98.10.61',
            'ups-room',
            type='power',
            os='generex-ups',
            hardware='Legrand Example 10',
            location='Server room',
        )
        for cls, index, descr, value, limits in (
            ('charge', '500', 'Battery charge remaining', 82, dict(sensor_limit_low=15, sensor_limit_low_warn=50)),
            ('count', '0', 'UPS Alarms', 1, {}),
            ('runtime', '100', 'Time on battery', 12, {}),
            ('runtime', '200', 'Estimated battery time remaining', 95, {}),
            ('temperature', '0', 'Battery', 27, dict(sensor_limit=40, sensor_limit_low=10)),
            ('voltage', '1.2.5.0', 'Battery', 248.1, {}),
            ('voltage', '101', 'Input Phase 1', 0, dict(sensor_limit=264, sensor_limit_low=196)),
            ('voltage', '102', 'Input Phase 2', 0, dict(sensor_limit=264, sensor_limit_low=196)),
            ('voltage', '103', 'Input Phase 3', 0, dict(sensor_limit=264, sensor_limit_low=196)),
            ('voltage', '1', 'Output', 230, dict(sensor_limit=264, sensor_limit_low=196)),
            ('current', '1', 'Output', 12.8, {}),
            ('power', '301', 'Output', 2921, {}),
            ('load', '501', 'Percentage load', 29, dict(sensor_limit=80)),
            ('frequency', '4.2.0', 'Output', 50, {}),
        ):
            self.sensor(ups, cls, descr, value, sensor_type='rfc1628', sensor_index=index, **limits)
        for name, descr, value in (
            ('upsBatteryStatusState', 'Battery Status', 2),
            ('upsOutputSourceState', 'Output Source', 5),
        ):
            self.state_sensor(ups, descr, value, states[name], sensor_type=name, sensor_index='0')
        apc = self.device(
            '10.98.10.62', 'ups-rack', type='power', os='apc', hardware='Smart-UPS 750', status=0, status_reason='snmp'
        )
        self.sensor(apc, 'charge', 'Battery Charge', 100, sensor_type='apc', sensor_index='0')
        self.state_sensor(
            apc,
            'Output Status',
            2,
            states['upsBasicOutputStatus'],
            sensor_type='upsBasicOutputStatus',
            sensor_index='0',
        )
        strip = self.device('10.98.10.63', 'strip-rack', type='power', os='apc', hardware='AP8853')
        self.sensor(strip, 'power', 'Total power', 640, sensor_type='rPDU2', sensor_index='1')

    def _equipment(self):
        """A server and its management card (same serial number, one failed disk), a NAS that fills up, a server behind ping."""
        db = self.db
        states = {}
        for name, values in (
            ('physicalDiskState', ((3, 'online', 0), (5, 'failed', 2))),
            ('memoryDeviceStatus', ((3, 'ok', 0),)),
            ('IDRAC-MIB-SMIv2::powerSupplyStatus', ((3, 'ok', 0),)),
            ('diskStatusState', ((1, 'Normal', 0),)),
        ):
            states[name] = db.add('state_indexes', state_name=name)
            for v, d, g in values:
                db.add(
                    'state_translations',
                    state_index_id=states[name],
                    state_descr=d,
                    state_value=v,
                    state_generic_value=g,
                )

        def state(dev, name, index, descr, value=3):
            self.state_sensor(dev, descr, value, states[name], sensor_type=name, sensor_index=index)

        host = self.device(
            '10.98.10.71',
            'host-1',
            type='server',
            os='vmware-esxi',
            hardware='Dell Inc. PowerEdge R6715',
            serial='BENCH71',
        )
        db.add('mempools', device_id=host, mempool_class='system', mempool_perc=29, mempool_total=549_027_020_800)
        for n in (0, 4):
            self.port(
                host,
                n + 1,
                f'vmnic{n}',
                ifDescr=f'Device vmnic{n} at {129 if n < 4 else 193}:00.0',
                ifPhysAddress=f'0a0000710{n:03x}',
            )
        for n, (name, system, power) in enumerate(
            (('srv-files', 'windows2019srvNext_64Guest', 1), ('srv-old', 'guest tools not running', 0))
        ):
            db.add(
                'vminfo',
                device_id=host,
                vm_type='vmware',
                vmwVmVMID=n + 1,
                vmwVmDisplayName=name,
                vmwVmGuestOS=system,
                vmwVmMemSize=8192,
                vmwVmCpus=4,
                vmwVmState=power,
            )
        card = self.device(
            '10.98.10.72', 'host-1-card', type='management', os='drac', hardware='PowerEdge R6715', serial='BENCH71'
        )
        for i in (1, 2):
            state(card, 'physicalDiskState', str(i), f'Solid State Disk 0:1:{i - 1}', 5 if i == 2 else 3)
            state(card, 'IDRAC-MIB-SMIv2::powerSupplyStatus', f'powerSupplyStatus.1.{i}', f'PS{i} Status')
            state(card, 'memoryDeviceStatus', f'1.{i}', f'DIMM.Socket.A{i}')
            self.sensor(
                card,
                'voltage',
                f'PS{i} Status',
                229,
                sensor_type='drac',
                sensor_index=f'powerSupplyCurrentInputVoltage.1.{i}',
            )
        self.sensor(card, 'fanspeed', 'Fan1A_1', 7800, sensor_type='drac', sensor_index='1.1')
        self.sensor(card, 'power', 'System Board Pwr Consumption', 181, sensor_type='drac', sensor_index='1.3')
        nas = self.device('10.98.10.73', 'nas-1', type='storage', os='dsm', hardware='DS920+', serial='BENCH73')
        for i in (0, 1):
            state(nas, 'diskStatusState', str(i), f'Disk {i + 1} EXAMPLE', 1)
            self.sensor(
                nas,
                'temperature',
                f'Disk {i + 1} EXAMPLE',
                33 + i,
                sensor_type='dsm',
                sensor_index=str(i),
                sensor_limit=53,
            )
        for i, (path, size, used) in enumerate((('/volume1', 4 * 10**12, 3_720_000_000_000), ('/run', 10**9, 10**9))):
            db.add(
                'storage',
                device_id=nas,
                type='hrstorage',
                storage_index=str(i),
                storage_type='hrStorageFixedDisk',
                storage_descr=path,
                storage_size=size,
                storage_units=1,
                storage_used=used,
                storage_free=size - used,
                storage_perc=100 * used // size,
            )
        self.device('10.98.10.74', 'srv-ping', type='server', os='ping', hardware='')
        self.device('10.98.10.77', 'router-site', type='appliance', os='ping', hardware='')
        printer = self.device(
            '10.98.10.76',
            'printer-1',
            type='printer',
            os='canonprinter',
            hardware='Canon iR-ADV C3525',
            sysObjectID='.1.3.6.1.4.1.1602.4.7',
        )
        life, pages = '1.3.6.1.2.1.43.10.2.1.4', '1.3.6.1.4.1.1602.1.11.1.4.1.4'  # total; what Canon counts
        self.walk(printer, life, [(f'.{life}.1.1', 41260)])
        canon = ((101, 41260), (108, 9410), (122, 850), (123, 31000), (201, 15520), (301, 25740))
        self.walk(printer, pages, [(f'.{pages}.{n}', v) for n, v in canon])
        # what it says of its parts: some of the belt is left (-3); the fixing assembly is to be replaced
        left, said = '1.3.6.1.2.1.43.11.1.1.9', '1.3.6.1.2.1.43.18.1.1'
        self.walk(
            printer, left, [(f'.{left}.1.{i}', v) for i, v in ((0, 62), (1, 7), (2, 6), (5, 0), (6, 34), (7, -3))]
        )
        alerts = (
            (4, 'marker(10)', 'input(8)'),
            (5, 1, 2),
            (7, 'other(1)', 'inputMediaSupplyEmpty(808)'),
            (8, 'Replace the fixing assembly', 'Drawer 2 is empty'),
        )
        self.walk(printer, said, [(f'.{said}.{c}.1.{n}', v) for c, *row in alerts for n, v in enumerate(row, 1)])
        for i, (kind, descr, left) in enumerate(
            (
                ('toner', 'Canon Black Toner', 62),
                ('toner', 'Canon Cyan Toner', 7),
                ('wasteToner', 'Waste Toner Box', 6),
                ('input', 'Drawer 1', 50),
                ('input', 'Drawer 2', 0),
                ('opc', 'Black Drum Unit', 0),
                ('fuser', 'Fixing Assembly', 34),
                ('transferUnit', 'Transfer Belt', 50),
            )
        ):
            db.add(
                'printer_supplies',
                device_id=printer,
                supply_index=i,
                supply_type=kind,
                supply_oid=f'.1.3.6.1.2.1.43.11.1.1.9.1.{i}',
                supply_descr=descr,
                supply_capacity=100,
                supply_current=left,
            )
        srv = self.device(
            '10.98.10.75',
            'srv-files',
            type='server',
            os='windows',
            hardware='AMD x64',
            version='Server 2022 (21H2)',
            sysDescr='Hardware: AMD64 - Software: Windows Version 6.3 (Build 20348 Multiprocessor Free)',
        )
        self.port(srv, 1, 'Ethernet0', ifDescr='vmxnet3 Ethernet Adapter', ifPhysAddress='00505600a275')
        self.port(srv, 2, 'Ethernet0-WFP Native MAC Layer LightWeight Filter-0000', ifPhysAddress='00505600a275')
        for i, (cls, perc, total) in enumerate((('system', 54, 12), ('virtual', 44, 14))):
            db.add(
                'mempools',
                device_id=srv,
                mempool_index=str(i),
                mempool_class=cls,
                mempool_perc=perc,
                mempool_total=total * 1024**3,
                mempool_used=total * 1024**3 * perc // 100,
            )
        db.add('hrSystem', device_id=srv, hrSystemNumUsers=2, hrSystemProcesses=146)
        for word, value in (('noAddInUse', 169), ('noAddFree', 71), ('noPendingOffers', 0)):
            index = f'{word}.10.98.20.0'
            self.sensor(srv, 'count', f'IP Addresses {word}', value, sensor_type='windows', sensor_index=index)
        self._programs(srv)

    def _programs(self, srv):
        """SNMP tables of the programs: a Windows server; srv-1 hides them, as Debian does; the others do not answer."""
        run, memory, installed = ('1.3.6.1.2.1.25.' + x for x in ('4.2.1.2', '5.1.1.2', '6.3.1.2'))
        found = (
            ('4', 'System', 136),
            ('512', 'spoolsv.exe', 18_432),
            ('2040', 'java.exe', 3_145_728),
            ('2044', 'java.exe', 4_194_304),
        )
        self.walk(srv, run, [(f'.{run}.{i}', name) for i, name, _ in found])
        self.walk(srv, memory, [(f'.{memory}.{i}', kb) for i, _, kb in found])
        self.walk(
            srv, installed, [(f'.{installed}.1', '7-Zip 22.01 (x64)'), (f'.{installed}.2', 'Suite bureautique 5.1')]
        )
        services = '1.3.6.1.4.1.77.1.2.3.1.3'
        rows = [
            (f'.{services}.{len(name.encode())}.' + '.'.join(str(b) for b in name.encode()), state)
            for name, state in (
                ("Spouleur d'impression", 1),
                ('Serveur DHCP', 1),
                ('Client DHCP', 1),
                ('Client DNS', 1),
                ('Horloge Windows', 1),
                ('Journal des événements', 1),
                ('Pare-feu', 1),
                ('Planificateur de tâches', 1),
                ('Mise à jour', 4),
            )
        ]
        self.walk(srv, services, rows)
        for oid in (run, installed):
            self.snmp.setdefault('12', {})[oid] = 'srv-1:\nSNMP command failed!\nEmpty Output'
        self.watched = srv

    # ---------------------------------------------------------------- files
    def config(self):
        return (
            '\n'.join(
                [
                    '# regression bench configuration (generic, invented)',
                    'ORGANISATION = Bench Organisation',
                    'LIBRENMS_URL = https://librenms.example.net',
                    'SERVEUR_IP = 127.0.0.1',
                    'ENTITE = Core ; ^core ; Core network ; i_datacenter',
                    'ENTITE = HQ ; ^sw-hq ; Headquarters ; i_bureaux',
                    'ENTITE = Sites ; ^sw-site|^sw-annex ; Remote sites ; i_antenne',
                    'ENTITE = DC ; ^sw-dc ; Data centre ; i_datacenter',
                    'ENTITE = Others ; . ; Other switches ; site',
                    'MOTIF_NOM = pc-#### : poste',
                    'MOTIF_NOM = unknown-type : nonexistent',
                    'CONSTRUCTEUR_TYPE = Acme Imaging : imprimante',
                    'POE = oui',
                    'POE_MINUTES = 15',
                    '',
                ]
            )
            + '\n'
        )

    def manual(self):
        """Manual corrections made in the page (Settings): a device type and name, and a validated naming pattern."""
        return dict(appareils={colons(mac('15', 1)): dict(t='imprimante', n='lab-printer')}, motifs={'lab-##': 'poste'})

    def program_settings(self):
        """What an administrator chose to watch; the backup service was already missing at the last reading."""
        items = [
            dict(kind=kind, name=name, memory_limit_mb=limit)
            for kind, name, limit in (
                ('service', "Spouleur d'impression", None),
                ('service', 'Agent de sauvegarde', None),
                ('process', 'java.exe', 6144),
                ('software', '7-Zip (x64)', None),
                ('software', 'Antivirus', None),
            )
        ]
        return {str(self.watched): dict(minutes=10, items=items)}

    def programs_memory(self):
        return {
            str(self.watched): {
                "service|Spouleur d'impression": dict(ok=NOW_TS - 12 * 86400),
                'service|Agent de sauvegarde': dict(gone=NOW_TS - 840),
                'process|java.exe': dict(ok=NOW_TS - 12 * 86400, high=NOW_TS - 7800),
            }
        }

    def state_files(self):
        """Collector memory as left by previous runs (etat/)."""
        cache = {ip: [n, NOW_TS - 3600, ''] for ip, n in sorted(self.dns.items())}
        return {
            'memoire_arp.json': dict(sorted(self.arp_memory.items())),
            'cache_dns.json': cache,
            'activite_ports.json': self.activity,
            'bornes_lieux.json': self.ap_places,
            'voisins.json': self.neighbours,
        }


def build():
    return Scenario()


if __name__ == '__main__':
    s = build()
    print(json.dumps({t: len(r) for t, r in sorted(s.db.rows.items())}, indent=1))
