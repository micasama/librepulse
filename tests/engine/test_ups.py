"""test_ups.py - UPSs: the two families read by index (UPS-MIB, APC), the other brands read by their words, what is to be
looked at, and nothing made up when LibreNMS has no reading.

    python3 -m unittest tests/engine/test_ups.py

micasama - GPL-3.0-or-later
"""

import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.dont_write_bytecode = True
sys.path.insert(0, ROOT)

from librepulse.analysis import ups as U  # noqa: E402

NOW = 1796126400


def device(**more):
    row = dict(
        device_id=665, hostname='10.98.10.61', sysName='ups-room', display=None, os='generex-ups', status=1, type='power',
        hardware='Legrand Example 10', version='CS141', serial=None, sysDescr='SNMP Agent', last_polled_ts=NOW,
    )  # fmt: skip
    return {**row, **more}


def sensor(cls, index, value, descr='', kind='rfc1628', **limits):
    return dict(
        sensor_class=cls, sensor_type=kind, sensor_index=index, sensor_descr=descr, sensor_current=value, **limits
    )


def state(kind, descr, text, generic=0):
    return dict(
        sensor_class='state', sensor_type=kind, sensor_index='0', sensor_descr=descr, sensor_current=1, state_descr=text,
        state_generic_value=generic,
    )  # fmt: skip


def three_phases(charge=100, source='Normal', volts=236, load=10, battery='Normal'):
    rows = [sensor('charge', '500', charge, sensor_limit_low=15, sensor_limit_low_warn=50), sensor('count', '0', 0)]
    for n in (1, 2, 3):
        rows += [
            sensor('voltage', str(100 + n), volts, sensor_limit_low=202, sensor_limit=273),
            sensor('current', str(100 + n), 6.4),
            sensor('power', str(100 + n), 1434),
            sensor('frequency', f'3.2.0.{n}', 49.9),
            sensor('voltage', str(n), 230),
            sensor('power', str(300 + n), 1175),
            sensor('load', str(500 + n), load, sensor_limit=80),
        ]
    rows += [
        sensor('frequency', '4.2.0', 50),
        sensor('runtime', '100', 0),
        sensor('runtime', '200', 712),
        sensor('temperature', '0', 28, sensor_limit=49, sensor_limit_low=19),
        sensor('voltage', '1.2.5.0', 260.7),
        state('upsBatteryStatusState', 'Battery Status', battery),
        state('upsOutputSourceState', 'Output Source', source),
        state('upsTestResult', 'UPS Test', 'noTestInitiated', 3),
    ]
    return rows


def codes(ups):
    return [r['code'] for r in ups['reasons']]


class StandardMib(unittest.TestCase):
    def test_every_part_at_its_place(self):
        """By index: the names of the sensors are left empty, they depend on the version and the language."""
        u = U.ups_of(device(), three_phases(), '10.98.10.61', 'Server room')
        self.assertEqual((u['brand'], u['model'], u['source'], u['health']), ('Legrand', 'Example 10', 'normal', 'ok'))
        self.assertEqual([p['phase'] for p in u['input']], [1, 2, 3])
        first = u['input'][0]
        self.assertEqual(
            (first['voltage_v'], first['current_a'], first['power_w'], first['frequency_hz']), (236, 6.4, 1434, 49.9)
        )
        self.assertEqual((first['voltage_low'], first['voltage_high'], first['load_percent']), (202, 273, None))
        out = u['output'][2]
        self.assertEqual(
            (out['voltage_v'], out['power_w'], out['load_percent'], out['load_limit'], out['frequency_hz']),
            (230, 1175, 10, 80, 50),
        )
        b = u['battery']
        self.assertEqual(
            (b['percent'], b['runtime_minutes'], b['on_battery_minutes'], b['temperature_c'], b['voltage_v']),
            (100, 712, 0, 28, 260.7),
        )
        self.assertEqual((u['alarms'], u['test'], b['state'], u['bypass'], b['packs']), (0, 'never', 'ok', [], None))

    def test_what_is_to_be_looked_at(self):
        cases = (
            (dict(charge=82, source='Battery', volts=0), 'critical', ['on_battery']),
            (dict(charge=12, source='Battery', battery='Low'), 'critical', ['on_battery', 'battery_low']),
            (dict(source='Bypass'), 'warning', ['bypass']),
            (dict(source='None'), 'critical', ['output_off']),
            (dict(load=85), 'warning', ['overload']),
            (dict(charge=40), 'warning', ['charge']),
        )
        for change, health, expected in cases:
            u = U.ups_of(device(), three_phases(**change))
            self.assertEqual((u['health'], codes(u)), (health, expected), change)
        rows = [r for r in three_phases() if r['sensor_class'] not in ('count', 'temperature')]
        u = U.ups_of(device(), [*rows, sensor('count', '0', 2), sensor('temperature', '0', 52, sensor_limit=49)])
        self.assertEqual((u['alarms'], codes(u)), (2, ['alarms', 'temperature']))

    def test_unreachable(self):
        """The last readings of a UPS that does not answer say nothing about now: one reason, no health."""
        u = U.ups_of(device(status=0), three_phases(source='Battery'), down_since=NOW - 60)
        self.assertEqual((u['health'], codes(u), u['down_since']), ('unknown', ['offline'], NOW - 60))
        self.assertEqual(u['battery']['percent'], 100)

    def test_doubtful_voltage(self):
        rows = [r for r in three_phases() if r['sensor_index'] != '1.2.5.0']
        for volts, doubtful in ((7.4, True), (27, False), (0, False)):
            u = U.ups_of(device(), [*rows, sensor('voltage', '1.2.5.0', volts)])
            self.assertEqual((u['battery']['voltage_v'], u['battery']['voltage_doubtful']), (volts, doubtful))

    def test_nothing_read_is_unknown(self):
        """Followed by ping only: it is a UPS by its name, everything else is unknown, never zero."""
        u = U.ups_of(device(os='ping', hardware=''), [])
        self.assertEqual(
            (u['health'], u['source'], u['alarms'], u['input'], u['reasons']), ('unknown', 'unknown', None, [], [])
        )
        self.assertTrue(all(v in (None, 'unknown', False) for v in u['battery'].values()))


