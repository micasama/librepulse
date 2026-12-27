#!/usr/bin/env python3
"""anonymised-snapshot.py - an anonymised copy of a real LibreNMS, to test LibrePulse on the shape of a real network.

Run on the LibreNMS server, as root, read-only:

    python3 anonymised-snapshot.py export [--out FILE] [--forbidden WORDS_FILE]
    python3 anonymised-snapshot.py check FILE [--forbidden WORDS_FILE]

`export` reads, in one consistent read-only transaction, only the LibreNMS tables and columns LibrePulse uses
(the same set as the regression bench, bench/schema/), plus the LibrePulse settings (librepulse.conf, settings.json,
corrections.json) and memory (state/*.json). Everything is anonymised ON THE SERVER, before anything is written:

  - names (host names, sysName, LLDP/CDP neighbours, locations, port descriptions, VLAN names, organisation...):
    every word that is not generic technical vocabulary becomes an invented word of the same length, always the same
    one for the same real word, so the shape of the network stays (naming conventions, entity rules, desk switches);
    long numbers in names become other numbers of the same length;
  - IPv4 addresses: every /24 becomes a /24 of 10.98.0.0/15, last byte kept (subnets and masks keep their shape);
    IPv6 addresses: a fictitious fd98::/16 address;
  - MAC addresses: the vendor prefix (OUI) is kept, the rest is replaced (always the same way for the same MAC);
  - serial numbers replaced; contact, notes, coordinates, logos, user names, mail addresses removed;
  - SNMP communities, passwords and accounts are never read (those columns are not in the list).

The mapping uses a secret key kept on the server (--key-file, created at the first run, mode 600): two exports give
the same invented names, and nobody without the key can go back to the real ones. The key never leaves the server.

The generic vocabulary that is kept comes from the code of LibrePulse itself (published, so free of any real data),
from the device definitions of LibreNMS (technical texts only) and from a built-in list. Every other word is replaced.

`check` looks for any trace of real data in a snapshot: private IPv4 addresses outside 10.98.0.0/15, mail
addresses, picture data, and the words of a list (one per line, case ignored), e.g. tests/mots_interdits.local.
`export` runs the same check, plus: no real word of the names it read is left anywhere. It writes nothing if a check
fails.

The snapshot is a gzip JSON file, private: keep it out of any public place. Load it in the bench with
bench/run_snapshot.py.

micasama - GPL-3.0-or-later
"""

from __future__ import annotations

import argparse
import datetime as dt
import decimal
import glob
import gzip
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import sys
import time

FORMAT = 'librepulse-anonymised-snapshot'
FORMAT_VERSION = 1

