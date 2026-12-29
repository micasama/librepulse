# Bench scenario

Fake LibreNMS network built by `scenario.py`. Clock frozen at **2026-12-01 12:00:00 UTC**.
Addresses are fictional (10.98.0.0/16, 10.99.0.0/16); names, serial numbers and MAC prefixes are invented.
Vendor names are real: they are detection data, as in the recognition tables.

## Devices

| Device | LibreNMS type / os | What it exercises |
|---|---|---|
| core-1 | network / comware | IRF stack, 2 members (24 copper + 4 SFP+ each); Bridge-Aggregation, VLAN interface, loopback, NULL, management port and sub-interface all ignored |
| sw-hq-stack | network / comware | IRF stack, 3 members (48 copper PoE + 4 SFP+); access ports, phones, an access point, flapping port, free ports |
| sw-hq-1 | network / procurve | numbered ports, dual-personality ports 21-24 (MAU: fibre/copper), trunk `Trk1`, VLAN interfaces named `SERVERS 2` and `402` (must not become ports 2 and 402) |
| sw-site-1 | network / ios | FastEthernet access ports (100 Mb/s is normal), gigabit uplinks drawn as cages, CDP towards the core, phone / AP / camera announcing themselves in LLDP |
| sw-site-2 | network / comware | unreachable (ICMP), ports kept from its last poll, LibreNMS placeholder location "Hangzhou, China" hidden, model taken from sysDescr |
| sw-dc-1 | network / arubaos-cx | 25G uplinks, server known to LibreNMS, VM hosts (VMware prefix), 41 VMs on one port (link, not detailed) |
| sw-annex-1 | network / comware | LLDP table empty now, 4 neighbours at the previous run ("neighbours lost"); PoE walk times out |
| sw-ping-only, sw-disabled, sw-ignored | network | never collected (ping only, disabled, ignored) |
| fw-1, srv-1 | firewall, server | known neighbours that are not switches: extra nodes on the link map; fw-1 holds the ARP table |
| wlc-1 | wireless / generic | Wi-Fi controller (has rows in `access_points`) |
| ap-hall, ap-office, 10.98.30.11, ap-lost, ap-storeroom | wireless / ping | access points: located by ARP + MAC table; offline and located from memory; announced in LLDP without a name; online but never located; offline and never located |
| prn-hall | printer / ping | device followed by LibreNMS: its type is "certain" |

## Links

- core-1 XGE1/0/25 and XGE2/0/25 to sw-hq-stack XGE1/0/49 and XGE2/0/49 (aggregate across stack members), seen from both ends (deduplicated).
- core-1 XGE1/0/26 to sw-dc-1 1/1/49 (25G, errors, 92 % load); sw-dc-1 1/1/50 to core-1 XGE2/0/26 seen from one end only.
- core-1 GE1/0/24 to sw-hq-1 port 24 (dual-personality port used with an SFP).
- core-1 GE2/0/24 to sw-site-1 Gi0/1: LLDP on one side, CDP with a FQDN on the other.
- core-1 GE1/0/23 to sw-site-2: down, 3 real outages, error rate frozen at the last active poll.
- core-1 XGE1/0/28 to fw-1, sw-dc-1 1/1/1 to srv-1: known devices, not switches.
- sw-hq-1 port 7 to `mini-switch` (unknown to LibreNMS, network: alert-worthy, not on the map); port 5 to `linux-box` (not network).

## Outages (eventlog)

Real (`ifOperStatus: up -> down`): core-1 GE1/0/23 ×3, sw-hq-stack GE2/0/10 ×12 (flapping, with recoveries in between),
GE1/0/40 (AP port), GE3/0/20 30 h ago (outside 24 h: only moves "last seen active"), sw-hq-1 port 21 (fibre), sw-dc-1 1/1/1 (server).

False, must count 0: `ifOperStatus:  -> down` ×5 (discovery timeout), `ifOperStatus: lowerLayerDown -> down`,
`ifOperStatus: down -> up`, `ifAdminStatus: up -> down`, `ifAlias: x -> down`, device down and reboot messages.

Access points (`device_outages`): ap-office down for 3 h plus one outage today, ap-hall two short outages (one today), ap-storeroom down for 20 days.

## Ports

10 Mb/s (core-1 GE1/0/7 half duplex, sw-site-1 Fa0/10), 100 Mb/s on gigabit ports (core-1 GE1/0/8, sw-hq-1 port 11), errors on active ports,
admin down ports, default Comware description hidden, `* name *` description trimmed, HTML in a description,
free ports from the activity memory (40 and 100 days, never active, recently used, memory older than the last outage),
STP blocking port, tagged and untagged VLANs with conflicting names (`USERS` / `Users`), optical levels and modules.

## End devices and recognition

PCs named by the `pc-####` rule and `desktop-*` default names, phones (Mitel), cameras (Axis, LLDP), printers (default name `mfp*`,
followed by LibreNMS, vendor added by `CONSTRUCTEUR_TYPE`), name and vendor in disagreement, random MACs, VMs (prefix),
payment terminal, mini-PC without IP, manual correction (type and name), fabricated PTR name ignored,
stale MAC entries (> 7 days) ignored, ARP memory entries older than 30 days forgotten.

Desk switches suspected: TP-Link seen on the port, 2-3 phones on one port, 5 vendors, 2 vendors.

## Health

CPU 92 % (warning) and 99 % (saturated), memory 95 % (virtual pool and deleted pool ignored), temperature over a plausible limit,
implausible discovery limit replaced by defaults, failed and inactive power supplies, unknown state skipped, other state as warning,
stopped fans with and without a minimum, duplicate sensor rows, optic module sensors skipped, disabled-alert and deleted sensors ignored.

## SNMP (fake `lnms`)

PoE on sw-hq-stack (delivering, searching, fault, disabled) and sw-hq-1; "No Such Object" on sw-site-1 (forgotten);
timeout on sw-annex-1 (previous reading kept). MAU on sw-hq-1: port 21 fibre, 22 copper (MIB name), 24 fibre.
Programs: srv-files (Windows) gives its services, processes and software, one service watched there is stopped, java.exe is over its
memory limit and a software is missing; srv-1 hides its list; the other servers do not answer.

## Behaviours of 2.10.1 worth knowing (recorded as they are)

The reference records what 2.10.1 does, including these points the bench brought out. Fixing them in the new version
will show up as expected differences.

1. An access point announced in LLDP without a system name gets the name `?` in `bornes.json` (instead of its address or DNS name).
2. In `bornes.json`, `pid` is a string when the place comes from this run and a number when it comes from memory.
3. The desk-switch map flags VM hosts (sw-dc-1 1/1/2 and 1/1/3) as "Très probable": VMware MACs count as an unknown vendor.
4. Wi-Fi clients are recognised only behind an access point proven by LLDP, not behind one located by ARP + MAC table (ap-hall).
5. In `vlans.json`, a phone port with a tagged voice VLAN counts as a link, not an access port.
6. Ports without VLAN rows fall back to `ifVlan`, so every port of sw-hq-stack (down ones included) appears as an access port of VLAN 10.
