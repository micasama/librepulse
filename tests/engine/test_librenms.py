"""test_librenms.py - the LibreNMS access layer on the bench database.

Equivalence: each query of the new layer returns the same rows as the query 2.10.1 sends through the `mysql` client
(copied here verbatim, run the way 2.10.1 runs it), on the bench dataset with the bench's frozen clock.
Also: schema check on the current schema, on the older squashed dump, and on a damaged database.

Development only: runs when BENCH_DB_TESTS=1, never by default (it creates and drops databases, which must not happen
on a production server). Needs a MariaDB/MySQL server (BENCH_DB_ADMIN gives the admin options of the mysql client, as
for the bench) and PyMySQL. Creates the databases bench_librenms, bench_v3_old and bench_v3_broken.

    BENCH_DB_TESTS=1 python3 -m unittest tests/engine/test_librenms.py

micasama - GPL-3.0-or-later
"""

import os
import shlex
import subprocess
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path[:0] = [ROOT, os.path.join(ROOT, 'bench')]

import run_legacy  # noqa: E402
import scenario  # noqa: E402

from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.librenms import Database, DbSettings, SchemaError, check, open_librenms  # noqa: E402
from librepulse.librenms import database as dbmod  # noqa: E402

SETTINGS = DbSettings(database=run_legacy.DB_NAME, username=run_legacy.DB_USER, password=run_legacy.DB_PASS)
FROZEN = dict(session_timestamp=scenario.NOW_TS, time_zone='+00:00')


def legacy_sql(req, database=run_legacy.DB_NAME):
    """commun.sql() of 2.10.1: mysql -N -B, NULL -> None, every value a string."""
    cmd = [
        'mysql',
        '-N',
        '-B',
        '--default-character-set=utf8mb4',
        '-u',
        run_legacy.DB_USER,
        f"--init-command=SET time_zone='+00:00', timestamp={scenario.NOW_TS}",
        '-e',
        req,
        database,
    ]
    r = subprocess.run(cmd, capture_output=True, text=True, env={**os.environ, 'MYSQL_PWD': run_legacy.DB_PASS})
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    return [
        [None if c == 'NULL' else c.replace('\\n', ' ').replace('\\t', ' ') for c in line.split('\t')]
        for line in r.stdout.splitlines()
    ]


def norm(v):
    """Same value whether it came as text from the mysql client or typed from PyMySQL."""
    if v is None:
        return None
    if isinstance(v, bool):
        return float(v)
    try:
        return float(v)
    except (TypeError, ValueError):
        return str(v)


def table(rows):
    return sorted((tuple(norm(x) for x in r) for r in rows), key=repr)


def admin_ok():
    if os.environ.get('BENCH_DB_TESTS') != '1' or dbmod.pymysql is None:
        return False
    try:
        r = subprocess.run(
            ['mysql'] + shlex.split(os.environ.get('BENCH_DB_ADMIN', '')) + ['-e', 'SELECT 1'],
            capture_output=True,
            text=True,
            timeout=10,
        )
    except (OSError, subprocess.TimeoutExpired):
        return False
    return r.returncode == 0