# ---------------------------------------------------------------------------------------------------------------------
# What is read, and how each column is treated.
#   keep    value unchanged (numbers, states, types, OIDs, indexes)
#   name    names and free text written by people: full anonymisation (words, long numbers, addresses)
#   text    machine text (event messages, sensor names): words and addresses, numbers kept
#   tech    technical text (models, firmware, sysDescr, interface names): only unknown words and addresses replaced,
#           with the larger vocabulary of device definitions
#   mac     MAC address column        ip      IP address (text or binary)        cidr   network (a.b.c.d/n)
#   bridge  STP bridge id (priority + MAC)        serial  serial number         drop   emptied (NULL or '')
#   oid     OID or index kept, except an IPv4 address at its end (tables indexed by address: DHCP scopes...)
# A text column missing from this table is not read at all; numbers and dates are always read.
# ---------------------------------------------------------------------------------------------------------------------
TABLES = {
    'devices': dict(
        hostname='name',
        sysName='name',
        display='name',
        display_template='drop',
        ip='ip',
        overwrite_ip='ip',
        sysObjectID='keep',
        snmpEngineID='drop',
        sysDescr='tech',
        sysContact='drop',
        version='tech',
        hardware='tech',
        features='tech',
        os='keep',
        status_reason='keep',
        purpose='drop',
        type='keep',
        serial='serial',
        icon='keep',
        notes='drop',
        inserted='keep',
        last_polled='keep',
        last_discovered='keep',
    ),
    'locations': dict(location='name', lat='drop', lng='drop'),
    'ports': dict(
        port_descr_type='name',
        port_descr_descr='name',
        port_descr_circuit='name',
        port_descr_speed='keep',
        port_descr_notes='drop',
        ifDescr='tech',
        ifName='tech',
        portName='name',
        ifConnectorPresent='keep',
        ifOperStatus='keep',
        ifOperStatus_prev='keep',
        ifAdminStatus='keep',
        ifAdminStatus_prev='keep',
        ifDuplex='keep',
        ifType='keep',
        ifAlias='name',
        ifPhysAddress='mac',
        ifVlan='keep',
        ifTrunk='keep',
        pagpOperationMode='keep',
        pagpPortState='keep',
        pagpPartnerDeviceId='text',
        pagpPartnerLearnMethod='keep',
        pagpPartnerDeviceName='name',
        pagpEthcOperationMode='keep',
        pagpDeviceId='text',
    ),
    'ports_statistics': dict(),
    'ports_fdb': dict(mac_address='mac'),
    'ports_vlans': dict(state='keep'),
    'ports_stp': dict(state='keep', enable='keep', designatedRoot='bridge', designatedBridge='bridge'),
    'stp': dict(
        bridgeAddress='bridge',
        designatedRoot='bridge',
        protocolSpecification='keep',
        timeSinceTopologyChange='keep',
    ),
    'ports_stack': dict(ifStackStatus='keep'),
    'vlans': dict(vlan_name='name', vlan_type='keep'),
    'ipv4_mac': dict(mac_address='mac', ipv4_address='ip', context_name='name'),
    'ipv4_networks': dict(ipv4_network='cidr', context_name='name'),
    'links': dict(
        protocol='keep',
        remote_hostname='name',
        remote_port='name',
        remote_platform='tech',
        remote_version='tech',
    ),
    'access_points': dict(name='name', type='keep', mac_addr='mac'),
    'device_outages': dict(),
    'eventlog': dict(message='text', type='keep', reference='keep', username='drop'),
    'mempools': dict(
        mempool_index='oid',
        mempool_type='keep',
        mempool_class='keep',
        mempool_descr='tech',
        mempool_perc_oid='oid',
        mempool_used_oid='oid',
        mempool_free_oid='oid',
        mempool_total_oid='oid',
        polling_method='keep',
    ),
    'storage': dict(
        type='keep',
        storage_index='oid',
        storage_type='keep',
        storage_descr='text',
        storage_size_oid='oid',
        storage_used_oid='oid',
        storage_free_oid='oid',
        storage_perc_oid='oid',
    ),
    'vminfo': dict(vm_type='keep', vmwVmDisplayName='name', vmwVmGuestOS='tech'),
    'hrSystem': dict(),
    'printer_supplies': dict(supply_type='keep', supply_oid='oid', supply_capacity_oid='oid', supply_descr='tech'),
    'processors': dict(processor_oid='oid', processor_index='oid', processor_type='keep', processor_descr='tech'),
    'sensors': dict(
        sensor_class='keep',
        poller_type='keep',
        sensor_oid='oid',
        sensor_index='oid',
        sensor_type='keep',
        sensor_source='keep',
        sensor_descr='text',
        group='text',
        category='keep',
        sensor_custom='keep',
        entPhysicalIndex='keep',
        entPhysicalIndex_measured='keep',
        user_func='keep',
        rrd_type='keep',
    ),
    'sensors_to_state_indexes': dict(),
    'state_indexes': dict(state_name='keep'),
    'state_translations': dict(state_descr='keep'),
    'transceivers': dict(
        index='oid',
        type='tech',
        vendor='tech',
        oui='keep',
        model='tech',
        revision='keep',
        serial='serial',
        encoding='keep',
        cable='keep',
        connector='keep',
    ),
    'poller_cluster': dict(
        node_id='name',
        poller_name='name',
        poller_version='tech',
        poller_groups='keep',
        loglevel='keep',
        watchdog_log='drop',
    ),
    'vendor_ouis': None,  # public IEEE registry: copied as it is
}
# Columns that are never read, even if a future schema adds them to a table above (secrets, accounts).
NEVER = re.compile(r'(community|auth|crypt|pass|secret|token|snmpver|username)', re.I)
TEXT_TYPES = {
    'char', 'varchar', 'tinytext', 'text', 'mediumtext', 'longtext', 'enum', 'set', 'json', 'binary', 'varbinary',
    'tinyblob', 'blob', 'mediumblob', 'longblob',
}  # fmt: skip
EVENTLOG_DAYS = 180  # events kept; real port outages ("up -> down") are kept whatever their age
FDB_DAYS = 400  # forwarding table rows older than this are left out

LIBREPULSE_CONF_KEYS = (
    'ORGANISATION',
    'ENTITY',
    'NAMING_PATTERN',
    'VENDOR_TYPE',
    'WATCH_KEYWORDS',
    'END_DEVICE_NEIGHBOURS',
    'POE',
    'POE_MINUTES',
    'UNUSED_DAYS',
)
STATE_FILES = (
    'arp.json',
    'port-activity.json',
    'ap-places.json',
    'dns-cache.json',
    'neighbours.json',
    'snmp.json',
    'traffic.json',
)
DATA_FILES = ('settings.json', 'corrections.json')

# Generic words always kept (network, LibreNMS events, rooms and buildings in general). Lower case.
BUILTIN_TEXT = '''
port ports switch switchs stack member uplink downlink trunk access lag lacp aggregate bridge vlan vlans native
tagged untagged mgmt management interface interfaces ethernet gigabitethernet tengigabitethernet fastethernet
fortygigabitethernet hundredgigabitethernet twentyfivegige bagg vlanif loopback null console aux stackport ten
gigabit fast forty hundred sfp qsfp poe lldp cdp snmp stp rstp mstp edp fdp ndp linux windows device status changed
down rebooted reboot rebooted interface ifoperstatus ifadminstatus ifspeed ifduplex ifalias ifname ifdescr ifmtu
iftype ifphysaddress system uptime polled poller discovery discovered added removed deleted created updated alert
alerts recovered recovery warning critical error errors ok power supply fan fans temperature voltage current state
sensor sensors chassis slot module unit from was now changed half full duplex auto speed mbps gbps link not present
borne bornes wifi ap aps imprimante imprimantes camera cameras telephone telephones phone phones poste postes
serveur serveurs server servers pc portable laptop workstation printer printers salle bureau bureaux batiment etage
niveau rdc local baie armoire rack coeur core distribution acces vers depuis pour vers lien liens liaison fibre
cuivre copper fiber optic building floor room office closet cabinet mask netmask gateway address addresses contact
version release software firmware hardware model serial vendor
'''
BUILTIN_WORDS = set(BUILTIN_TEXT.split())


