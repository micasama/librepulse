"""Programs watched on the servers: tables printed by `lnms snmp:walk` (as LibreNMS 26.12 does), names, state from one
reading to the next.

micasama - GPL-3.0-or-later
"""

import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

from librepulse.analysis import equipment as Q  # noqa: E402
from librepulse.analysis import programs as P  # noqa: E402
from librepulse.anomalies import AnomalyLog  # noqa: E402
from librepulse.sources import inputs  # noqa: E402
from librepulse.sources import programs as reader  # noqa: E402
from librepulse.sources.snmp import Walk  # noqa: E402

NOW = 1_800_000_000


def index(name, encoding='utf-8'):
    raw = name.encode(encoding)
    return '.'.join(str(n) for n in (len(raw), *raw))


def table(oid, rows):
    """As LibreNMS prints it: a value of several lines goes on in rows without OID."""
    out = ['127.0.0.1:', '+---+---+', '| OID | Value |', '+---+---+']
    for i, value in rows:
        first, *more = str(value).split('\n')
        out += [f'| .{oid}.{i}   | {first}  |', *(f'|        | {m} |' for m in more)]
    return Walk('ok', '\n'.join([*out, '+---+---+']) + '\n')


EMPTY = Walk('error', '127.0.0.1:\nSNMP command failed!\nEmpty Output')
SILENT = Walk('timeout', '127.0.0.1:\nSNMP command failed!')


class Agent:
    def __init__(self, tables, default=EMPTY):
        self.tables, self.default, self.asked = tables, default, []

    def walk(self, device_id, oid):
        self.asked.append(oid)
        return self.tables.get(oid, self.default)


WINDOWS = {
    reader.OID_RUN_NAME: table(
        reader.OID_RUN_NAME, [(1, 'System Idle Process'), (40, 'java.exe'), (44, 'java.exe'), (8, 'a | b.exe')]
    ),
    reader.OID_RUN_MEMORY: table(reader.OID_RUN_MEMORY, [(1, 8), (40, 1024), (44, 2048), (8, 4)]),
    reader.OID_INSTALLED: table(
        reader.OID_INSTALLED,
        [(1, '7-Zip 22.01 (x64)'), (2, '4F 75 74 69 6C 20 64 65 20 73 E9 63 75 72 69 74\nE9 20 31 32 2E 34')],
    ),
    reader.OID_SERVICES: table(
        reader.OID_SERVICES,
        [
            (index('Print Spooler'), 1),
            (index('Planificateur de tâches'), 1),
            (index('Écoute réseau', 'cp1252'), 1),
            (index('Paused one'), 4),
        ],
    ),
}


class Reading(unittest.TestCase):
    def test_windows(self):
        answered, found = reader.read(Agent(WINDOWS), 1, reader.kinds_of('windows'))
        self.assertTrue(answered)
        self.assertEqual(
            {s['name']: s['running'] for s in found['service']},
            {'Print Spooler': True, 'Planificateur de tâches': True, 'Écoute réseau': True, 'Paused one': False},
        )
        self.assertIn(dict(name='java.exe', count=2, memory_bytes=3072 * 1024), found['process'])
        self.assertIn('a | b.exe', [p['name'] for p in found['process']])
        self.assertEqual(
            found['software'],
            [dict(name='7-Zip (x64)', version='22.01'), dict(name='Outil de sécurité', version='12.4')],
        )

    def test_linux_is_not_asked_for_services(self):
        agent = Agent({})
        self.assertEqual(reader.read(agent, 1, reader.kinds_of('debian')), (True, dict(process=[], software=[])))
        self.assertNotIn(reader.OID_SERVICES, agent.asked)

    def test_the_first_silence_stops_the_questions(self):
        agent = Agent({}, SILENT)
        self.assertEqual(reader.read(agent, 1, reader.kinds_of('windows')), (False, dict(process=None)))
        self.assertEqual(len(agent.asked), 1)

    def test_an_error_is_not_an_empty_table(self):
        agent = Agent({}, Walk('error', 'Device not found'))
        self.assertEqual(reader.read(agent, 1, ['service']), (False, dict(service=None)))

    def test_software_names_survive_an_update(self):
        for text, expected in {
            'openssl_3.0.13-0ubuntu3.4_amd64': ('openssl', '3.0.13-0ubuntu3.4'),
            'openssl-libs-3.0.7-27.el9.x86_64': ('openssl-libs', '3.0.7-27.el9.x86_64'),
            'Tool Runtime - 14.28.29913': ('Tool Runtime', '14.28.29913'),
            'Tool Runtime v2.1': ('Tool Runtime', '2.1'),
            'Suite 2019': ('Suite 2019', ''),
            '10.0 Tools': ('10.0 Tools', ''),
        }.items():
            self.assertEqual(P.software_name(text), expected, text)

    def test_plain_text_that_looks_like_bytes_stays(self):
        self.assertEqual(P.readable('bed'), 'bed')
        self.assertEqual(P.readable('42'), '42')

    def test_list_keeps_what_was_read_before(self):
        with tempfile.TemporaryDirectory() as folder:
            body = reader.refresh(Agent(WINDOWS), folder, 7, 'windows', NOW)
            self.assertEqual((body['state'], body['read_at']), ('ok', NOW))
            os.makedirs(os.path.join(folder, 'programs'))
            with open(os.path.join(folder, reader.path_of(7)), 'w', encoding='utf-8') as f:
                json.dump(body, f)
            for agent, state in ((Agent({}), 'hidden'), (Agent({}, SILENT), 'silent')):
                again = reader.refresh(agent, folder, 7, 'windows', NOW + 90000)
                self.assertEqual((again['state'], again['read_at'], again['asked_at']), (state, NOW, NOW + 90000))
                self.assertEqual(again['services'], body['services'])
            reader.remove_stale(folder, {8})
            self.assertIsNone(reader.load(folder, 7))

    def test_kernel_threads_are_not_proposed(self):
        found = P.processes([('1', 'systemd'), ('2', 'kthreadd')], [('1', '10808'), ('2', '0')])
        self.assertEqual([p['name'] for p in P.proposed(found)], ['systemd'])


