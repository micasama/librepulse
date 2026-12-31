#!/usr/bin/env python3
"""test_equipment.py - servers, storage and Wi-Fi controllers: the parts read from the sensors of each brand, a server and its
card joined, what is to be looked at, what is not read left unknown. The rows have the shapes of real readings: the names, types
and indexes LibreNMS gives (its own tests/data), with invented values.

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
from librepulse.analysis import printers as R  # noqa: E402
from librepulse.analysis import systems as S  # noqa: E402
from librepulse.sources import brands as B  # noqa: E402

NOW = 1_796_126_400


def sensor(cls, descr, value, index, kind='drac', **more):
    return dict(
        sensor_class=cls, sensor_type=kind, sensor_index=index, sensor_descr=descr, sensor_current=value, **more
    )


def state(kind, descr, index, text='ok', generic=0):
    return sensor('state', descr, 1, index, kind, state_descr=text, state_generic_value=generic)


def drac(disk=('online', 0), supply=('ok', 0), overall=('ok', 0)):
    return [
        state('drsGlobalSystemStatus', 'Global System', 'drsGlobalSystemStatus.0', *overall),
        state('physicalDiskState', 'Solid State Disk 0:1:0', '1', 'online'),
        state('physicalDiskState', 'Solid State Disk 0:1:1', '2', *disk),
        state('virtualDiskState', 'VD-OS', '1', 'online'),
        state('controllerState', 'PERC H965i Front (Embedded) RAID Controller in SL 1', 'controllerComponentStatus.1'),
        state('processorDeviceStatus', 'Example 24-Core Processor', '1.1'),
        state('processorDeviceStatusStatus', 'CPU0 Status', 'processorDeviceStatusStatus.1.1'),
        state('memoryDeviceStatus', 'DIMM.Socket.A1', '1.1'),
        state('memoryDeviceStatus', 'DIMM.Socket.A2', '1.2'),
        state('IDRAC-MIB-SMIv2::powerSupplyStatus', 'PS1 Status', 'powerSupplyStatus.1.1'),
        state('IDRAC-MIB-SMIv2::powerSupplyStatus', 'PS2 Status', 'powerSupplyStatus.1.2', *supply),
        state('voltageProbeStatus', 'PS1 Voltage 1', '1.6'),
        state('amperageProbeStatus', 'PS1 Current 1', '1.1'),
        state('systemBatteryStatus', 'PERC1 ROMB Battery', '1.1'),
        sensor('percent', 'Solid State Disk 0:1:0 Operation Progress', 0, 'physicalDiskProgress.1'),
        sensor('percent', 'Solid State Disk 0:1:0 Remaining Rated Write Endurance', 97, 'physicalDiskRemainingRatedWriteEndurance.1'),
        sensor('percent', 'Solid State Disk 0:1:1 Remaining Rated Write Endurance', 0, 'physicalDiskRemainingRatedWriteEndurance.2'),
        sensor('fanspeed', 'Fan1A_1', 7800, '1.1', sensor_limit_low=600),
        sensor('temperature', 'Inlet Temp', 22, '1.3', sensor_limit=42),
        sensor('temperature', 'CPU0 Temp', 48, '1.2', sensor_limit=100),
        sensor('voltage', 'PS1 Status', 229, 'powerSupplyCurrentInputVoltage.1.1'),
        sensor('voltage', 'PS2 Status', 228, 'powerSupplyCurrentInputVoltage.1.2'),
        sensor('current', 'PS1 Current 1', 0.7, '1.1'),
        sensor('power', 'System Board Pwr Consumption', 181, '1.3'),
    ]  # fmt: skip


def row(sensors=(), volumes=(), cpus=(), pools=(), down_since=None, **device):
    device = {
        'device_id': 1, 'hostname': '10.98.10.71', 'sysName': 'host-1', 'type': 'server', 'os': 'linux', 'status': 1,
        'last_polled_ts': NOW, **device,
    }  # fmt: skip
    return dict(
        device=device,
        member=Q.member(device, device['hostname'], down_since),
        parts=Q.parts(list(sensors)),
        load=Q.load(list(cpus), list(pools)),
        volumes=Q.volumes(list(volumes)),
        wifi=Q.wifi(list(sensors)) if device['type'] == 'wireless' else None,
        location='',
    )


def one(*args, **kw):
    (found,) = Q.machines([row(*args, **kw)])
    return found


def codes(m):
    return [(r['code'], r['level'], r['names']) for r in m['reasons']]


class Systems(unittest.TestCase):
    """What analysis/systems.py reads. The texts have the shapes LibreNMS stores."""

    CARD = dict(ifName='eth0', ifDescr='eth0', ifType='ethernetCsmacd', ifOperStatus='up', ifSpeed=10**9)

    def os(self, mac='0a0000000001', **device):
        return S.system(dict(type='server', **device), S.network([dict(self.CARD, ifPhysAddress=mac)]))

    def test_operating_systems(self):
        w = self.os(
            os='windows', version='Server 2022 (21H2)', sysDescr='Software: Windows Version 6.3 (Build 20348 x)',
            mac='00:50:56:0a:00:01',
        )  # fmt: skip
        self.assertEqual(
            (w['family'], w['name'], w['release'], w['build'], w['hypervisor']),
            ('windows', 'Windows Server 2022', '21H2', '20348', 'vmware'),
        )
        for features, description, expected in (
            ('Debian 13.8', '', ('debian', 'Debian 13.8')),
            ('Ubuntu 24.04', '', ('ubuntu', 'Ubuntu 24.04')),
            ('Rocky Linux 9.4', '', ('rocky', 'Rocky Linux 9.4')),
            ('', 'Linux host-1 6.12 #1 SMP Debian 6.12.1-1 x86_64', ('debian', 'Debian')),
            ('', 'Linux host-1 5.10 x86_64', ('linux', 'Linux')),
        ):
            x = self.os(os='linux', version='6.12.1', features=features, sysDescr=description)
            self.assertEqual((x['family'], x['name'], x['kernel']), (*expected, '6.12.1'))
        self.assertEqual(self.os(os='vmware-esxi', version='8.0.3', hardware='VMware x')['hypervisor'], '')
        self.assertIsNone(self.os(os='ping'))
        self.assertIsNone(S.system(dict(type='management', os='drac'), []))

    def test_virtual_only_when_proven(self):
        def of(*macs, hardware=''):
            cards = S.network([dict(self.CARD, ifPhysAddress=m) for m in macs])
            return S.hypervisor(dict(os='linux', hardware=hardware), cards)

        self.assertEqual(of('005056000001'), 'vmware')
        self.assertEqual(of('525400000001'), 'kvm')
        self.assertEqual(of('005056000001', '0a0000000001'), '')  # a real card: the machine is not proven virtual
        self.assertEqual(of(), '')
        self.assertEqual(of(hardware='VMware Virtual Platform'), 'vmware')

    def test_network_cards(self):
        def card(name, descr='', mac='0a0000000001', **more):
            return dict(self.CARD, ifName=name, ifDescr=descr or name, ifPhysAddress=mac, **more)

        host = S.network([
            card('vmnic0', 'Device vmnic0 at 129:00.0 bnxtnet', ifInOctets_rate=100, ifOutOctets_rate=50),
            card('vmnic4', 'Device vmnic4 at 193:00.0 bnxtnet'),
            card('Servers', 'vSwitch0') | dict(ifType='ieee8023adLag'),  # a port group of ESXi, which is not a card
        ])  # fmt: skip
        self.assertEqual([(p['name'], p['slot'], p['mac']) for p in host],
                         [('vmnic0', '129', '0a:00:00:00:00:01'), ('vmnic4', '193', '0a:00:00:00:00:01')])  # fmt: skip
        self.assertEqual((host[0]['in_bps'], host[0]['out_bps'], host[0]['errors_per_second']), (800, 400, None))
        found = S.network([
            card('eth0', ifInErrors_rate=0.5, ifOutErrors_rate=None),
            card('Ethernet0-WFP Native MAC Layer LightWeight Filter-0000'),
            card('docker0'), card('lo'), card('eth9', mac='000000000000'), card('vmk0') | dict(ifType='propVirtual'),
            card('eth1') | dict(ifOperStatus='down'),
        ])  # fmt: skip
        self.assertEqual([(p['name'], p['up']) for p in found], [('eth0', True), ('eth1', False)])
        self.assertEqual((found[0]['errors_per_second'], found[1]['speed_bps']), (0.5, None))

    def test_dhcp_and_memory(self):
        scopes = S.dhcp([
            sensor('count', 'x', 3, 'noAddInUse.10.98.1.0'), sensor('count', 'x', 9, 'noAddInUse.10.98.2.0'),
            sensor('count', 'x', 7, 'noAddFree.10.98.1.0'), sensor('count', 'x', 1, 'licenses.total'),
        ])  # fmt: skip
        self.assertEqual([(s['network'], s['used'], s['free']) for s in scopes],
                         [('10.98.2.0', 9, None), ('10.98.1.0', 3, 7)])  # fmt: skip
        pools = [dict(mempool_class=c, mempool_perc=p, mempool_total=t) for c, p, t in
                 (('system', 50, 10), ('swap', 1, 8), ('swap', 9, 9), ('virtual', 5, 0))]  # fmt: skip
        self.assertEqual(S.memory(pools), [dict(kind='swap', percent=1, used_bytes=None, total_bytes=8)])

    def test_guests(self):
        for text, expected in (
            ('windows2019srv_64Guest', ('windows', 'Windows Server 2019')),
            ('windows2019srvNext_64Guest', ('windows', 'Windows Server 2022')),
            ('windows9Server64Guest', ('windows', 'Windows Server 2016')),
            ('Microsoft Windows Server 2016 or later (64-bit)', ('windows', 'Windows Server 2016 or later')),
            ('debian12_64Guest', ('debian', 'Debian 12')),
            ('rhel9_64Guest', ('redhat', 'Red Hat 9')),
            ('Debian GNU/Linux 12 (64-bit)', ('debian', 'Debian GNU/Linux 12')),
            ('E: tools not installed', ('', '')),
            (None, ('', '')),
        ):
            self.assertEqual(S.guest_system(text), expected, text)
        rows = [dict(vmwVmDisplayName=n, vmwVmState=s, vmwVmMemSize=2048, vmwVmCpus=0) for n, s in
                (('off', 0), ('b', 1), ('a', 'powered on'), ('odd', 9))]  # fmt: skip
        self.assertEqual([(g['name'], g['state']) for g in S.guests(rows)],
                         [('a', 'on'), ('b', 'on'), ('odd', 'unknown'), ('off', 'off')])  # fmt: skip
        self.assertEqual((S.guests(rows)[0]['memory_bytes'], S.guests(rows)[0]['cpus']), (2 * 1024**3, None))


class Logos(unittest.TestCase):
    def test_taken_from_librenms(self):
        with tempfile.TemporaryDirectory() as root:
            folder = os.path.join(root, 'html', 'images', 'os')
            os.makedirs(folder)
            for name, data in (('dell.svg', b'<svg/>'), ('hp.png', b'png'), ('qnap.svg', b'<svg onload="x"/>'),
                               ('eaton.svg', b'<svg/>' * 20_000)):  # fmt: skip
                with open(os.path.join(folder, name), 'wb') as f:
                    f.write(data)
            found = {x['brand']: x['image'] for x in B.logos(root, ['HPE', 'Dell', 'QNAP', 'Eaton', 'Legrand', ''])}
        self.assertEqual(list(found), ['Dell', 'Eaton', 'HPE', 'Legrand', 'QNAP'])
        self.assertTrue(found['Dell'].startswith('data:image/svg+xml;base64,'))
        self.assertTrue(found['HPE'].startswith('data:image/png;base64,'))
        self.assertEqual([found[b] for b in ('QNAP', 'Eaton', 'Legrand')], ['', '', ''])  # active, too big, not there


class Parts(unittest.TestCase):
    def test_dell_card(self):
        p = Q.parts(drac())
        self.assertEqual(
            [(d['name'], d['level']) for d in p['disks']], [(f'Solid State Disk 0:1:{i}', 'ok') for i in (0, 1)]
        )
        self.assertEqual([d['endurance_percent'] for d in p['disks']], [97, None])
        self.assertEqual(
            [(a['kind'], a['name'][:5]) for a in p['arrays']], [('array', 'VD-OS'), ('controller', 'PERC ')]
        )
        self.assertEqual(
            [(s['name'], s['voltage_v'], s['current_a']) for s in p['supplies']],
            [('PS1', 229, 0.7), ('PS2', 228, None)],
        )
        (cpu,) = p['processors']  # two tables of the MIB, and a probe, for the same socket
        self.assertEqual((cpu['name'], cpu['model'], cpu['temperature_c']), ('CPU0', 'Example 24-Core Processor', 48))
        self.assertEqual([m['name'] for m in p['modules']], ['A1', 'A2'])
        self.assertEqual([(f['name'], f['speed'], f['level']) for f in p['fans']], [('Fan1A_1', 7800, 'ok')])
        self.assertEqual([x['name'] for x in p['temperatures']], ['Inlet'])
        self.assertEqual(p['power_w'], 181)
        self.assertEqual(
            [s['name'] for s in p['states']], ['Global System', 'PERC1 ROMB Battery']
        )  # no healthy voltage probe

    def test_hpe_card(self):
        """Empty sockets are « other »: unknown, never a fault. The power is the sum of the supplies."""
        p = Q.parts([
            state('cpqDaPhyDrvCondition', 'Disk #Port 1I Box 6 Bay 4', 'cpqDaPhyDrvCondition.0.0'),
            state('cpqDaLogDrvCondition', 'Logical Drive #1', 'cpqDaLogDrvCondition.0.1'),
            state('cpqDaLogDrvStatus', 'Logical Drive Status #1', 'cpqDaLogDrvIndex.0.1', 'rebuilding', 1),
            state('cpqDaLogDrvCondition', 'Logical Drive #1', 'cpqDaLogDrvCondition.2.1'),
            state('cpqHeFltTolFanCondition', 'Fan #1', 'cpqHeFltTolFanCondition.0.1', 'other', 3),
            state('cpqHeResMem2ModuleCondition', 'PROC 1 DIMM 1', 'cpqHeResMem2ModuleCondition.0'),
            state('cpqHeResMem2ModuleCondition', 'PROC 1 DIMM 2', 'cpqHeResMem2ModuleCondition.1', 'other', 3),
            state('cpqHeFltTolPowerSupplyCondition', 'PowerSupply #', 'cpqHeFltTolPowerSupplyCondition.0.1'),
            state('cpqHeFltTolPowerSupplyCondition', 'PowerSupply #2', 'cpqHeFltTolPowerSupplyCondition.0.2'),
            sensor('power', 'PowerSupply #1', 45, 'cpqHeFltTolPowerSupplyBay.0.1', 'hpe-ilo'),
            sensor('power', 'PowerSupply #2', 42, 'cpqHeFltTolPowerSupplyBay.0.2', 'hpe-ilo'),
            sensor('temperature', 'Port 1I Box 6 Bay 4', 54, 'cpqDaPhyDrvCurrentTemperature.0.0', 'hpe-ilo'),
            sensor('temperature', 'memory', 0, 'cpqHeTemperatureCelsius.0.10', 'hpe-ilo'),
        ])  # fmt: skip
        self.assertEqual([(d['name'], d['temperature_c']) for d in p['disks']], [('Port 1I Box 6 Bay 4', 54)])
        self.assertEqual([a['level'] for a in p['arrays']], ['warning', 'ok'])  # two controllers, each with its drive 1
        self.assertEqual([m['level'] for m in p['modules']], ['ok', 'unknown'])
        self.assertEqual([s['power_w'] for s in p['supplies']], [45, 42])
        self.assertEqual((p['power_w'], p['fans'][0]['level'], p['temperatures']), (87, 'unknown', []))

    def test_synology_and_qnap(self):
        p = Q.parts([
            state('systemStatusState', 'System', '0', 'Normal'),
            state('powerStatusState', 'Power', '0', 'Normal'),
            state('systemFanStatusState', 'FAN - System', '0', 'Normal'),
            state('cpuFanStatusState', 'FAN - CPU', '0', 'Normal'),
            state('upgradeAvailableState', 'Upgrade Availability', '0', 'Available', 1),
            state('raidStatusState', 'Volume 1', '0', 'Normal'),
            state('raidStatusState', 'Storage Pool 1', '1', 'Normal'),
            state('diskStatusState', 'Disk 1 EXAMPLE', '0', 'Normal'),
            state('diskHealthStatusState', 'Disk 1 EXAMPLE', '0', 'Warning', 1),
            state('diskStatusState', '', '1', 'Normal'),  # old versions name no disk
            sensor('temperature', 'Disk 1 EXAMPLE', 33, '0', 'dsm', sensor_limit=53),
            sensor('temperature', 'System', 62, '99', 'dsm'),
            sensor('count', 'Disk 1 EXAMPLE', -1, '0', 'dsm'),
            sensor('count', '', 511, '1', 'dsm'),
        ])  # fmt: skip
        first, second = p['disks']
        self.assertEqual(
            (first['level'], first['text'], first['temperature_c'], first['bad_sectors']),
            ('warning', 'Warning', 33, None),
        )
        self.assertEqual((second['level'], second['bad_sectors']), ('ok', 511))
        self.assertEqual([len(p[k]) for k in ('arrays', 'fans', 'supplies', 'processors')], [2, 2, 1, 0])
        self.assertEqual(
            [(s['name'], s['level']) for s in p['states']], [('Upgrade Availability', 'info'), ('System', 'ok')]
        )
        p = Q.parts([
            state('hdStatus', 'Disk 1', 'hdStatus.1', 'Ready'),
            state('diskSmartInfo', 'Disk 1', 'diskSmartInfo.1', 'Good'),
            state('systemFanStatus', 'FAN 1', 'systemFanStatus.1', 'Ok'),
            state('systemPowerStatus', 'PSU 1', 'systemPowerStatus.1', 'Ok'),
            sensor('fanspeed', 'FAN 1', 4504, 'systemFanSpeed.1', 'qnap'),
            sensor('temperature', 'Disk 1 EXAMPLE (SATA)', 28, 'diskTemperture.1', 'qnap'),
        ])  # fmt: skip
        self.assertEqual([(d['name'], d['temperature_c']) for d in p['disks']], [('Disk 1 EXAMPLE (SATA)', 28)])
        self.assertEqual([len(p[k]) for k in ('fans', 'supplies', 'temperatures')], [1, 1, 0])
        self.assertEqual(p['fans'][0]['speed'], 4504)

    def test_disks_in_the_order_of_their_numbers(self):
        p = Q.parts([state('diskStatusState', f'Disk {n} EXAMPLE', str(i)) for i, n in enumerate((10, 3, 1))])
        self.assertEqual([d['name'] for d in p['disks']], [f'Disk {n} EXAMPLE' for n in (1, 3, 10)])

    def test_nothing_read(self):
        p = Q.parts([])
        self.assertIsNone(p.pop('power_w'))
        self.assertTrue(all(v == [] for v in p.values()))


class VolumesAndLoad(unittest.TestCase):
    def test_volumes(self):
        def volume(name, size, used, percent=None):
            return dict(storage_descr=name, storage_size=size, storage_used=used, storage_perc=percent)

        found = Q.volumes([
            volume('/', 1000, 400, 40),
            volume('/run', 100, 100, 100),
            volume('/volume1', 5000, 4650, 93),
            volume('/volume1/@docker', 5000, 4650, 93),
            volume('C:\\ Label:System  Serial Number 0000', 2000, 500),
            volume('/empty', 0, 0, 0),
        ])  # fmt: skip
        self.assertEqual([(v['name'], v['percent']) for v in found], [('/volume1', 93), ('/', 40), ('C:', 25)])

    def test_load(self):
        cpus = [dict(processor_usage=v, processor_descr='Example CPU') for v in (10, 30)]
        pools = [
            dict(mempool_class='virtual', mempool_perc=80, mempool_total=5),
            dict(mempool_class='system', mempool_perc=42, mempool_total=1024),
        ]
        found = Q.load(cpus, pools)
        self.assertEqual((found['cpu_percent'], found['cpu_count'], found['cpu_model']), (20, 2, 'Example CPU'))
        self.assertEqual((found['memory_percent'], found['memory_bytes'], found['swap_percent']), (42, 1024, None))
        self.assertTrue(all(not v for v in Q.load([], []).values()))


class Machines(unittest.TestCase):
    def pair(self, serial='BENCH71', card_serial='BENCH71', **card):
        return [
            row(os='vmware-esxi', hardware='Dell Inc. PowerEdge R6715', serial=serial),
            row(drac(), device_id=2, sysName='card', hostname='10.98.10.72', type='management', os='drac', serial=card_serial, **card),
        ]  # fmt: skip

    def test_server_and_card_joined_by_serial_number_only(self):
        (m,) = Q.machines(self.pair())
        self.assertEqual(
            (m['device_id'], m['name'], m['hardware_from'], m['brand'], m['model']),
            (1, 'host-1', 2, 'Dell', 'PowerEdge R6715'),
        )
        self.assertEqual(
            [(x['role'], x['system']) for x in m['members']], [('system', 'VMware ESXi'), ('card', 'iDRAC')]
        )
        self.assertEqual((len(m['disks']), m['health']), (2, 'ok'))
        for serials in (('BENCH71', 'OTHER72'), ('', ''), ('None', 'None'), ('0000000', '0000000')):
            self.assertEqual(len(Q.machines(self.pair(*serials))), 2, serials)

    def test_clones_stay_apart(self):
        rows = [*self.pair(), row(device_id=3, sysName='clone', serial='BENCH71')]
        self.assertEqual(len(Q.machines(rows)), 3)

    def test_what_is_to_be_looked_at(self):
        hot = sensor('temperature', 'Exhaust Temp', 80, '1.9', sensor_limit=75)
        cases = (
            (drac(disk=('failed', 2), overall=('critical', 2)), 'critical', [('disk', 'critical', ['Solid State Disk 0:1:1'])]),
            (drac(supply=('nonCritical', 1)), 'warning', [('supply', 'warning', ['PS2'])]),
            (drac(overall=('critical', 2)), 'critical', [('state', 'critical', ['Global System'])]),
            ([*drac(), hot], 'warning', [('temperature', 'warning', ['Exhaust'])]),
        )  # fmt: skip
        for sensors, health, expected in cases:
            m = one(sensors)
            self.assertEqual((m['health'], codes(m)), (health, expected))
        for used, health in ((89, 'ok'), (90, 'warning'), (97, 'critical')):
            m = one(volumes=[dict(storage_descr='/data', storage_size=100, storage_used=used, storage_perc=used)])
            self.assertEqual(m['health'], health, used)

    def test_what_is_not_used_is_not_a_fault(self):
        camera = [state('axisState', 'Storage Status: SD_DISK', '1', 'Failed', 2)]
        self.assertEqual(one(camera, type='surveillance', os='axiscam')['reasons'], [])
        self.assertEqual(one(camera, type='surveillance', os='axiscam')['brand'], 'Axis')
        full = dict(storage_descr='NVRAM', storage_size=1000, storage_used=1000, storage_perc=100)
        self.assertEqual(one(volumes=[full], type='printer')['volumes'], [])
        self.assertEqual(one(volumes=[full], type='wireless', os='unifi')['reasons'], [])
        self.assertEqual(len(one(volumes=[full])['reasons']), 1)

    def test_brand_from_librenms_os(self):
        for os_, hardware, brand in (
            ('vmware-esxi', 'Dell Inc. PowerEdge R660', 'Dell'),  # the box, not its system
            ('axiscam', 'Q6074', 'Axis'),
            ('apc', '', 'APC'),
            ('linux', 'DSM-24NM-DP', ''),  # not a Synology
        ):
            self.assertEqual(Q.brand_of(dict(os=os_, hardware=hardware)), brand, os_)

    def test_unreachable(self):
        """The last readings of a machine that does not answer say nothing about now, those of its card do."""
        m = one(drac(disk=('failed', 2)), status=0, down_since=NOW - 60)
        self.assertEqual((codes(m), m['members'][0]['down_since']), ([('offline', 'critical', ['host-1'])], NOW - 60))
        (m,) = Q.machines(self.pair(status=0))
        self.assertEqual((m['reachable'], codes(m)), (True, [('card_offline', 'warning', ['card'])]))

    def test_ping_only(self):
        m = one(os='ping', hardware='')
        self.assertEqual((m['detailed'], m['health'], m['reasons'], m['cpu_percent']), (False, 'unknown', [], None))

    def test_name_rather_than_address(self):
        self.assertEqual(one(display='10.98.10.71')['name'], 'host-1')
        self.assertEqual(one(display='Files')['name'], 'Files')
        self.assertEqual(one(display='10.98.10.71', sysName='')['name'], '10.98.10.71')

    def test_wifi_controller(self):
        rows = [
            sensor('count', 'Connected APs: node-1', 200, 'aps.1', 'ruckuswireless-sz'),
            sensor('count', 'Connected APs: node-2', 63, 'aps.2', 'ruckuswireless-sz'),
            sensor('count', 'AP Licenses: Consumed', 263, 'licenses.consumed', 'ruckuswireless-sz'),
            sensor('count', 'AP Licenses: Remaining', 0, 'licenses.remaining', 'ruckuswireless-sz'),
        ]
        m = one(rows, type='wireless', os='ruckuswireless-sz')
        self.assertEqual(
            (m['kind'], m['brand'], codes(m)), ('wifi_controller', 'Ruckus', [('licences', 'warning', [])])
        )
        self.assertEqual(m['wifi'], dict(access_points=263, licences_total=263, licences_used=263, licences_left=0))
        self.assertEqual(
            Q.machines([row(type='wireless', os='unifi')])[0]['kind'], 'other'
        )  # one access point, not a controller
        console = Q.machines([row(type='management', os='opengear')])
        self.assertEqual([m['kind'] for m in console], ['other'])  # a console server is no server


class Printers(unittest.TestCase):
    def test_supplies(self):
        """The words of several brands; a drum is never judged, an unread level is left out."""
        rows = [
            dict(supply_type='tonerCartridge', supply_descr='Toner noir', supply_current=10),
            dict(supply_type='toner', supply_descr='Yellow Toner  S/N:1', supply_current=11),
            dict(supply_type='toner', supply_descr='Waste Toner Container', supply_current=100),
            dict(supply_type='opc', supply_descr='Drum Unit (Cyan)', supply_current=0),
            dict(supply_type='input', supply_descr='Bac 2', supply_current=0),
            dict(supply_type='input', supply_descr='Bypass Tray', supply_current=0),
            dict(supply_type='other', supply_descr='Kit de maintenance', supply_current=3),
            dict(supply_type='toner', supply_descr='Magenta', supply_current=None),
        ]
        self.assertEqual(
            [(c['name'], c['kind'], c['colour'], c['level']) for c in R.consumables(rows)],
            [
                ('Toner noir', 'toner', 'black', 'warning'),
                ('Yellow Toner S/N:1', 'toner', 'yellow', 'ok'),
                ('Drum Unit (Cyan)', 'drum', 'cyan', 'unknown'),
                ('Waste Toner Container', 'waste', '', 'ok'),
                ('Bac 2', 'paper', '', 'warning'),
                ('Bypass Tray', 'paper', '', 'ok'),  # fed by hand
                ('Kit de maintenance', 'other', '', 'unknown'),
            ],
        )

    def test_level_the_printer_does_not_know(self):
        rows = [dict(supply_type='toner', supply_descr='Black', supply_current=v) for v in (-3, -2, None, 0)]
        self.assertEqual([c['percent'] for c in R.consumables(rows)], [0])  # 0 is empty, a negative value is not

    def test_waste_box(self):
        """Room left (the standard) or filling: told by the way the number goes; a 0 that never moved is not judged."""

        def last(*levels, waste=10):
            boxes = {}
            for v in levels:
                row = dict(supply_type='wasteToner', supply_descr='Waste Toner Box', supply_current=v)
                boxes = json.loads(json.dumps(boxes))  # as the memory keeps it
                found = R.consumables([row], 10, waste, boxes)[0]
            return found['room_percent'], found['level']

        self.assertEqual(last(10), (10, 'warning'))
        self.assertEqual(last(11), (11, 'ok'))
        self.assertEqual(last(18, waste=20), (18, 'warning'))
        self.assertEqual(last(0, 0, 0), (None, 'unknown'))  # full, empty or not measured
        self.assertEqual(last(3, 2, 0), (0, 'warning'))
        self.assertEqual(last(100, 0), (0, 'warning'))  # a printer that only says « fine » or « full »
        self.assertEqual(last(50, 0), (0, 'warning'))  # LibreNMS writes 50 for « some room left »
        self.assertEqual(last(5, 100), (100, 'ok'))  # changed
        self.assertEqual(last(0, 1), (None, 'unknown'))  # it rises: which way it counts is not sure yet
        self.assertEqual(last(0, 1, 2, 3), (97, 'ok'))
        self.assertEqual(last(0, 1, 2, 3, 20, 40, 60, 75, 91), (9, 'warning'))
        self.assertEqual(last(88, 89, 90, 91, 0), (100, 'ok'))  # changed

    def test_two_waste_boxes_and_other_words(self):
        boxes = {}
        names = ('Waste Toner', 'Waste Toner', 'Collecteur de toner usagé', 'Réceptacle de toner')
        rows = [dict(supply_type='other', supply_descr=n, supply_current=5 + i) for i, n in enumerate(names)]
        self.assertEqual({c['kind'] for c in R.consumables(rows, boxes=boxes)}, {'waste'})
        self.assertEqual(sorted(b['percent'] for b in boxes.values()), [5, 6, 7, 8])


if __name__ == '__main__':
    unittest.main()