# ---------------------------------------------------------------------------------------------------------------------
# Anonymiser
# ---------------------------------------------------------------------------------------------------------------------
HEX = '0-9A-Fa-f'
TOKEN = re.compile(
    rf'(?P<mail>[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{{2,}})'
    rf'|(?P<mac>(?<![{HEX}:.-])(?:[{HEX}]{{2}}(?P<sep>[:-])(?:[{HEX}]{{2}}(?P=sep)){{4}}[{HEX}]{{2}}'
    rf'|[{HEX}]{{4}}\.[{HEX}]{{4}}\.[{HEX}]{{4}}|[{HEX}]{{12}})(?![{HEX}:.-]?[{HEX}]))'
    r'|(?P<ip4>(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?![\d.]*\d))'
    rf'|(?P<ip6>(?<![{HEX}:])[{HEX}]{{0,4}}(?::[{HEX}]{{0,4}}){{2,7}}(?![{HEX}:]))'
    r'|(?P<word>[^\W\d_]+)'
    r'|(?P<num>\d{5,})'
)
WORD = re.compile(r'[^\W\d_]+')
IPV4 = re.compile(r'\d{1,3}(?:\.\d{1,3}){3}')
TRAILING_V4 = re.compile(r'(?<=\.)(\d{1,3}(?:\.\d{1,3}){3})$')  # address at the end of an OID or index
CONSONANTS, VOWELS = 'bdfgklmnprstvz', 'aeiou'
FICTITIOUS_V4 = ipaddress.ip_network('10.98.0.0/15')  # 10.98.0.0 - 10.99.255.255: 512 networks /24


def words_of(text):
    return {w.lower() for w in WORD.findall(text) if len(w) >= 3}


def token_words(text):
    """Words of a text, as the anonymiser cuts it: letters inside MAC, IP or mail addresses are not words."""
    return {m.group('word').lower() for m in TOKEN.finditer(text) if m.group('word') and len(m.group('word')) >= 3}


def is_special_v4(ip):
    a = ipaddress.ip_address(ip)
    return (
        a.is_loopback
        or a.is_unspecified
        or a.is_multicast
        or a.is_reserved
        or a.is_link_local
        or (ip.startswith(('255.', '0.')))
    )


