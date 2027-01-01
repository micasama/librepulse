"""test_bench.py - the whole engine on the regression bench, against the reference of 2.10.1.

    BENCH_DB_TESTS=1 python3 -m unittest tests/engine/test_bench.py

Development only (creates and drops the bench database, as test_librenms.py). Checks that:
  - the run ends without error and writes the 13 documents of the contract, each valid against its JSON Schema;
  - every difference with 2.10.1 (translated into the contract) is one of bench/expected-differences.json;
  - two runs give the same documents;
  - the "desk switches" map rebuilt in LibreNMS is the one of 2.10.1, except the expected corrections.

micasama - GPL-3.0-or-later
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path[:0] = [ROOT, os.path.join(ROOT, 'bench'), os.path.dirname(os.path.abspath(__file__))]

import run_legacy  # noqa: E402
import scenario  # noqa: E402
import scenario_campus  # noqa: E402
from test_librenms import admin_ok  # noqa: E402

BENCH = os.path.join(ROOT, 'bench')
DOCUMENTS = {
    'meta', 'schema', 'anomalies', 'switches', 'faceplate', 'links', 'access_points', 'endpoints', 'vlans', 'networks',
    'traffic', 'corrections', 'firewalls', 'loops', 'ups', 'equipment', 'brands', 'programs', 'program_settings',
    'loop_details', 'network_health', 'thresholds', 'page_counters',
}  # fmt: skip
NAMES = {
    'access_points': 'access-points',
    'loop_details': 'loop-details',
    'network_health': 'network-health',
    'page_counters': 'page-counters',
    'program_settings': 'program-settings',
}


def run(*args):
    return subprocess.run([sys.executable, *args], capture_output=True, text=True, cwd=ROOT, timeout=300)


@unittest.skipUnless(admin_ok(), 'BENCH_DB_TESTS=1 not set, or no MariaDB admin access, or PyMySQL missing')
class Bench(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.ref = os.path.join(cls.tmp.name, 'ref')
        cls.out = [os.path.join(cls.tmp.name, f'run{i}') for i in (1, 2)]
        for i, out in enumerate(cls.out):
            extra = ('--desk-map', 'fr') if i else ()
            r = run(os.path.join(BENCH, 'run_engine.py'), '--out', out, *extra)
            assert r.returncode == 0, r.stdout + r.stderr
        r = run(os.path.join(BENCH, 'translate_legacy.py'), os.path.join(BENCH, 'reference-2.10.1'), cls.ref)
        assert r.returncode == 0, r.stdout + r.stderr

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def documents(self, out):
        docs = {}
        for d, _, names in os.walk(os.path.join(out, 'data')):
            for n in names:
                with open(os.path.join(d, n), encoding='utf-8') as f:
                    docs[os.path.relpath(os.path.join(d, n), os.path.join(out, 'data'))] = json.load(f)
        return docs

    def test_documents_valid(self):
        docs = self.documents(self.out[0])
        self.check_contract(docs)
        self.assertEqual({d['document'] for d in docs.values()}, DOCUMENTS)
        meta = docs['meta.json']
        self.assertEqual(meta['anomalies']['fatal'] + meta['anomalies']['error'], 0)

    def check_contract(self, docs):
        try:
            import jsonschema
            from referencing import Registry, Resource
        except ImportError:
            self.skipTest('jsonschema not installed (development only)')
        sdir = os.path.join(ROOT, 'contract', 'schemas')
        schemas = {}
        for n in os.listdir(sdir):
            with open(os.path.join(sdir, n), encoding='utf-8') as f:
                schemas[n.replace('.schema.json', '')] = json.load(f)
        registry = Registry().with_resources((s['$id'], Resource.from_contents(s)) for s in schemas.values())
        for path, doc in docs.items():
            schema = schemas[NAMES.get(doc['document'], doc['document'])]
            errors = [e.message for e in jsonschema.Draft202012Validator(schema, registry=registry).iter_errors(doc)]
            self.assertEqual(errors, [], path)

    def test_network_health(self):
        """The whole chain: what the bench holds is reported, what it does not give is never said to be in order."""
        checks = {c['code']: c for c in self.documents(self.out[0])['network-health.json']['checks']}
        self.assertEqual(checks['unreachable']['state'], 'found')
        for code in ('no_syslog', 'stp_changes', 'stuck_slow', 'module_stp'):  # no such table, events or setting
            self.assertEqual(checks[code]['state'], 'unknown', code)

    def test_ups(self):
        """Two UPSs read end to end, the outlet strip left out: LibreNMS types it as « power » too."""
        rack, room = self.documents(self.out[0])['ups.json']['ups']
        self.assertEqual((room['name'], room['source'], room['health']), ('ups-room', 'battery', 'critical'))
        self.assertEqual((len(room['input']), len(room['output'])), (3, 1))
        self.assertEqual((room['battery']['percent'], room['battery']['runtime_minutes']), (82, 95))
        self.assertEqual((rack['name'], rack['health'], rack['reachable']), ('ups-rack', 'unknown', False))

    def test_equipment(self):
        """One machine for a server and its card, read end to end; the memory file system of the NAS is not a volume."""
        found = {m['name']: m for m in self.documents(self.out[0])['equipment.json']['equipment']}
        others = {'router-site', 'strip-rack', 'prn-hall', 'sw-ping-only'}  # followed by LibreNMS, in no other document
        self.assertEqual({found[n]['kind'] for n in others}, {'other', 'printer'})
        self.assertEqual(
            [(c['kind'], c['colour'], c['percent'], c['level']) for c in found['printer-1']['consumables']],
            [
                ('toner', 'black', 62, 'ok'),
                ('toner', 'cyan', 7, 'warning'),
                ('drum', 'black', 0, 'unknown'),
                ('waste', '', 6, 'warning'),
                ('paper', '', 50, 'ok'),
                ('paper', '', 0, 'warning'),
                ('other', '', 34, 'unknown'),
                ('other', '', 50, 'unknown'),
            ],
        )
        self.assertEqual(
            [r['code'] for r in found['printer-1']['reasons']], ['toner', 'waste_toner', 'paper', 'worn_part']
        )
        self.assertEqual(
            [(p['kind'], p['left_percent'], p['state'], p['message']) for p in found['printer-1']['wear']['parts']],
            [
                ('fuser', 34, 'replace', 'Replace the fixing assembly'),
                ('waste', 6, 'soon', ''),
                ('drum', None, 'check', ''),
                ('transfer', None, 'ok', ''),
            ],
        )
        self.assertEqual([found[n]['wear'] for n in ('srv-1', 'prn-hall')], [None, None])
        self.assertEqual(
            set(found), {'srv-1', 'host-1', 'srv-ping', 'nas-1', 'wlc-1', 'srv-files', 'printer-1', *others}
        )
        host, nas = found['host-1'], found['nas-1']
        self.assertEqual([x['role'] for x in host['members']], ['system', 'card'])
        self.assertEqual((host['health'], [r['code'] for r in host['reasons']]), ('critical', ['disk']))
        self.assertEqual((host['memory_percent'], host['memory_bytes'], host['power_w']), (29, 549_027_020_800, 181))
        self.assertEqual([(s['level'], s['voltage_v']) for s in host['supplies']], [('ok', 229)] * 2)
        self.assertEqual([(v['name'], v['percent']) for v in nas['volumes']], [('/volume1', 93)])
        self.assertEqual([d['temperature_c'] for d in nas['disks']], [33, 34])
        self.assertEqual([(p['name'], p['slot']) for p in host['ports']], [('vmnic0', '129'), ('vmnic4', '193')])
        self.assertEqual(
            [(g['name'], g['system'], g['state']) for g in host['guests']],
            [('srv-files', 'Windows Server 2022', 'on'), ('srv-old', '', 'off')],
        )
        srv = found['srv-files']
        self.assertEqual((srv['os']['name'], srv['os']['hypervisor']), ('Windows Server 2022', 'vmware'))
        self.assertEqual([p['name'] for p in srv['ports']], ['Ethernet0'])  # the filters of Windows are not cards
        self.assertEqual(srv['dhcp'], [dict(network='10.98.20.0', used=169, free=71, pending=0)])
        self.assertEqual((srv['sessions'], srv['processes'], srv['outages_30d']), (2, 146, 0))
        self.assertEqual([p['kind'] for p in srv['memory_pools']], ['virtual'])
        self.assertEqual((found['srv-ping']['health'], found['srv-ping']['detailed']), ('unknown', False))

    def test_programs(self):
        docs = self.documents(self.out[0])
        found = {m['name']: m for m in docs['equipment.json']['equipment']}
        srv = found['srv-files']
        self.assertEqual(
            [(i['name'], i['state'], scenario.NOW_TS - i['since']) for i in srv['programs']['items']],
            [
                ("Spouleur d'impression", 'running', 12 * 86400),
                ('Agent de sauvegarde', 'stopped', 840),
                ('java.exe', 'memory', 7800),
                ('7-Zip (x64)', 'present', 0),
                ('Antivirus', 'missing', 0),
            ],
        )
        self.assertEqual([r['code'] for r in srv['reasons']], ['program', 'program_memory', 'software'])
        self.assertEqual(srv['health'], 'critical')
        doc = docs[f'programs/{srv["device_id"]}.json']
        self.assertEqual([s['name'] for s in doc['services'] if not s['running']], ['Mise à jour'])
        java = next(p for p in doc['processes'] if p['name'] == 'java.exe')
        self.assertEqual((java['count'], java['memory_bytes']), (2, 7_340_032 * 1024))
        self.assertEqual(
            {n: found[n]['programs']['list'] for n in ('srv-1', 'srv-files')}, {'srv-1': 'hidden', 'srv-files': 'ok'}
        )
        self.assertEqual([found[n]['programs'] for n in ('host-1', 'nas-1', 'printer-1')], [None] * 3)

    def test_page_counters(self):
        docs = self.documents(self.out[0])
        (printer,) = docs['page-counters.json']['printers']  # prn-hall is only followed by ping
        keys = ('total', 'mono', 'low', 'colour', 'copies', 'prints', 'restart')
        self.assertEqual(printer['name'], 'printer-1')
        self.assertEqual(
            [printer['readings'][k] for k in keys], [[v] for v in (41260, 9410, None, 31850, 15520, 25740, 0)]
        )
        found = {m['name']: m['pages'] for m in docs['equipment.json']['equipment']}
        self.assertEqual((found['printer-1']['colour'], found['printer-1']['month']['total']), (31850, 0))
        self.assertEqual([found[n] for n in ('srv-1', 'prn-hall')], [None, None])

    def test_differences_with_reference_are_expected(self):
        r = run(os.path.join(BENCH, 'compare_engine.py'), self.ref, os.path.join(self.out[0], 'data'))
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr)

    def test_deterministic(self):
        self.assertEqual(self.documents(self.out[0]), self.documents(self.out[1]))

    def test_desk_map_as_2_10_1(self):
        """The LibreNMS map: same names, places, colours and links as 2.10.1, except the two virtual machine hosts
        (correction 3) and the short port names of the contract."""
        with open(os.path.join(BENCH, 'reference-2.10.1', 'librenms_custom_map.json'), encoding='utf-8') as f:
            ref = json.load(f)
        with open(os.path.join(self.out[1], 'librenms_custom_map.json'), encoding='utf-8') as f:
            new = json.load(f)
        self.assertEqual(new['maps'], ref['maps'])
        vm_hosts = {286, 287}
        self.assertEqual(new['edges'], [e for e in ref['edges'] if e['port_id'] not in vm_hosts])
        dc_column = {(n['x'], n['y']) for n in ref['nodes'] if n['x'] >= 950}
        expected = {(n['x'], n['y']): n for n in ref['nodes'] if (n['x'], n['y']) not in dc_column}
        expected[260, 132] = dict(expected[260, 132], label='6 ports suspects · tables MAC 7 j')
        for y, label in ((250, 'FE0/5 · 3 MAC · TP-LINK vu sur le port'), (284, 'FE0/6 · 3 MAC · 3 téléphones')):
            expected[765, y] = dict(expected[765, y], label=label)
        self.assertEqual({(n['x'], n['y']): n for n in new['nodes']}, expected)

    def test_link_without_lldp(self):
        """Spanning tree and MAC tables of LibreNMS read end to end: sw-site-1, made silent in LLDP/CDP, is still tied
        to the core; without its address in the MAC tables it becomes a doubt, not a line."""
        core, site = 1, 4
        near, far = (
            f"(SELECT port_id FROM ports WHERE device_id = {d} AND ifName = '{n}')"
            for d, n in ((site, 'GigabitEthernet0/1'), (core, 'GigabitEthernet2/0/24'))
        )
        bridge = {core: '00163e00aa01', site: '00163e00aa04'}
        columns = (
            'device_id, port_id, state, designatedBridge, priority, enable, pathCost, designatedRoot, designatedCost, '
            'designatedPort, forwardTransitions'
        )

        def stp(dev, port, designated):
            return (
                f"INSERT INTO ports_stp ({columns}) VALUES "
                f"({dev}, {port}, 'forwarding', '{designated}', 128, 'enabled', 4, '{bridge[core]}', 0, 1, 1);"
            )

        def mac(dev, port, address):
            return (
                'INSERT INTO ports_fdb (device_id, port_id, mac_address, created_at, updated_at) '
                f"VALUES ({dev}, {port}, '{address}', NOW(), FROM_UNIXTIME({scenario.NOW_TS - 60}));"
            )

        silent = (
            f'DELETE FROM links WHERE {site} IN (local_device_id, remote_device_id);'
            + stp(site, near, bridge[core])
            + ''.join(
                f'INSERT INTO stp (device_id, rootBridge, bridgeAddress, protocolSpecification, priority, '
                'timeSinceTopologyChange, topChanges, designatedRoot, rootCost, maxAge, helloTime, holdTime, '
                "bridgeMaxAge, bridgeHelloTime, bridgeForwardDelay, forwardDelay) VALUES "
                f"({d}, 0, '{b}', 'ieee8021d', 0, '0', 0, '', 0, 0, 0, 0, 0, 0, 0, 0);"
                for d, b in bridge.items()
            )
        )
        for macs, drawn, doubts in ((mac(core, far, bridge[site]), 1, 0), ('', 0, 1)):
            out = os.path.join(self.tmp.name, f'silent{drawn}')
            r = run(os.path.join(BENCH, 'run_engine.py'), '--out', out, '--damage', silent + macs)
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            doc = self.documents(out)['links.json']
            found = [
                (x['a']['node'], x['a']['port'], x['b']['node'], x['b']['port']) for x in doc['links'] if x['deduced']
            ]
            self.assertEqual(found, [('device:4', 'GE0/1', 'device:1', 'GE2/0/24')] * drawn)
            self.assertEqual([d['reason'] for d in doc['doubts']], ['stp_only'] * doubts)
        run_legacy.create_database(scenario.build())

    def test_devices_behind_an_unsupervised_switch(self):
        """40 devices on one port: the port sheet gives the number only, but each is counted and found by the search.
        A random address only seen there cannot be counted."""
        port = "(SELECT port_id FROM ports WHERE device_id = 4 AND ifName = 'GigabitEthernet0/2')"
        macs = [f'accc8e0000{i:02x}' for i in range(40)] + ['02accc000001']
        damage = "INSERT IGNORE INTO vendor_ouis (oui, vendor) VALUES ('accc8e', 'Axis Communications AB');" + ''.join(
            'INSERT INTO ports_fdb (device_id, port_id, mac_address, created_at, updated_at) '
            f"VALUES (4, {port}, '{m}', NOW(), FROM_UNIXTIME({scenario.NOW_TS - 60}));"
            for m in macs
        )
        # a port LibreNMS has already removed, not its addresses: nothing to show, nothing to count
        damage += (
            'SET FOREIGN_KEY_CHECKS=0; INSERT INTO ports_fdb (device_id, port_id, mac_address, created_at, updated_at) '
            f"VALUES (4, 987654, 'accc8e00ff01', NOW(), FROM_UNIXTIME({scenario.NOW_TS - 60}));"
        )
        out = os.path.join(self.tmp.name, 'behind')
        r = run(os.path.join(BENCH, 'run_engine.py'), '--out', out, '--damage', damage)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        run_legacy.create_database(scenario.build())
        docs = self.documents(out)
        self.check_contract(docs)
        found = [d for d in docs['endpoints.json']['items'] if d['mac'].startswith('ac:cc:8e')]
        self.assertEqual((len(found), {d['type'] for d in found}), (40, {'camera'}))
        self.assertTrue(all(d['port_devices'] >= 41 and d['switch']['device_id'] == 4 for d in found))
        self.assertEqual(docs['endpoints.json']['random_addresses'], 1)

    def test_loop(self):
        """A storm behind an unmanaged switch: its port is named, the link to the core is only in transit."""
        out = os.path.join(self.tmp.name, 'loop')
        r = run(os.path.join(BENCH, 'run_engine.py'), '--scenario', 'loop', '--out', out)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        run_legacy.create_database(scenario.build())
        docs = self.documents(out)
        self.check_contract(docs)
        (loop,) = docs['loops.json']['loops']
        self.assertEqual(
            (loop['switch'], loop['port'], loop['level'], loop['reason']), ('sw-hq-1', '7', 'probable', 'storm')
        )
        self.assertEqual((loop['broadcast_per_second'], loop['usual_broadcast_per_second']), (18_400, 40))
        self.assertEqual((loop['topology_changes_1h'], loop['stranger']), (14, dict(name='core-1', role='gateway')))
        self.assertEqual([(t['switch'], t['to']) for t in docs['loops.json']['transit']], [('core-1', 'sw-hq-1')])
        (way,) = docs['loop-details.json']['items']
        self.assertEqual((way['id'], way['kind']), (loop['id'], 'port'))
        self.assertEqual(way['switches'][-1]['device_id'], loop['device_id'])
        port = next(p for p in docs[f'devices/{loop["device_id"]}.json']['ports'] if p['port_id'] == loop['port_id'])
        self.assertEqual(port['broadcast_in_per_second'], 18_400)

    def test_other_brands(self):
        """The campus network (Extreme, Aruba CX and one switch of each other brand): faceplates, map, end devices."""
        out = os.path.join(self.tmp.name, 'campus')
        r = run(os.path.join(BENCH, 'run_engine.py'), '--scenario', 'campus', '--out', out)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        run_legacy.create_database(scenario.build())
        docs = self.documents(out)
        self.check_contract(docs)
        self.assertEqual(docs['meta.json']['anomalies']['fatal'] + docs['meta.json']['anomalies']['error'], 0)
        switches = {s['name']: s for s in docs['switches.json']['switches']}
        self.assertEqual(set(switches), set(scenario_campus.SWITCHES))
        for name, (*_, sockets) in scenario_campus.SWITCHES.items():
            found = {}
            for p in docs[f'devices/{switches[name]["device_id"]}.json']['ports']:
                found.setdefault(p['member'], []).append(p['medium'])
            found = {m: ', '.join(f'{x.count(k)} {k}' for k in dict.fromkeys(x)) for m, x in found.items()}
            self.assertEqual(found, sockets, name)
        guessed = {name for name, s in switches.items() if not s['layout_recognised']}
        self.assertEqual(guessed, {'edge-boss', 'edge-unknown'})
        ends = [{x['a']['node'], x['b']['node']} for x in docs['links.json']['links']]
        self.assertEqual(len(ends), len(switches) - 1)  # every switch tied once, LLDP and EDP together
        self.assertEqual({n for pair in ends for n in pair}, {f'device:{s["device_id"]}' for s in switches.values()})
        named = [d for d in docs['endpoints.json']['items'] if d['name'].startswith('pc-')]
        self.assertEqual(len(named), 2 * (len(switches) - 2))

    def test_degraded_schema(self):
        """Optional tables and columns missing: the run still writes everything, says what is missing, guesses nothing."""
        out = os.path.join(self.tmp.name, 'degraded')
        damage = (
            'DROP TABLE links; DROP TABLE ports_vlans; DROP TABLE device_outages; DROP TABLE sensors_to_state_indexes;'
            'ALTER TABLE ports_fdb DROP COLUMN updated_at; ALTER TABLE devices DROP COLUMN display;'
        )
        r = run(os.path.join(BENCH, 'run_engine.py'), '--out', out, '--damage', damage)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        docs = self.documents(out)
        self.assertEqual(docs['meta.json']['librenms']['schema_status'], 'degraded')
        codes = {a['code'] for a in docs['anomalies.json']['items']}
        self.assertIn('schema.feature_off', codes)
        face = docs['devices/2.json']
        self.assertTrue(all(p['neighbours'] == [] and p['vlans'] == [] for p in face['ports']))
        self.assertEqual(len(docs['links.json']['links']), 0)
        run_legacy.create_database(scenario.build())  # leave the bench database whole for the other tests


if __name__ == '__main__':
    unittest.main()