@unittest.skipUnless(admin_ok(), 'BENCH_DB_TESTS=1 not set, or no MariaDB admin access, or PyMySQL missing')
class Equivalence(unittest.TestCase):
    """New queries vs the 2.10.1 queries, device by device."""

    @classmethod
    def setUpClass(cls):
        run_legacy.create_database(scenario.build())
        cls.log = AnomalyLog()
        cls.lnms = open_librenms(SETTINGS, cls.log, **FROZEN)
        cls.devs = [int(r[0]) for r in legacy_sql('SELECT device_id FROM devices ORDER BY device_id')]
        cls.switches = [
            int(r[0])
            for r in legacy_sql(
                "SELECT device_id FROM devices WHERE type='network' AND disabled=0 AND `ignore`=0 AND COALESCE(os,'')<>'ping'"
            )
        ]

    @classmethod
    def tearDownClass(cls):
        cls.lnms.db.close()

    def test_schema_ok_and_no_anomaly_but_librenms_version(self):
        self.assertEqual(self.lnms.schema.status, 'ok')
        self.assertEqual([a.code for a in self.log], ['schema.feature_off'])  # bench has no migrations table
        self.assertEqual(next(iter(self.log)).severity.value, 'info')

    def test_switches(self):
        for reachable in (False, True):
            old = legacy_sql(
                "SELECT device_id, hardware FROM devices WHERE type='network' AND disabled=0"
                + (' AND status=1' if reachable else '')
                + " AND `ignore`=0 AND COALESCE(os,'')<>'ping'"
            )
            new = [(r['device_id'], r['hardware']) for r in self.lnms.switches(reachable)]
            self.assertEqual(table(old), table(new))
            self.assertTrue(new)

    def test_enabled_and_find(self):
        ids = self.devs + [9999]
        old = legacy_sql(
            'SELECT device_id FROM devices WHERE disabled=0 AND device_id IN (' + ','.join(map(str, ids)) + ')'
        )
        self.assertEqual(table(old), table([[x] for x in self.lnms.enabled_device_ids(ids)]))
        for d in self.devs:
            name = legacy_sql(f'SELECT sysName, hostname, display FROM devices WHERE device_id={d}')[0]
            for x in name:
                if x:
                    q = "'" + x.replace("'", "''") + "'"
                    old = legacy_sql(
                        f'SELECT device_id FROM devices WHERE sysName={q} OR hostname={q} OR display={q} LIMIT 1'
                    )
                    self.assertEqual(int(old[0][0]), self.lnms.find_device(x), x)
        self.assertIsNone(self.lnms.find_device("nobody' OR '1'='1"))  # a value, never SQL
        self.assertEqual(self.lnms.find_device('42'), 42)

    def test_device_and_ports_and_links(self):
        dcols = [
            'device_id',
            'hostname',
            'sysName',
            'display',
            'hardware',
            'os',
            'version',
            'serial',
            'uptime',
            'last_polled',
            'status',
            'status_reason',
            'location_id',
            'sysDescr',
        ]
        pcols = [
            'port_id',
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
        ]
        lcols = [
            'local_port_id',
            'protocol',
            'remote_hostname',
            'remote_port',
            'remote_platform',
            'remote_device_id',
            'remote_port_id',
        ]
        for d in self.devs:
            old = legacy_sql(f"SELECT {','.join('`' + c + '`' for c in dcols)} FROM devices WHERE device_id={d}")
            new = self.lnms.device(d)
            self.assertEqual(
                table(old), table([[new[c] if c != 'last_polled' else str(new[c]) if new[c] else None for c in dcols]])
            )
            if new['location_id']:
                loc = legacy_sql(f"SELECT location FROM locations WHERE id={int(new['location_id'])}")
                self.assertEqual(loc[0][0], self.lnms.location(new['location_id']))
            old = legacy_sql(
                f"SELECT {','.join('`' + c + '`' for c in pcols)} FROM ports WHERE device_id={d} AND deleted=0"
            )
            self.assertEqual(table(old), table([[r[c] for c in pcols] for r in self.lnms.ports(d)]), d)
            old = legacy_sql(f"SELECT {','.join('`' + c + '`' for c in lcols)} FROM links WHERE local_device_id={d}")
            self.assertEqual(table(old), table([[r[c] for c in lcols] for r in self.lnms.links(d)]), d)
        self.assertIsNone(self.lnms.device(9999))

    def test_device_names(self):
        old = legacy_sql(
            'SELECT device_id, sysName FROM devices WHERE device_id IN (' + ','.join(map(str, self.devs)) + ')'
        )
        self.assertEqual(table(old), table(self.lnms.device_names(self.devs + ['0', None]).items()))

    def test_mac_tables(self):
        for d in self.switches:
            old = legacy_sql(
                f'SELECT port_id, COUNT(DISTINCT mac_address) FROM ports_fdb WHERE device_id={d} '
                'AND updated_at > NOW() - INTERVAL 7 DAY GROUP BY port_id'
            )
            counts = self.lnms.fdb_counts(d)
            self.assertEqual(table(old), table(counts.items()), d)
            ports = [str(p) for p, n in counts.items() if n <= 3]
            if not ports:
                continue
            old = legacy_sql(
                "SELECT f.port_id, f.mac_address, GROUP_CONCAT(DISTINCT a.ipv4_address), "
                "UNIX_TIMESTAMP(MAX(f.updated_at)) FROM ports_fdb f "
                "LEFT JOIN ipv4_mac a ON a.mac_address=f.mac_address "
                f"WHERE f.device_id={d} AND f.port_id IN ({','.join(ports)}) "
                "AND f.updated_at > NOW() - INTERVAL 7 DAY GROUP BY f.port_id, f.mac_address"
            )
            old = [[p, m, ','.join(sorted((ips or '').split(','))) if ips else '', t] for p, m, ips, t in old]
            new = [
                [r['port_id'], r['mac_address'], ','.join(r['ipv4']), r['last_seen']]
                for r in self.lnms.fdb_entries(d, ports)
            ]
            self.assertEqual(table(old), table(new), d)
        old = legacy_sql('SELECT device_id, UNIX_TIMESTAMP(MAX(updated_at)) FROM ports_fdb GROUP BY device_id')
        self.assertEqual(table(old), table(self.lnms.fdb_last_update().items()))

    def test_arp(self):
        old = legacy_sql(
            "SELECT mac_address, ipv4_address FROM ipv4_mac WHERE ipv4_address NOT LIKE '0.%' "
            "AND mac_address NOT IN ('', '000000000000', 'ffffffffffff')"
        )
        new = self.lnms.arp_entries()
        self.assertEqual(table(old), table([[r['mac_address'], r['ipv4_address']] for r in new]))
        self.assertTrue(new)
        old = legacy_sql(
            'SELECT m.device_id FROM ipv4_mac m JOIN devices d ON d.device_id=m.device_id WHERE d.disabled=0 '
            'GROUP BY m.device_id ORDER BY COUNT(*) DESC LIMIT 5'
        )
        self.assertEqual(len(old), len(self.lnms.arp_sources(5)))
        ip = new[0]['ipv4_address']
        q = "'" + ip + "'"
        old = legacy_sql(
            'SELECT a.mac_address, d.hostname, d.sysName FROM ipv4_mac a LEFT JOIN devices d '
            f'ON d.device_id=a.device_id WHERE a.ipv4_address={q}'
        )
        self.assertEqual(table(old), table([list(r.values()) for r in self.lnms.arp_lookup(ip)]))
        prefix = ip.rsplit('.', 1)[0] + '.'
        old = legacy_sql(f"SELECT COUNT(*) FROM ipv4_mac WHERE ipv4_address LIKE '{prefix}%'")
        self.assertEqual(int(old[0][0]), self.lnms.arp_count_with_prefix(prefix))
        self.assertEqual(0, self.lnms.arp_count_with_prefix('%'))  # a wildcard typed by the user is text

    def test_mac_lookup(self):
        mac, port = legacy_sql('SELECT mac_address, port_id FROM ports_fdb ORDER BY mac_address LIMIT 1')[0]
        old = legacy_sql(
            "SELECT COALESCE(d.sysName,d.hostname), p.ifName, f.port_id, UNIX_TIMESTAMP(f.updated_at) "
            "FROM ports_fdb f JOIN devices d ON d.device_id=f.device_id LEFT JOIN ports p ON p.port_id=f.port_id "
            f"WHERE f.mac_address='{mac}'"
        )
        self.assertEqual(table(old), table([list(r.values()) for r in self.lnms.mac_locations(mac)]))
        old = legacy_sql(
            f'SELECT COUNT(DISTINCT mac_address) FROM ports_fdb WHERE port_id={port} '
            'AND updated_at > NOW() - INTERVAL 7 DAY'
        )
        self.assertEqual(int(old[0][0]), self.lnms.macs_on_port(int(port)))

    def test_vlans_stp_optics(self):
        for d in self.switches:
            old = legacy_sql(f'SELECT port_id, vlan, untagged FROM ports_vlans WHERE device_id={d} ORDER BY vlan')
            new = self.lnms.port_vlans(d)
            self.assertEqual(table(old), table([[r['port_id'], r['vlan'], r['untagged']] for r in new]), d)
            old = legacy_sql(f'SELECT port_id, state FROM ports_stp WHERE device_id={d}')
            self.assertEqual(table(old), table(self.lnms.stp_states(d).items()), d)
            old = legacy_sql(
                f"SELECT sensor_descr, sensor_current FROM sensors WHERE device_id={d} AND sensor_class='dbm'"
            )
            self.assertEqual(table(old), table([list(r.values()) for r in self.lnms.optical_levels(d)]), d)
            old = legacy_sql(f'SELECT port_id, vendor, model FROM transceivers WHERE device_id={d}')
            self.assertEqual(table(old), table([list(r.values()) for r in self.lnms.transceivers(d)]), d)
        old = legacy_sql('SELECT device_id, port_id, vlan, untagged FROM ports_vlans')
        self.assertEqual(table(old), table([list(r.values()) for r in self.lnms.port_vlans()]))
        old = legacy_sql("SELECT vlan_vlan, vlan_name FROM vlans WHERE vlan_name IS NOT NULL AND vlan_name <> ''")
        self.assertEqual(table(old), table([list(r.values()) for r in self.lnms.vlan_names()]))

    def test_port_outages(self):
        msg = 'ifOperStatus: up -> down'
        seen = 0
        for d in self.switches:
            old = legacy_sql(
                f"SELECT reference, COUNT(*), UNIX_TIMESTAMP(MAX(datetime)) FROM eventlog WHERE device_id={d} AND "
                f"datetime > NOW() - INTERVAL 1 DAY AND message LIKE '%{msg}%' GROUP BY reference"
            )
            new = self.lnms.port_outages(d)
            self.assertEqual(table(old), table([[str(p), v['count'], v['last']] for p, v in new.items()]), d)
            old = legacy_sql(
                f"SELECT reference, UNIX_TIMESTAMP(MAX(datetime)) FROM eventlog WHERE device_id={d} "
                f"AND message LIKE '%{msg}%' GROUP BY reference"
            )
            new = self.lnms.port_outages(d, None)
            self.assertEqual(table(old), table([[str(p), v['last']] for p, v in new.items()]), d)
            seen += len(new)
        self.assertTrue(seen)

    def test_device_outages(self):
        old = legacy_sql(
            'SELECT device_id, MAX(going_down) FROM device_outages WHERE up_again IS NULL GROUP BY device_id'
        )
        self.assertEqual(table(r for r in old if r[1]), table(self.lnms.open_device_outages().items()))
        old = legacy_sql(
            'SELECT device_id, COUNT(*) FROM device_outages WHERE '
            'going_down > UNIX_TIMESTAMP(NOW() - INTERVAL 1 DAY) GROUP BY device_id'
        )
        self.assertEqual(table(old), table(self.lnms.device_outage_counts().items()))
        old = legacy_sql(
            "SELECT device_id, hostname, sysName, display, status, status_reason FROM devices "
            "WHERE type='wireless' AND os='ping' AND disabled=0 AND `ignore`=0"
        )
        self.assertEqual(table(old), table([list(r.values()) for r in self.lnms.ping_access_points()]))
        self.assertTrue(old)

    def test_recognition_context(self):
        old = legacy_sql(
            "SELECT hostname, type, os, device_id FROM devices WHERE disabled=0 AND type IS NOT NULL AND type<>''"
        )
        self.assertEqual(
            table(old), table([[r['hostname'], r['type'], r['os'], r['device_id']] for r in self.lnms.typed_devices()])
        )
        old = legacy_sql('SELECT DISTINCT device_id FROM access_points')
        self.assertEqual(table(old), table([[x] for x in self.lnms.wireless_controller_ids()]))
        old = legacy_sql('SELECT oui, vendor FROM vendor_ouis')
        self.assertEqual(table([[o.lower(), v] for o, v in old]), table(self.lnms.vendor_ouis().items()))
        old = legacy_sql('SELECT DISTINCT ipv4_network FROM ipv4_networks')
        self.assertEqual(table(old), table([[x] for x in self.lnms.ipv4_networks()]))

    def test_health(self):
        classes = ['temperature', 'state', 'power', 'fanspeed', 'voltage', 'current']
        for d in self.switches:
            old = legacy_sql(f'SELECT processor_usage FROM processors WHERE device_id={d}')
            self.assertEqual(table(old), table([[x] for x in self.lnms.processor_usage(d)]))
            old = legacy_sql(
                f"SELECT mempool_perc FROM mempools WHERE device_id={d} AND mempool_deleted=0 "
                "AND (mempool_class='system' OR mempool_class IS NULL)"
            )
            self.assertEqual(table(old), table([[x] for x in self.lnms.memory_usage(d)]))
            inlist = ','.join(f"'{c}'" for c in classes)
            old = legacy_sql(
                "SELECT s.sensor_class, s.sensor_descr, s.sensor_current, s.sensor_limit, s.sensor_limit_warn, "
                "s.sensor_limit_low, s.sensor_limit_low_warn, t.state_descr, t.state_generic_value FROM sensors s "
                "LEFT JOIN sensors_to_state_indexes si ON si.sensor_id=s.sensor_id LEFT JOIN state_translations t "
                "ON t.state_index_id=si.state_index_id AND t.state_value=s.sensor_current "
                f"WHERE s.device_id={d} AND s.sensor_deleted=0 AND s.sensor_alert=1 "
                f"AND s.sensor_class IN ({inlist})"
            )
            new = self.lnms.sensors(d, classes)
            self.assertEqual(table(old), table([[v for k, v in r.items() if k != 'sensor_group'] for r in new]), d)

    def test_librenms_health(self):
        r = legacy_sql(
            'SELECT SUM(status=1), SUM(status=1 AND (last_polled IS NULL OR '
            'last_polled < NOW() - INTERVAL 15 MINUTE)) FROM devices WHERE disabled=0 AND `ignore`=0'
        )[0]
        s = legacy_sql(
            'SELECT COUNT(*) FROM devices WHERE disabled=0 AND status=1 AND `ignore`=0 AND '
            '(last_discovered IS NULL OR last_discovered < NOW() - INTERVAL 26 HOUR)'
        )[0][0]
        self.assertEqual(
            dict(reachable=int(r[0]), late_polls=int(r[1]), stale_discoveries=int(s)), self.lnms.polling_summary()
        )
        pc = legacy_sql('SELECT COUNT(*), SUM(last_report > NOW() - INTERVAL 5 MINUTE) FROM poller_cluster')[0]
        self.assertEqual(dict(total=int(pc[0]), active=int(pc[1] or 0)), self.lnms.poller_nodes())
        old = legacy_sql(
            'SELECT device_id, UNIX_TIMESTAMP(last_discovered) FROM devices WHERE last_discovered IS NOT NULL'
        )
        self.assertEqual(table(old), table(self.lnms.discovery_times().items()))

    def test_read_only_session(self):
        from librepulse.librenms import QueryError

        with self.assertRaises(QueryError):
            self.lnms.db.rows('UPDATE devices SET hostname = hostname WHERE 0 = 1')