class Anonymiser:
    def __init__(self, key: bytes, allow: set[str], tech_allow: set[str], fragments: set[str]):
        self.key = key
        self.allow = allow  # kept in names and texts
        self.tech_allow = tech_allow  # kept in technical texts
        self.fragments = sorted({f for f in fragments if len(f) >= 3 and f not in allow}, key=len, reverse=True)
        self.words: dict[str, str] = {}
        self.used_words: set[str] = set(allow) | set(tech_allow)
        self.numbers: dict[str, str] = {}
        self.macs: dict[str, str] = {}
        self.used_macs: set[str] = set()
        self.nets: dict[str, str] = {}  # real a.b.c -> fictitious a.b.c
        self.v6: dict[str, str] = {}
        self.known_ips: set[str] = set()
        self.real_words: set[str] = set()  # words met in names: must never come out
        self.counts = dict(words=0, numbers=0, macs=0, ipv4_networks=0, ipv6=0, mails=0, serials=0)

    # -- deterministic invented values ------------------------------------------------------------------------------
    def _digest(self, kind, value, n=0):
        return hmac.new(self.key, f'{kind}\0{value}\0{n}'.encode(), hashlib.sha256).digest()

    def fake_word(self, word: str) -> str:
        low = word.lower()
        if low not in self.words:
            n = 0
            while True:
                d = self._digest('word', low, n)
                letters = [
                    (CONSONANTS if i % 2 == 0 else VOWELS)[d[i % len(d)] % (14 if i % 2 == 0 else 5)]
                    for i in range(len(low))
                ]
                fake = ''.join(letters)
                if fake not in self.used_words and fake not in self.real_words and fake != low:
                    break
                n += 1
            self.words[low] = fake
            self.used_words.add(fake)
            self.counts['words'] += 1
        fake = self.words[low]
        if word.isupper() and len(word) > 1:
            return fake.upper()
        if word[0].isupper():
            return fake.capitalize()
        return fake

    def fake_number(self, digits: str) -> str:
        if digits not in self.numbers:
            d = self._digest('num', digits)
            out = str(1 + d[0] % 9) + ''.join(str(b % 10) for b in d[1 : len(digits)])
            self.numbers[digits] = out[: len(digits)]
            self.counts['numbers'] += 1
        return self.numbers[digits]

    def fake_mac12(self, hex12: str) -> str:
        """12 lower-case hex digits in, 12 out: vendor prefix kept (whole MAC replaced if locally administered)."""
        h = hex12.lower()
        if h in ('000000000000', 'ffffffffffff'):
            return h
        if h not in self.macs:
            local = int(h[:2], 16) & 0x02
            n = 0
            while True:
                d = self._digest('mac', h, n).hex()
                fake = (format((int(d[:2], 16) & 0xFC) | 0x02, '02x') + d[2:12]) if local else h[:6] + d[:6]
                if fake not in self.used_macs and fake != h:
                    break
                n += 1
            self.macs[h] = fake
            self.used_macs.add(fake)
            self.counts['macs'] += 1
        return self.macs[h]

    def fake_mac(self, text: str) -> str:
        """Any MAC spelling (aa:bb:.., aa-bb-.., aabb.ccdd.eeff, aabbccddeeff), same spelling and case out."""
        digits = re.sub(f'[^{HEX}]', '', text)
        fake = iter(self.fake_mac12(digits))
        upper = any(c.isupper() for c in text)
        out = ''.join(next(fake) if c in '0123456789abcdefABCDEF' else c for c in text)
        return out.upper() if upper else out

    def plan_networks(self) -> None:
        """Real /24 -> fictitious /24 in 10.98.0.0/15, in address order: neighbouring networks stay neighbours,
        aligned on 16 networks when possible (so /20 to /23 subnets keep their shape)."""
        nets = sorted({tuple(int(x) for x in ip.split('.')[:3]) for ip in self.known_ips})
        for align in (16, 4, 1):
            plan, nxt, prev = {}, 0, None
            for net in nets:
                follows = prev is not None and net == (prev[0], prev[1], prev[2] + 1)
                idx = nxt if follows else nxt + (net[2] - nxt) % align
                plan[net], nxt, prev = idx, idx + 1, net
            if nxt <= 512:
                break
        else:
            raise SystemExit(f'too many IPv4 networks /24 ({len(nets)}): more than 512, the fictitious range is full')
        base = int(FICTITIOUS_V4.network_address)
        for net, idx in plan.items():
            fake = ipaddress.ip_address(base + idx * 256)
            self.nets['.'.join(map(str, net))] = '.'.join(str(fake).split('.')[:3])
        self.counts['ipv4_networks'] = len(plan)

    def fake_ip4(self, ip: str) -> str:
        if is_special_v4(ip):
            return ip
        net, last = ip.rsplit('.', 1)
        if net not in self.nets:  # met after planning (should not happen): placed after the others
            used = len(self.nets)
            if used >= 512:
                raise SystemExit('fictitious IPv4 range full')
            fake = ipaddress.ip_address(int(FICTITIOUS_V4.network_address) + used * 256)
            self.nets[net] = '.'.join(str(fake).split('.')[:3])
        return f'{self.nets[net]}.{last}'

    def fake_ip6(self, text: str) -> str:
        a = ipaddress.ip_address(text)
        if a.is_loopback or a.is_unspecified or a.is_multicast:
            return text
        key = str(a)
        if key not in self.v6:
            d = self._digest('ip6', key).hex()
            if a.is_link_local:
                fake = 'fe80::' + ':'.join(d[i : i + 4] for i in range(0, 16, 4))
            else:
                fake = 'fd98:' + ':'.join(d[i : i + 4] for i in range(0, 28, 4))
            self.v6[key] = str(ipaddress.ip_address(fake))
            self.counts['ipv6'] += 1
        return self.v6[key]

    def fake_serial(self, s: str) -> str:
        if not s:
            return s
        d = self._digest('serial', s)
        self.counts['serials'] += 1
        out = []
        for i, c in enumerate(s):
            b = d[i % len(d)] ^ (i * 7)
            if c.isdigit():
                out.append(str(b % 10))
            elif c.isalpha():
                out.append(chr((65 if c.isupper() else 97) + b % 26))
            else:
                out.append(c)
        return ''.join(out)

    def fake_bridge(self, s: str) -> str:
        """STP bridge id: priority (4 hex) then the MAC; any spelling."""
        digits = re.sub(f'[^{HEX}]', '', s or '')
        if len(digits) != 16:
            return self.anonymise(s, 'text')
        fake = iter(digits[:4].lower() + self.fake_mac12(digits[4:]))
        return ''.join(next(fake) if c in '0123456789abcdefABCDEF' else c for c in s)

    # -- words ------------------------------------------------------------------------------------------------------
    def _segments(self, low: str) -> list[str]:
        """Split a word on the fragments of the settings (entity rules...), so 'northhall' -> 'north' + 'hall'."""
        out, rest, i = [], '', 0
        while i < len(low):
            frag = next((f for f in self.fragments if low.startswith(f, i)), None)
            if frag:
                if rest:
                    out.append(rest)
                    rest = ''
                out.append(frag)
                i += len(frag)
            else:
                rest += low[i]
                i += 1
        if rest:
            out.append(rest)
        return out

    def fake_word_in(self, word: str, allow: set[str]) -> str:
        low = word.lower()
        if len(low) < 3 or low in allow:
            return word
        out, pos = [], 0
        for seg in self._segments(low):
            piece = word[pos : pos + len(seg)]
            pos += len(seg)
            out.append(piece if len(seg) < 3 or seg in allow else self.fake_word(piece))
        return ''.join(out)

    def learn(self, text, kind) -> None:
        """First pass: addresses to plan and real words to watch."""
        if not isinstance(text, str) or not text:
            return
        if kind == 'ip':
            if IPV4.fullmatch(text):
                self.known_ips.add(text)
            return
        if kind == 'oid':
            m = TRAILING_V4.search(text)
            if m and self._maps_ip(m.group(1), 'tech'):
                self.known_ips.add(m.group(1))
            return
        if kind == 'cidr':
            ip = text.split('/')[0]
            if IPV4.fullmatch(ip):
                self.known_ips.add(ip)
            return
        for m in TOKEN.finditer(text):
            if m.group('ip4') and self._maps_ip(m.group('ip4'), kind):
                self.known_ips.add(m.group('ip4'))
        if kind == 'name':
            self.real_words |= {w for w in token_words(text) if w not in self.allow}

    def _maps_ip(self, ip, kind):
        try:
            a = ipaddress.ip_address(ip)
        except ValueError:
            return False
        if is_special_v4(ip):
            return False
        # in technical texts a dotted number may be a firmware version: only real addresses are replaced
        return kind != 'tech' or a.is_private or ip in self.known_ips

    def anonymise(self, text, kind='name'):
        if text is None or not isinstance(text, str) or kind == 'keep':
            return text
        if kind == 'drop':
            return ''
        if kind == 'mac':
            return self.fake_mac(text) if len(re.sub(f'[^{HEX}]', '', text)) == 12 else self.anonymise(text, 'text')
        if kind == 'serial':
            return self.fake_serial(text)
        if kind == 'oid':
            return TRAILING_V4.sub(
                lambda m: self.fake_ip4(m.group(1)) if self._maps_ip(m.group(1), 'tech') else m.group(1), text
            )
        if kind == 'bridge':
            return self.fake_bridge(text)
        if kind == 'cidr':
            ip, _, n = text.partition('/')
            return self.fake_ip4(ip) + ('/' + n if n else '') if re.fullmatch(r'[\d.]+', ip) else text
        if text.startswith('data:'):  # pictures (logo, background)
            return ''
        allow = self.tech_allow if kind == 'tech' else self.allow
        has_letters = bool(WORD.search(text))

        def sub(m):
            if m.group('mail'):
                self.counts['mails'] += 1
                return 'user@example.org'
            if m.group('mac'):
                return self.fake_mac(m.group('mac'))
            if m.group('ip4'):
                ip = m.group('ip4')
                return self.fake_ip4(ip) if self._maps_ip(ip, kind) else ip
            if m.group('ip6'):
                try:
                    ipaddress.IPv6Address(m.group('ip6'))
                except ValueError:
                    return ''.join(
                        self.fake_word_in(w, allow) if w.isalpha() else w
                        for w in re.split(r'([^\W\d_]+)', m.group('ip6'))
                    )
                return self.fake_ip6(m.group('ip6'))
            if m.group('word'):
                return self.fake_word_in(m.group('word'), allow)
            num = m.group('num')
            return self.fake_number(num) if kind == 'name' and has_letters else num

        return TOKEN.sub(sub, text)

    def anonymise_json(self, obj, kind='name'):
        """Every string of a JSON document (keys too); identifiers made only of digits are kept."""
        if isinstance(obj, dict):
            return {self._json_str(k, kind): self.anonymise_json(v, kind) for k, v in obj.items()}
        if isinstance(obj, list):
            return [self.anonymise_json(v, kind) for v in obj]
        if isinstance(obj, str):
            return self._json_str(obj, kind)
        return obj

    def _json_str(self, s, kind):
        if IPV4.fullmatch(s):
            return self.fake_ip4(s)
        if re.fullmatch(r'[\d.:/ -]*', s):  # identifiers, times, port numbers
            return s
        return self.anonymise(s, kind)

    def learn_json(self, obj, kind='name'):
        if isinstance(obj, dict):
            for k, v in obj.items():
                self.learn(k, kind)
                self.learn_json(v, kind)
        elif isinstance(obj, list):
            for v in obj:
                self.learn_json(v, kind)
        elif isinstance(obj, str):
            if IPV4.fullmatch(obj):
                self.learn(obj, 'ip')
            else:
                self.learn(obj, kind)