class Apc(unittest.TestCase):
    def rows(self, status='onLine', replace=('noBatteryNeedsReplacing', 0)):
        return [
            sensor('charge', '0', 100, 'Battery Charge', 'apc'),
            sensor('count', 'upsAdvBatteryNumOfBadBattPacks.0', 0, 'Bad battery packs', 'apc'),
            sensor('count', 'upsAdvBatteryNumOfBattPacks.0', 1, 'Installed battery packs', 'apc'),
            sensor('current', '0', 0, 'Phase 0 Output', 'apcUPS'),
            sensor('frequency', '3.3.4.0', 50, 'Input', 'apc'),
            sensor('load', '.1.3.6.1.4.1.318.1.1.1.4.3.3.0', 0, 'Load(VA)', 'apc', sensor_limit=80),
            sensor('runtime', 'upsAdvBatteryRunTimeRemaining.0', 270, 'Runtime', 'apc'),
            sensor('runtime', 'upsBasicBatteryLastReplaceDate.0', -1440, 'Last Battery Replacement', 'apc'),
            state('upsAdvBatteryReplaceIndicator', 'UPS Battery Replacement Status', *replace),
            state('upsBasicOutputStatus', 'Output Status', status),
            state('upsAdvTestDiagnosticsResults', 'UPS diagnostics status', 'ok'),
            state('upsAdvInputLineFailCause', 'Last failure cause', 'selfTest'),
            state('upsOutletGroupControlCommand', 'Main: UPS Outlets', 'Immediate On'),
            sensor('temperature', '0', 34.1, 'Internal Temperature', 'apc'),
            sensor('temperature', '1', 22, 'Port 1 Temp 1', 'apc'),
            sensor('voltage', '2.3.4.0', 27, 'Battery Bus', 'apc'),
            sensor('voltage', '3.3.1.0', 236, 'Input', 'apc'),
            sensor('voltage', '4.3.1.0', 235, 'Output', 'apc'),
        ]

    def apc(self, **more):
        return U.ups_of(
            device(os='apc', hardware='Smart-UPS 750 UPS 05.0 / COM 02.1', sysDescr='APC Web'), self.rows(**more)
        )

    def test_every_part_at_its_place(self):
        u = self.apc()
        self.assertEqual(
            (u['brand'], u['model'], u['source'], u['test'], u['health']),
            ('APC', 'Smart-UPS 750', 'normal', 'ok', 'ok'),
        )
        self.assertEqual((u['input'][0]['voltage_v'], u['input'][0]['frequency_hz']), (236, 50))
        # a load and a current of zero are readings, not unknown values
        out = u['output'][0]
        self.assertEqual(
            (len(u['output']), out['voltage_v'], out['current_a'], out['load_percent'], out['power_w']),
            (1, 235, 0, 0, None),
        )
        b = u['battery']
        self.assertEqual(
            (b['replaced_at'], b['packs'], b['bad_packs'], b['temperature_c'], b['voltage_v']),
            (NOW - 86400, 1, 0, 34.1, 27),
        )
        self.assertEqual(u['outlets'], [dict(name='Main: UPS Outlets', on=True)])
        self.assertEqual([(p['name'], p['value']) for p in u['probes']], [('Port 1 Temp 1', 22)])
        self.assertEqual([(s['text'], s['level']) for s in u['states']], [('selfTest', 'info')])
        self.assertIsNone(u['alarms'])

    def test_states(self):
        for text, source in (
            ('onBattery', 'battery'), ('onSmartBoost', 'boost'), ('onSmartTrim', 'trim'), ('softwareBypass', 'bypass'), ('off', 'off'),
            ('emergencyStaticBypass', 'bypass'), ('staticBypassStandby', 'normal'), ('eConversion', 'normal'),
            ('hotStandby', 'other'), ('unknown', 'unknown'),
        ):  # fmt: skip
            self.assertEqual(self.apc(status=text)['source'], source, text)
        u = self.apc(replace=('batteryNeedsReplacing', 2))
        self.assertEqual((u['battery']['state'], codes(u)), ('replace', ['battery_replace']))