@unittest.skipUnless(admin_ok(), 'BENCH_DB_TESTS=1 not set, or no MariaDB admin access, or PyMySQL missing')
class SchemaCheck(unittest.TestCase):
    """The check on the older squashed schema (LibreNMS 25.5) and on damaged databases."""

    def _db(self, name, statements):
        run_legacy.admin(
            f'DROP DATABASE IF EXISTS {name}; CREATE DATABASE {name};'
            f"GRANT SELECT ON {name}.* TO '{run_legacy.DB_USER}'@'localhost';"
        )
        with open(os.path.join(ROOT, 'bench', 'schema', 'librenms-schema.sql'), encoding='utf-8') as f:
            run_legacy.admin(f.read() + statements, name)
        return DbSettings(database=name, username=run_legacy.DB_USER, password=run_legacy.DB_PASS)

    def test_older_schema(self):
        settings = self._db('bench_v3_old', '')
        with Database(settings) as db:
            r = check(db)
        self.assertEqual(r.status, 'ok', r.text())

    def test_damaged_schema(self):
        settings = self._db(
            'bench_v3_broken',
            'DROP TABLE links; ALTER TABLE ports_fdb DROP COLUMN updated_at;'
            'ALTER TABLE devices DROP COLUMN display;'
            'CREATE TABLE migrations (id INT, migration VARCHAR(255));'
            "INSERT INTO migrations VALUES (1, '2025_05_25_183627_squashed');",
        )
        log = AnomalyLog()
        lnms = open_librenms(settings, log)
        r = lnms.schema
        self.assertEqual(r.status, 'degraded')
        self.assertEqual(r.features['neighbours'].status, 'off')
        self.assertEqual(r.features['mac_tables'].status, 'degraded')
        self.assertEqual(r.librenms_migration, '2025_05_25_183627_squashed')
        codes = {(a.code, a.subject, a.severity.value) for a in log}
        self.assertIn(('schema.feature_off', 'neighbours', 'error'), codes)
        self.assertIn(('schema.column_missing', 'ports_fdb.updated_at', 'warning'), codes)
        self.assertIn(('schema.column_missing', 'devices.display', 'warning'), codes)
        # the queries adapt: no links, no age filter, find_device without display
        self.assertEqual(lnms.links(1), [])
        self.assertEqual(lnms.fdb_counts(1), {})
        self.assertIsNone(lnms.find_device('nothing'))
        self.assertIn('neighbours', r.to_dict()['features'][1]['id'])
        lnms.db.close()

    def test_blocking_schema(self):
        settings = self._db('bench_v3_broken', 'ALTER TABLE ports DROP COLUMN ifName;')
        log = AnomalyLog()
        with self.assertRaises(SchemaError):
            open_librenms(settings, log)
        self.assertEqual(log.worst().value, 'fatal')

    @classmethod
    def tearDownClass(cls):
        run_legacy.admin('DROP DATABASE IF EXISTS bench_v3_old; DROP DATABASE IF EXISTS bench_v3_broken;')


if __name__ == '__main__':
    unittest.main()