# ---------------------------------------------------------------------------------------------------------------------
# Vocabulary kept
# ---------------------------------------------------------------------------------------------------------------------
def code_words(folder):
    """Words of the published LibrePulse code (engine, interface, server, contract): free of any real data."""
    out = set()
    for sub in ('librepulse', 'ui', 'server', 'contract', 'librenms-plugin'):
        for p in glob.glob(os.path.join(folder, sub, '**', '*'), recursive=True):
            if p.endswith(('.py', '.js', '.php', '.json', '.html')) and os.path.isfile(p):
                with open(p, encoding='utf-8', errors='replace') as f:
                    out |= words_of(f.read())
    return out


def librenms_words(librenms_dir):
    """Words of the device definitions of LibreNMS (vendors, models, OS names), for technical texts only."""
    out = set()
    for pattern in (
        'resources/definitions/os_detection/*.yaml',
        'resources/definitions/os_discovery/*.yaml',
        'includes/definitions/*.yaml',
    ):
        for p in glob.glob(os.path.join(librenms_dir, pattern)):
            with open(p, encoding='utf-8', errors='replace') as f:
                out |= words_of(f.read())
    return out


def config_fragments(conf_text, data):
    """Literal words of the rules people wrote (entity rules, naming patterns, keywords): names are cut on them."""
    out = set()
    for line in conf_text.splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            key, value = (x.strip() for x in line.split('=', 1))
            if key in ('ENTITY', 'NAMING_PATTERN', 'WATCH_KEYWORDS', 'END_DEVICE_NEIGHBOURS'):
                out |= words_of(value)
    for pattern in (data.get('corrections.json') or {}).get('naming_patterns', {}):
        out |= words_of(pattern)
    return out


