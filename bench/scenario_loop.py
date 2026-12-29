"""scenario_loop.py - regression bench - the reference network with a loop behind an unmanaged switch.

The storm comes in by port 7 of sw-hq-1 (unmanaged switch, room 12) and goes through the core: 18 400 broadcast packets
per second where there are usually 40. The spanning tree moves, and the address of the core shows up behind port 7.

    python3 bench/run_engine.py --scenario loop --out /tmp/loop && python3 bench/serve_ui.py --data /tmp/loop/data

micasama - GPL-3.0-or-later
"""

import scenario

STORM, USUAL = 18_400, 40
CORE_MAC = '00163e00c001'


class Loop(scenario.Scenario):
    def __init__(self):
        super().__init__()
        ids = {d['sysName']: d['device_id'] for d in self.db.rows['devices']}
        self.core, self.switch = ids['core-1'], ids['sw-hq-1']
        self.source = self.pid(self.switch, '7')
        self.link_port = next(
            r['local_port_id']
            for r in self.db.rows['links']
            if r['local_device_id'] == self.core and r['remote_device_id'] == self.switch
        )
        self.uplink = next(
            r['local_port_id']
            for r in self.db.rows['links']
            if r['local_device_id'] == self.switch and r['remote_device_id'] == self.core
        )
        for p in self.db.rows['ports']:
            if p['ifType'] == 'ethernetCsmacd' and p['device_id'] in (self.core, self.switch):
                rate = {self.source: STORM, self.link_port: 17_900}.get(p['port_id'], 6)
                sent = {self.source: 18_150, self.uplink: 17_950}.get(p['port_id'], 9)
                self.db.add(
                    'ports_statistics',
                    port_id=p['port_id'],
                    ifInBroadcastPkts_rate=rate,
                    ifOutBroadcastPkts_rate=sent,
                    ifInMulticastPkts_rate=rate // 20,
                    ifInDiscards_rate=0,
                )
            if p['port_id'] == self.pid(self.core, 'Vlan-interface10'):
                p['ifPhysAddress'] = CORE_MAC
            if p['port_id'] == self.source:
                p.update(ifOperStatus='up', ifInOctets_rate=9_000_000)
        for dev, changes in ((self.core, 5_014), (self.switch, 814)):
            self.db.add(
                'stp',
                device_id=dev,
                vlan=1,
                rootBridge=int(dev == self.core),
                bridgeAddress=f'00163e00d0{dev:02x}',
                protocolSpecification='ieee8021w',
                priority=32768,
                timeSinceTopologyChange='12',
                topChanges=changes,
                designatedRoot='800000163e00d001',
                **dict.fromkeys(('rootCost', 'maxAge', 'helloTime', 'holdTime', 'forwardDelay'), 0),
                **dict.fromkeys(('bridgeMaxAge', 'bridgeHelloTime', 'bridgeForwardDelay'), 0),
            )
        for port, age in ((self.uplink, 6 * 3600), (self.source, 60)):
            self.db.add(
                'ports_fdb',
                port_id=port,
                mac_address=CORE_MAC,
                vlan=10,
                device_id=self.switch,
                created_at=scenario.ago(scenario.DAY),
                updated_at=scenario.ago(age),
            )
        for ip in ('10.98.10.254', '10.98.20.254'):
            self.arp(self.core, 'Vlan-interface10', CORE_MAC, ip)

    def loops_memory(self):
        """The runs before: a week of usual rates, and the storm seen for the first time 78 minutes ago."""
        now, began = scenario.NOW_TS, scenario.NOW_TS - 78 * 60
        incident = dict(
            id=f'port:{self.source}:{began}',
            device_id=self.switch,
            switch='sw-hq-1',
            port_id=self.source,
            port='7',
            level='probable',
            reason='storm',
            state='active',
            since=began,
            seen=now - 300,
            ended_at=None,
            broadcast_per_second=STORM,
            peak_broadcast_per_second=21_000,
        )
        return dict(
            usual={str(p): [USUAL, 2016, now - 420] for p in (self.source, self.link_port)},
            topology={
                str(d): dict(points=[[now - 7200, n - 14]], usual=[0.2, 2016, now - 300])
                for d, n in ((self.core, 5_014), (self.switch, 814))
            },
            transitions={},
            incidents={f'port:{self.source}': incident},
        )