def chosen(*items, minutes=10):
    return dict(minutes=minutes, items=[dict(kind=k, name=n, memory_limit_mb=mb) for k, n, mb in items])


class State(unittest.TestCase):
    def step(self, want, found, past, at):
        (item,), memory = P.judge(want, found, past, NOW + at)
        return item['state'], None if item['since'] is None else item['since'] - NOW, memory

    def test_service_stopped_then_back(self):
        want = chosen(('service', 'Backup', None))
        on, off = dict(service=[dict(name='Backup', running=True)]), dict(service=[dict(name='Other', running=True)])
        state, since, memory = self.step(want, on, {}, 0)
        self.assertEqual((state, since), ('running', 0))
        state, since, memory = self.step(want, on, memory, 300)
        self.assertEqual((state, since), ('running', 0))
        for at, expected in ((600, 'waiting'), (900, 'waiting'), (1195, 'stopped')):
            state, since, memory = self.step(want, off, memory, at)
            self.assertEqual((state, since), (expected, 600), at)
        state, since, memory = self.step(want, on, memory, 1500)
        self.assertEqual((state, since), ('running', 1500))

    def test_a_paused_service_does_not_run(self):
        found = dict(service=[dict(name='Backup', running=False)])
        self.assertEqual(self.step(chosen(('service', 'Backup', None)), found, {}, 0)[0], 'waiting')

    def test_what_was_not_read_is_not_judged(self):
        want = chosen(('service', 'Backup', None))
        past = {'service|Backup': dict(ok=NOW)}
        state, since, memory = self.step(want, dict(service=None), past, 6000)
        self.assertEqual((state, since, memory), ('unknown', None, past))
        self.assertEqual(self.step(want, {}, {}, 0)[0], 'unknown')

    def test_after_an_outage_the_delay_starts_again(self):
        past = P.silent({'service|Backup': dict(gone=NOW)})
        self.assertEqual(
            self.step(chosen(('service', 'Backup', None)), dict(service=[]), past, 9000)[:2], ('waiting', 9000)
        )

    def test_memory_limit(self):
        want = chosen(('process', 'java.exe', 1))
        found = dict(process=[dict(name='java.exe', count=2, memory_bytes=2 * 1024**2)])
        state, _, memory = self.step(want, found, {}, 0)
        self.assertEqual(state, 'running')
        self.assertEqual(self.step(want, found, memory, 600)[:2], ('memory', 0))
        found['process'][0]['memory_bytes'] = 1024
        self.assertEqual(self.step(want, found, memory, 600)[:2], ('running', 0))

    def test_software_is_missing_at_once(self):
        want = chosen(('software', 'Antivirus', None))
        self.assertEqual(self.step(want, dict(software=[dict(name='Other', version='')]), {}, 0)[0], 'missing')
        self.assertEqual(self.step(want, dict(software=[dict(name='Antivirus', version='2')]), {}, 0)[0], 'present')

    def test_reasons_of_the_machine(self):
        items = [
            dict(name=n, state=s) for n, s in (('a', 'stopped'), ('b', 'running'), ('c', 'memory'), ('d', 'stopped'))
        ]
        m = dict(reasons=[dict(code='volume', level='warning', count=1, names=['C:'])], detailed=True)
        Q.add_programs(m, {}, P.reasons(items))
        self.assertEqual([r['code'] for r in m['reasons']], ['program', 'volume', 'program_memory'])
        self.assertEqual((m['reasons'][0]['names'], m['health']), (['a', 'd'], 'critical'))


class Choices(unittest.TestCase):
    def test_damaged_choices_are_left_out(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'program-settings.json')
            good = dict(kind='process', name='java.exe', memory_limit_mb=6144)
            for machines, expected in (
                ({'7': dict(minutes=30, items=[good])}, {7: dict(minutes=30, common=False, items=[good])}),
                ({'7': dict(minutes=1, items=[good, good, dict(kind='x', name='y'), 'z'])},
                 {7: dict(minutes=10, common=True, items=[good])}),
                ({'x': dict(minutes=10, items=[good]), '8': dict(items=[]), '9': 'text'}, {}),
                ({'7': dict(minutes=5, items=[dict(kind='service', name='s', memory_limit_mb=5)])},
                 {7: dict(minutes=5, common=False, items=[dict(kind='service', name='s', memory_limit_mb=None)])}),
            ):  # fmt: skip
                with open(path, 'w', encoding='utf-8') as f:
                    json.dump(dict(machines=machines), f)
                self.assertEqual(inputs.programs(path, AnomalyLog()), expected)
            self.assertEqual(inputs.programs(os.path.join(folder, 'none.json'), AnomalyLog()), {})


if __name__ == '__main__':
    unittest.main()