# ---------------------------------------------------------------------------------------------------------------------
# Reading LibreNMS (read-only)
# ---------------------------------------------------------------------------------------------------------------------
def read_env(path):
    values = {}
    try:
        with open(path, encoding='utf-8') as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith('#') and '=' in line:
                    k, v = line.split('=', 1)
                    v = v.strip()
                    if len(v) >= 2 and v[0] == v[-1] and v[0] in '"\'':
                        v = v[1:-1]
                    values[k.strip().removeprefix('export ').strip()] = v
    except FileNotFoundError:
        pass
    return values


def connect(librenms_dir, account_file):
    import pymysql  # python3-pymysql, installed with LibrePulse

    env = read_env(os.path.join(librenms_dir, '.env'))
    acc = read_env(account_file) if account_file else {}
    user, password = env.get('DB_USERNAME', 'librenms'), env.get('DB_PASSWORD', '')
    if acc.get('DB_USERNAME') and acc.get('DB_PASSWORD'):
        user, password = acc['DB_USERNAME'], acc['DB_PASSWORD']
    kw = dict(user=user, password=password, database=env.get('DB_DATABASE', 'librenms'), charset='utf8mb4')
    if env.get('DB_SOCKET'):
        kw['unix_socket'] = env['DB_SOCKET']
    else:
        kw.update(host=env.get('DB_HOST', 'localhost'), port=int(env.get('DB_PORT') or 3306))
    return pymysql.connect(**kw)


def json_value(v):
    if isinstance(v, (dt.datetime, dt.date)):
        return v.strftime('%Y-%m-%d %H:%M:%S') if isinstance(v, dt.datetime) else v.isoformat()
    if isinstance(v, decimal.Decimal):
        return float(v)
    if isinstance(v, dt.timedelta):
        return int(v.total_seconds())
    return v


def read_database(conn):
    cur = conn.cursor()
    cur.execute('SET SESSION TRANSACTION READ ONLY')
    cur.execute('START TRANSACTION WITH CONSISTENT SNAPSHOT')
    cur.execute('SELECT UNIX_TIMESTAMP(), TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), NOW()), DATABASE(), VERSION()')
    now, offset, database, version = cur.fetchone()
    cur.execute(
        'SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = DATABASE() '
        'ORDER BY table_name, ordinal_position'
    )
    columns = {}
    for table, column, dtype in cur.fetchall():
        columns.setdefault(table, []).append((column, dtype))
    migration = None
    if 'migrations' in columns:
        cur.execute('SELECT migration FROM migrations ORDER BY id DESC LIMIT 1')
        row = cur.fetchone()
        migration = row[0] if row else None
    tables = {}
    for table, policy in TABLES.items():
        if table not in columns:
            continue
        # text columns are read only when listed above (default: not read); numbers and dates always
        cols = [
            (c, t)
            for c, t in columns[table]
            if policy is None or c in policy or (t.lower() not in TEXT_TYPES and not NEVER.search(c))
        ]
        names = [c for c, _ in cols]
        where = ''
        if table == 'eventlog':
            where = (
                f" WHERE datetime > NOW() - INTERVAL {EVENTLOG_DAYS} DAY OR message LIKE '%ifOperStatus: up -> down%'"
                " OR message LIKE '%status changed to Down%'"
            )
        elif table == 'ports_fdb' and 'updated_at' in names:
            where = f' WHERE updated_at > NOW() - INTERVAL {FDB_DAYS} DAY'
        key = names[0]
        cur.execute(f'SELECT {", ".join(f"`{c}`" for c in names)} FROM `{table}`{where} ORDER BY `{key}`')
        tables[table] = dict(columns=names, types=[t for _, t in cols], rows=[list(r) for r in cur.fetchall()])
    conn.rollback()
    sign = '-' if offset < 0 else '+'
    tz = f'{sign}{abs(offset) // 3600:02d}:{abs(offset) % 3600 // 60:02d}'
    return dict(taken_at=int(now), time_zone=tz, database_version=version, last_migration=migration), tables


def binary_ip(v):
    if isinstance(v, (bytes, bytearray)) and len(v) in (4, 16):
        return str(ipaddress.ip_address(bytes(v)))
    return None


# ---------------------------------------------------------------------------------------------------------------------
# LibrePulse files
# ---------------------------------------------------------------------------------------------------------------------
def read_librepulse(conf_file, var_dir):
    conf = ''
    if conf_file and os.path.exists(conf_file):
        with open(conf_file, encoding='utf-8') as f:
            conf = f.read()
    paths = {}
    for line in conf.splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            k, v = (x.strip() for x in line.split('=', 1))
            paths[k] = v
    data_dir = paths.get('DATA_DIR') or os.path.join(var_dir, 'data')
    state_dir = paths.get('STATE_DIR') or os.path.join(var_dir, 'state')
    kept = [
        line
        for line in conf.splitlines()
        if '=' in line and not line.lstrip().startswith('#') and line.split('=', 1)[0].strip() in LIBREPULSE_CONF_KEYS
    ]

    def load(folder, names):
        out = {}
        for n in names:
            p = os.path.join(folder, n)
            if os.path.exists(p):
                try:
                    with open(p, encoding='utf-8') as f:
                        out[n] = json.load(f)
                except (OSError, ValueError) as e:
                    print(f'  ! {p} not read: {e}', file=sys.stderr)
        return out

    return '\n'.join(kept) + '\n', load(data_dir, DATA_FILES), load(state_dir, STATE_FILES)