class OtherBrands(unittest.TestCase):
    def read(self, rows, **more):
        rows = [sensor(cls, str(i), value, descr, 'other-mib') for i, (cls, descr, value) in enumerate(rows)]
        return U.ups_of(device(os='other', hardware='', **more), rows)

    def test_words_of_several_brands(self):
        u = self.read(
            [
                ('charge', 'Battery #1 Charge remaining', 90),
                ('runtime', 'Battery #1 Minutes remaining', 40),
                ('voltage', 'Battery #1 Voltage', 54),
                ('voltage', 'Input #1 Voltage', 231),
                ('voltage', 'Input #2 Voltage', 232),
                ('voltage', 'Bypass #1 Voltage', 230),
                ('voltage', 'Output Phase A Voltage', 229),
                ('load', 'Output Load Phase A', 33),
                ('current', 'Rect 1 Current', 9),
                ('current', 'Positive Battery Charging Current', 1),
                ('temperature', 'Ambient Temperature', 21),
                ('frequency', 'Input Frequency', 50),
            ]
        )
        self.assertEqual(
            [(p['phase'], p['voltage_v'], p['frequency_hz']) for p in u['input']], [(1, 231, 50), (2, 232, 50)]
        )
        self.assertEqual(
            (u['bypass'][0]['voltage_v'], u['output'][0]['voltage_v'], u['output'][0]['load_percent']), (230, 229, 33)
        )
        self.assertEqual(
            (u['battery']['percent'], u['battery']['runtime_minutes'], u['battery']['voltage_v']), (90, 40, 54)
        )
        self.assertEqual(
            (u['battery']['current_a'], u['battery']['temperature_c'], u['probes'][0]['value']), (None, None, 21)
        )

    def test_delay_is_in_seconds(self):
        self.assertEqual(self.read([('delay', 'Remaining time', 1800)])['battery']['runtime_minutes'], 30)

    def test_yes_or_no_states(self):
        """MGE and Eaton: one sensor for each question, « Input Status » says two different things."""

        def read(*rows):
            return U.ups_of(
                device(hardware='Eaton Example', os='eaton-mgeups'), [sensor('charge', '0', 90, 'Battery', 'x'), *rows]
            )

        calm = [
            state('upsmgOutputOnBattery', 'Input Status', 'On Input Power'),
            state('upsmgOutputOnByPass', 'Bypass Status', 'Not Active'),
            state('upsmgBatteryFaultBattery', 'Battery Fault', 'OK'),
            state('upsmgBatteryReplacement', 'Battery Replacement Status', 'OK'),
        ]
        u = read(*calm)
        self.assertEqual((u['source'], u['battery']['state'], u['health']), ('normal', 'ok', 'ok'))
        u = read(
            *calm[1:],
            state('upsmgOutputOnBattery', 'Input Status', 'On Battery', 2),
            state('upsmgBatteryLowBattery', 'Battery Charge Status', 'Low Battery', 2),
        )
        self.assertEqual((u['source'], u['battery']['state']), ('battery', 'low'))
        u = read(*calm, state('upsmgOutputOverLoad', 'Output OverLoad', 'True', 2))
        self.assertEqual((u['states'][0]['name'], codes(u)), ('Output OverLoad', ['state']))

    def test_not_a_ups(self):
        """« power » is also the type of outlet strips and transfer switches."""
        strip = [sensor('power', '1', 640, 'Total power', 'rPDU2'), state('outletStatus', 'Outlet 1', 'on')]
        self.assertIsNone(
            U.ups_of(device(os='apc', hardware='AP8853', sysName='strip-rack', sysDescr='APC PDU'), strip)
        )
        self.assertIsNone(U.ups_of(device(os='ping', hardware='', sysName='rack-a'), []))

    def test_name(self):
        self.assertEqual(U.device_name(device(display='Room 1')), 'Room 1')
        self.assertEqual(U.device_name(device(display='{{ $sysName }}')), 'ups-room')
        self.assertEqual(U.device_name(device(sysName='')), '10.98.10.61')


if __name__ == '__main__':
    unittest.main()