def conf_parts(line):
    """(key, [(text, kind) to anonymise | text kept]) of a librepulse.conf line."""
    key, value = (x.strip() for x in line.split('=', 1))
    if key == 'ENTITY':
        parts = [p.strip() for p in value.split(';')]
        return key, [(p, 'name') if i < 3 else p for i, p in enumerate(parts)], ' ; '
    if key in ('NAMING_PATTERN', 'VENDOR_TYPE'):
        left, _, right = value.rpartition(':')
        return key, [(left.strip(), 'name' if key == 'NAMING_PATTERN' else 'tech'), right.strip()], ' : '
    if key in ('ORGANISATION', 'WATCH_KEYWORDS', 'END_DEVICE_NEIGHBOURS'):
        return key, [(value, 'name')], ''
    return key, [value], ''


def anonymise_conf(an, conf):
    out = []
    for line in conf.splitlines():
        key, parts, sep = conf_parts(line)
        value = sep.join(an.anonymise(*p) if isinstance(p, tuple) else p for p in parts)
        out.append(f'{key} = {value}')
    return '\n'.join(out) + '\n'


# ---------------------------------------------------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------------------------------------------------
def strings_of(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield str(k)
            yield from strings_of(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from strings_of(v)
    elif isinstance(obj, str):
        yield obj


def written_by_people(snapshot):
    """The part of a snapshot that people wrote or that names the site: the public vendor registry and the
    machine values kept as they are (OS names, MIB names, states) are left out of the real-word check."""
    view = {k: snapshot.get(k) for k in ('librepulse_conf', 'data', 'state')}
    for table, d in snapshot.get('tables', {}).items():
        policy = TABLES.get(table)
        if not policy:
            continue
        idx = [i for i, c in enumerate(d['columns']) if policy.get(c) not in (None, 'keep')]
        view[table] = [[r[i] for i in idx] for r in d['rows']]
    return view


def check(snapshot, forbidden=(), real_words=(), addresses=True):
    """Problems found (empty list: nothing real seen)."""
    problems = []
    forbidden = [w.lower() for w in forbidden if w]
    real = {w for w in real_words if len(w) >= 4}
    seen = set()
    for s in strings_of(snapshot):
        if s in seen:
            continue
        seen.add(s)
        low = s.lower()
        found = list(re.finditer(r'(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.]*\d)', s)) + list(TRAILING_V4.finditer(s))
        for m in found if addresses else ():
            try:
                a = ipaddress.ip_address(m.group(1))
            except ValueError:
                continue
            if (
                a.is_private
                and not (a.is_loopback or a.is_reserved or a.is_link_local or a.packed[0] == 0)
                and (a not in FICTITIOUS_V4)
            ):
                problems.append(f'private address {a}')
        for m in re.finditer(r'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', s) if addresses else ():
            if not m.group(0).endswith('@example.org'):
                problems.append(f'mail address {m.group(0)}')
        if addresses and low.startswith('data:'):
            problems.append('picture data')
        for w in forbidden:
            # short words (acronyms) only as a whole, not inside another word: 'qzv' is not in 'aqzvo'
            if (w in low) if len(w) > 3 else re.search(rf'(?<![^\W\d_]){re.escape(w)}(?![^\W\d_])', low):
                problems.append(f'forbidden word #{forbidden.index(w) + 1} in "{s[:80]}"')
        if real:
            for w in token_words(s):
                if w in real:
                    problems.append(f'real word "{w}" left in "{s[:80]}"')
                    break
        if len(problems) > 5000:
            break
    return sorted(set(problems))


def print_problems(problems, limit=40):
    """One line per kind of problem (same word, same address...), with how many times and one example."""
    groups = {}
    for p in problems:
        key = re.sub(r' (left )?in ".*', '', p)
        groups.setdefault(key, []).append(p)
    for items in sorted(groups.values(), key=len, reverse=True)[:limit]:
        print(f'  - {items[0]}' + (f'   (x{len(items)})' if len(items) > 1 else ''), file=sys.stderr)
    if len(groups) > limit:
        print(f'  ... and {len(groups) - limit} other kinds', file=sys.stderr)


def read_words(path):
    if not path:
        return []
    with open(path, encoding='utf-8') as f:
        return [w.strip() for w in f if w.strip() and not w.startswith('#')]


def load_snapshot(path):
    with gzip.open(path, 'rt', encoding='utf-8') as f:
        snap = json.load(f)
    if snap.get('format') != FORMAT:
        raise SystemExit(f'{path}: not a LibrePulse anonymised snapshot')
    return snap


# ---------------------------------------------------------------------------------------------------------------------
# Commands
# ---------------------------------------------------------------------------------------------------------------------
def key_of(path):
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w') as f:
            f.write(secrets.token_hex(32) + '\n')
        print(f'  secret key created: {path} (stays on this server)')
    with open(path, encoding='utf-8') as f:
        return bytes.fromhex(f.read().strip())


def export(a):
    started = time.time()
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    code_dir = a.code_dir or (here if os.path.isdir(os.path.join(here, 'librepulse')) else '/opt/librepulse')
    allow = set(BUILTIN_WORDS) | code_words(code_dir)
    tech_allow = allow | librenms_words(a.librenms_dir)
    print(f'Vocabulary kept: {len(allow)} words (LibrePulse code in {code_dir}), {len(tech_allow)} for technical texts')

    conn = connect(a.librenms_dir, a.account_file)
    try:
        meta, tables = read_database(conn)
    finally:
        conn.close()
    for t, d in tables.items():
        print(f'  {t:26} {len(d["rows"]):>8} rows')
    conf, data, state = read_librepulse(a.conf, a.var_dir)
    print(f'LibrePulse: {len(conf.splitlines())} settings lines, {len(data)} data files, {len(state)} memory files')

    an = Anonymiser(key_of(a.key_file), allow, tech_allow, config_fragments(conf, data))

    def policy(table, column):
        p = TABLES[table]
        return 'keep' if p is None else p.get(column, None)

    def kind_of(table, column, value):
        k = policy(table, column)
        if k:
            return k
        return 'keep' if not isinstance(value, str) else 'name'

    # first pass: addresses and real words
    for t, d in tables.items():
        for row in d['rows']:
            for c, v in zip(d['columns'], row):
                if isinstance(v, (bytes, bytearray)):
                    ip = binary_ip(v)
                    if ip:
                        an.learn(ip, 'ip')
                else:
                    an.learn(v, kind_of(t, c, v))
    for line in conf.splitlines():
        for p in conf_parts(line)[1]:
            if isinstance(p, tuple):
                an.learn(*p)
    an.learn_json(data)
    an.learn_json(state)
    # words of names that are also technical vocabulary stay hidden in names AND in technical texts
    an.tech_allow = tech_allow - (an.real_words - allow)
    an.plan_networks()

    # second pass
    out_tables = {}
    for t, d in tables.items():
        rows = []
        for row in d['rows']:
            new = []
            for c, v in zip(d['columns'], row):
                k = kind_of(t, c, v)
                if isinstance(v, (bytes, bytearray)):
                    ip = binary_ip(v) if k == 'ip' else None
                    v = {'ip': an.fake_ip4(ip) if '.' in ip else an.fake_ip6(ip)} if ip else None
                elif k == 'drop':
                    v = None if v is None else ('' if isinstance(v, str) else None)
                elif k == 'ip' and isinstance(v, str):
                    v = an.fake_ip4(v) if IPV4.fullmatch(v) else an.anonymise(v, 'name')
                else:
                    v = an.anonymise(json_value(v), k) if isinstance(v, str) else json_value(v)
                new.append(v)
            rows.append(new)
        out_tables[t] = dict(columns=d['columns'], types=d['types'], rows=rows)
    if 'vendor_ouis' in out_tables:  # public registry, but only the vendors of the devices met are needed
        d = out_tables['vendor_ouis']
        i = d['columns'].index('oui') if 'oui' in d['columns'] else None
        if i is not None:
            prefixes = {m[:6] for m in an.macs}
            d['rows'] = [r for r in d['rows'] if str(r[i] or '').lower().replace(':', '')[:6] in prefixes]
    snapshot = dict(
        format=FORMAT,
        format_version=FORMAT_VERSION,
        **meta,
        tables=out_tables,
        librepulse_conf=anonymise_conf(an, conf),
        data={k: an.anonymise_json(v) for k, v in data.items()},
        state={k: an.anonymise_json(v) for k, v in state.items()},
        counts=dict(an.counts),
    )
    print('Replaced: ' + ', '.join(f'{v} {k}' for k, v in an.counts.items()))

    problems = check(snapshot, read_words(a.forbidden)) + check(
        written_by_people(snapshot), real_words=an.real_words - set(an.words.values()), addresses=False
    )
    if problems:
        print('CHECK FAILED, nothing written:', file=sys.stderr)
        print_problems(problems)
        return 1
    out = a.out or f'librepulse-snapshot-{dt.date.today().isoformat()}.json.gz'
    fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, 'wb') as raw, gzip.GzipFile(fileobj=raw, mode='wb', mtime=0) as gz:
        gz.write(json.dumps(snapshot, ensure_ascii=False, separators=(',', ':')).encode())
    print('Check passed: no real address, mail, picture or name left.')
    print(f'Written: {os.path.abspath(out)} ({os.path.getsize(out) // 1024} KiB, {time.time() - started:.0f} s)')
    return 0


def check_cmd(a):
    snap = load_snapshot(a.file)
    problems = check(snap, read_words(a.forbidden))
    print_problems(problems, 60)
    print(f'{a.file}: ' + ('CHECK FAILED' if problems else 'check passed') + f' ({len(read_words(a.forbidden))} words)')
    return 1 if problems else 0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    sub = ap.add_subparsers(dest='command', required=True)
    e = sub.add_parser('export', help='read LibreNMS and LibrePulse, anonymise, check, write the snapshot')
    e.add_argument('--out', help='snapshot file (default: librepulse-snapshot-<date>.json.gz here)')
    e.add_argument('--librenms-dir', default='/opt/librenms')
    e.add_argument('--account-file', default='/etc/librepulse/db-account.env')
    e.add_argument('--conf', default='/etc/librepulse/librepulse.conf')
    e.add_argument('--var-dir', default='/var/lib/librepulse')
    e.add_argument('--code-dir', help='LibrePulse code (default: this checkout, else /opt/librepulse)')
    e.add_argument('--key-file', default=os.path.expanduser('~/.config/librepulse/snapshot-key'))
    e.add_argument('--forbidden', help='file of words that must not appear (one per line)')
    c = sub.add_parser('check', help='look for real data left in a snapshot')
    c.add_argument('file')
    c.add_argument('--forbidden', help='file of words that must not appear (one per line)')
    a = ap.parse_args(argv)
    return export(a) if a.command == 'export' else check_cmd(a)


if __name__ == '__main__':
    sys.exit(main())
