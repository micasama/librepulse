# Data contract

Version 1.11.0 — micasama — GPL-3.0-or-later

The collection engine writes JSON documents; the web interface only reads them. This contract is the only thing the
two sides share: the interface never reads LibreNMS, the engine never builds HTML. The LibreNMS plugin uses the same
interface, on the same documents.

The JSON Schemas in [`contract/schemas/`](../contract/schemas) are the reference (JSON Schema 2020-12, strict: no
undeclared key). This page explains what the schemas cannot say: meaning, units, choices. One valid example of each
document is in [`contract/examples/`](../contract/examples) and is checked by `tests/engine/test_foundations.py`.

## Versioning

`contract_version` (semver) is written in every document and in `librepulse/__init__.py` (`CONTRACT_VERSION`).

| Change | Version |
|---|---|
| new optional key, new document, new value in an enumeration | minor (1.1.0) |
| wording of a description, example fixed | patch (1.0.1) |
| key removed or renamed, type or unit changed, meaning changed, key made required | major (2.0.0), schemas move to `/v2/` |

Since 1.1.0 (LibrePulse 3.0.3) the schemas accept any 1.x `contract_version`, so a document written by an older 1.x
engine or saved by an older page (`settings`, `corrections`) stays valid. Added in 1.1.0: `switches[].last_polled_at`,
`ports[].idle_since_restart` (faceplate) and `since_restart` of the `unused` findings; `port_id` of both ends of a
link (`links.json`); `by_device` {device id: [in, out]} and `by_port` {"deviceId|portId": [in, out]} in the points of
`traffic.json` (bit/s, every switch, the ports of the links between devices and the ports chosen in the « Ports
surveillés » widget, kept 24 hours only so that the history stays small); `watched_ports` and `watched_names` in the
values of `settings.json` (ports chosen with « Surveiller », read by the collector; since 3.2 also `watched_ports` of each
account, see « Dashboards of each account » in `web-interface.md`).

Added in 1.2.0 (LibrePulse 3.0.4): `deduced` and `sources` of a link and the `doubts` list (`links.json`), the protocol
`STP` of a neighbour (faceplate); `name_source` of a connected device; `access_points` of a switch and of a port,
`access_point` of a neighbour, `port_devices` of a connected device and `random_addresses` (`endpoints.json`), and `access_point` as reason to watch a port. An access point is no longer a `network`
neighbour: its cable is not a link between switches. `present` of a connected device (faceplate). `layout_recognised` of a switch, and the medium `sfp56`. New document `maintenance`. New document `firewalls`,
where `ha` always says what is known of high availability (`on`, `deduced`, `off`, `unknown`). `aggregates` of a switch and `aggregate` of a port (faceplate) and of the ends of a
link (`links.json`): `source` says where the ports come from, `inactive_ports` are only probable.

Added in 1.3.0 (LibrePulse 3.1): document `loops`; `broadcast_in_per_second` of a port (faceplate).
Also in 1.3.0: effects of the live map (`tv_effects`, `tv_effects_auto`, `tv_hive_seconds`, `tv_hive_page`, `tv_hive_open`) and
radio (`tv_radio` and `tv_radio_*`) in the values of `settings.json`; `classic` was missing from the values of `tv_layout`. Documents `news` and `news_settings`; `news_*` in the values of
`settings.json` (where the alerts are shown, which ones, those marked as handled).

Added in 1.4.0 (LibrePulse 3.1): document `ups`, the UPSs that LibreNMS follows.

Added in 1.5.0 (LibrePulse 3.1): document `equipment`, the servers, storage and Wi-Fi controllers that LibreNMS follows.

Added in 1.6.0 (LibrePulse 3.2): document `brands`; `os`, `memory_pools`, `ports`, `outages_30d`, `dhcp`, `guests`, `sessions` and
`processes` of a machine (`equipment.json`); `brand_logos` in the values of `settings.json`. The engine always writes them; a
document of an older engine has none.

Added in 1.7.0 (LibrePulse 3.2): kinds `printer` and `other`, and `consumables` (toners, drums, paper) in `equipment.json`, which now has
every device LibreNMS follows that is in no other document (switches, firewalls, UPSs, access points). `relay` of a port
(`devices/<id>.json`): the port leads to a switch or a device LibreNMS does not follow, with the switches seen behind it.
`corrections.json`: `brand` and `location` of a device, and `followed` ({device_id: {name, location, brand, model}}), written by hand
where SNMP gives nothing or a wrong value. The engine leaves its own documents as LibreNMS reads them (it only looks for the logos of
these brands); a reader puts these values in their place, as `ui/core/written.js` does.

Since LibrePulse 3.2.1, still 1.7.0: `ignored_ports` and `ignored_alerts` in the values of `settings.json`, read by the page only
(`ui/core/choices.js`, `ui/core/alerts.js`). The documents of the engine keep every alert.

Added in 1.8.0 (LibrePulse 3.3): `catalogue` of a firewall box (`firewalls.json`) and of a machine of kind `other` or `wifi_controller`
(`equipment.json`): the ports of its model in the NetBox device type library, null when the model is not known for sure. `catalogue` of
`server.json`: the file in use, its date and where it comes from. `device_catalogue` in the values of `settings.json`.
Documents `programs` and `program_settings`; `programs` and the reasons `program`, `program_memory` and `software` of a machine (`equipment.json`).
New document `network_health`. In `ignored_alerts`, device 0 stands for the network: its codes are those of the checks of this document.
`spanning_tree` (`loops.json`); `copper_module` of a port and of a finding, also a reason of `relay` and `watch`; reason `neighbour` of `relay`, with
`neighbour`: the switch that announces itself and that LibreNMS does not follow. Documents `loop_details` and `loop_live`; `ring` of a loop.

Added in 1.9.0 (LibrePulse 3.3.1): documents `thresholds` and `threshold_settings`. `minutes` of `program_settings` may be null: the common delay
(threshold `program_stopped`). Before 1.9.0 every machine was written with 10: read as null in an older document. `percent_low`, `percent_warn`
and `load_limit` (`ups.json`) are the limits really used, the common ones of LibreNMS replaced by the thresholds.

Added in 1.10.0 (LibrePulse 3.3.2): threshold `waste_toner`; `room_percent` of a consumable and reason `waste_toner` (`equipment.json`).

Added in 1.11.0 (LibrePulse 3.3.2): document `page_counters`; `pages` of a machine (`equipment.json`); `copy_prices` in the values of
`settings.json` (read by the page only). `wear` and reason `worn_part` of a machine (`equipment.json`).

The interface accepts any 1.x document: it ignores keys it does not know and shows an unknown enumeration value as
is. On a different major version it says so instead of drawing something wrong.

## Conventions

- Keys in English, `snake_case`. No one-letter keys, no positional arrays: every value has a name.
- Times: Unix seconds (UTC), integers, keys ending in `_at`, `_since` or `last_seen`. Durations: `_seconds` / `_days`.
  Never preformatted text; the interface formats in the reader's language and time zone.
- Rates in bit/s (`_bps`), errors in errors per second (`_per_second`), shares in percent (`_percent`), light in dBm.
- Identifiers: `device_id` and `port_id` of LibreNMS, as integers. A switch is identified by `device_id`, never by
  its name (names change, contain any character, and are not unique across sites).
- MAC addresses: `aa:bb:cc:dd:ee:ff`, lower case.
- Enumerations are codes (`workstation`, `delivering`, `uplink`); the interface translates them (FR/EN).
- Unknown is `null` (or an empty list), never a made-up default: the interface shows "unknown", not a false value.
- Every document starts with `contract_version`, `document` (its name) and `generated_at`.

## Documents

Paths are relative to the data folder the engine writes and the interface reads.

| Document | Path | Content |
|---|---|---|
| `meta` | `meta.json` | run summary: when, how long, LibreNMS schema status, documents written, anomaly counts. Written last. |
| `schema` | `schema.json` | LibreNMS schema check, feature by feature (see below) |
| `anomalies` | `anomalies.json` | every problem met during the run |
| `switches` | `switches.json` | one summary per switch, entities, notable ports (`findings`) for the home page |
| `faceplate` | `devices/<device_id>.json` | one switch: device, stack members, ports, connected devices, neighbours, health |
| `links` | `links.json` | network devices and the links between them (map) |
| `loops` | `loops.json` | loops and broadcast storms: the ports to unplug, the links that carry the storm, those over for less than a day |
| `loop_details` | `loop-details.json` | for each storm of `loops`: switches and links it goes through, measurements, story |
| `loop_live` | `loop-live.json` | written by `librepulse watch-loops` while a probable storm lasts: its ports read every 15 seconds. Missing until a first loop |
| `network_health` | `network-health.json` | health report of the network: one check per question, what is found and where |
| `ups` | `ups.json` | UPSs followed by LibreNMS, from their sensors: what feeds the output, phases of the input, bypass and output, battery as a whole, alarms, last test, outlets, probes, and `reasons`: what is to be looked at |
| `equipment` | `equipment.json` | servers, storage and Wi-Fi controllers followed by LibreNMS: processor, memory, volumes, and from their sensors disks, arrays, power supplies, fans, memory modules, probes; `reasons`: what is to be looked at |
| `page_counters` | `page-counters.json` | page counters of the printers, one reading a day. Also the memory of the engine: it reads this document again at each run |
| `brands` | `brands.json` | brands named in `ups` and `equipment`, with the logo the LibreNMS of the site has for them (data address, empty when it has none) |
| `access_points` | `access-points.json` | access points monitored by ping, with the switch port they hang from |
| `endpoints` | `endpoints.json` | every device seen in the MAC tables in the last 7 days, once, at its nearest port. `port_devices`: that port leads to other equipment and shows this many devices, the exact socket is unknown |
| `vlans` | `vlans.json` | per VLAN and switch: access, voice and trunk ports |
| `networks` | `networks.json` | IP networks seen, reverse DNS coverage |
| `traffic` | `traffic.json` | total traffic, one point per run, 7 days (by switch and by port: 24 hours) |
| `corrections` | `corrections.json` | **input**: names, types, brands, locations and models fixed by hand, naming patterns, written by the interface |
| `dns_settings` | `dns-settings.json` | **input**: DNS servers (with their replicas) and the server of each network, written by the interface |
| `settings` | `settings.json` | **input**: common settings of the page (appearance, refresh, home page and alert choices), saved by an administrator from « Paramètres > Enregistrement »; each browser can change them for itself. The engine reads `watched_ports` (traffic history) and `desk_verdicts` (LibreNMS map « Desk switches »); `ignored_ports` (ports whose outages are not reported any more) and `ignored_alerts` (alerts of an equipment ignored with a comment) are read by the page only |
| `server` | `server.json` | written by `librepulse tasks`: state of the services, of LibreNMS and of LibrePulse, certificate, backups, last requests of the page and their results, DNS tests |
| `news` | `news.json` | written by `librepulse news`: security alerts of CERT-FR, CISA and the NVD, technology news, brands of the network they name, state of each source |
| `news_settings` | `news-settings.json` | **input**: sources, other feeds, products followed and proxy, written by the interface |
| `maintenance` | `maintenance.json` | written by `librepulse tasks` while a command runs: last run of each LibreNMS command of « Paramètres > Maintenance LibreNMS », its output and what it means (`code`, `values`). Served to administrators only, missing until a command has run |
| `programs` | `programs/<device_id>.json` | one server: its Windows services, processes and installed software, read through SNMP once a day or when asked. Served to administrators only |
| `program_settings` | `program-settings.json` | **input**: the programs watched on each server, the memory a process may use, and how long one must be stopped to be reported, written by the interface |
| `thresholds` | `thresholds.json` | the alert thresholds, their ready-made values, and the worst measurement of each port or device over the last 7 days |
| `threshold_settings` | `threshold-settings.json` | **input**: the thresholds chosen in the interface, only those that differ from `base` |

Each document is written to a temporary file then renamed: a reader never sees half a document.

Not part of the contract: the engine's memory between runs (ARP history, port activity, access point places, DNS
cache). Those files are private to the engine, may change at any version and are never served.

## Meaning of the less obvious fields

**`schema`** — produced by `python3 -m librepulse check-schema --json` and by every run. `status` is `blocking` when
devices or ports cannot be read (nothing is produced), `degraded` when a feature is off or an optional column is
missing, `ok` otherwise (the informative `librenms_version` feature does not count). `effects` says in one sentence
what the user loses. The interface shows this report on its status page.

**`anomalies`** — `code` is stable (`db.unavailable`, `schema.feature_off`, `schema.column_missing`, `snmp.timeout`...),
`message` is English for logs, `subject` says what it is about (table.column, port, file). Identical anomalies are
merged and counted. Severities: `info` nothing missing; `warning` one value missing; `error` a feature or a device
missing; `fatal` no usable result.

**Ports** (`faceplate.ports[]`)
- `vlans` comes from the VLAN table of LibreNMS only. `tagged` is `null` when LibreNMS does not record it. A port
  without VLAN rows has an empty list: `ifVlan` is no longer used as a fallback (see changes).
- `errors_*_per_second` are those of a port that is up. On a port that is down, LibreNMS keeps the rate of its last
  active poll (frozen, sometimes huge): it goes to `stale_errors_per_second`, shown but never alerted.
- `error_ratio_percent`: errors / (unicast packets + errors) × 100, `null` when there is no traffic or no error.
- `watch`: why an outage on this port deserves an alert (`uplink` to a network neighbour, `access_point`, `optical` port,
  `high_speed` 10 Gb/s and more, `flagged` by a keyword of the description); `null` for an ordinary access port.
- `idle_seconds` / `never_up`: how long the port has been down, from the engine's memory and the event log.
- `idle_since_restart` (1.1.0): the port has been down at least since the switch restarted, and nothing older is
  known (a restart resets the last change of the ports, and the memory of the engine did not know the port before):
  `idle_seconds` then counts from the restart. Such a port is listed as unused (`since_restart` in the finding) once
  the restart is at least a quarter of the threshold old (7 days for 30), rather than not at all.
- `mac_count`: distinct MAC addresses seen in the last 7 days; above the configured threshold the port is treated as
  a link and its `devices` are not detailed.
- `status_changed_at`: when the port took its current state (`ifLastChange` corrected by uptime).

**Connected devices** (`endpoint`) — `type` and `proof_level` come from the recognition rules; `proof.source` says
which rule decided (`manual`, `lldp`, `default_hostname`, `naming_pattern`, `vendor`...), `proof.detail` the value
that matched. `wifi_client` is true for a device seen behind an access point. `name_source` says where the name comes
from: `manual`, `dns` (reverse DNS of the address ARP gives for the MAC address), `lldp` (announced by the device), or
`none`: the interface then shows the MAC address and the vendor, never an invented name. `devices` holds every address of
the last 7 days; `present` (1.2.0) tells the ones the last reading of the MAC table (`mac_table_read_at`) still saw.

**Findings** (`switches.switches[].findings[]`) — the notable ports the home page tiles list, one object per port
and reason, `kind` saying which: `errors`, `stale_errors`, `outages`, `unused`, `desk_switch`, `relay` (1.7.0: a link to a switch LibreNMS does not follow), `slow`.

**Links** — one entry per physical link, deduplicated (each link is seen from both ends). A neighbour known to
LibreNMS but not followed as a switch (firewall, server) is an `external:<device_id>` node. `sources` lists what proves
the link: `lldp`, `cdp`... and what else says the same, `stp` (the bridge designated on the port), `mac` (address of the
other switch in the MAC table of that port), `arp` (that address is the one of its management interface). `deduced` is
true for a link LLDP/CDP does not report: the spanning tree **and** the MAC tables agree on it, never one source alone
(`librepulse/analysis/cabling.py`). What the spanning tree suggests without that agreement is not a link: it goes to
`doubts` with a `reason`: `blocked` (port blocked, no address is learnt there), `stp_only` (no MAC table confirms),
`mac_elsewhere`, `several_ports`, `other_neighbour` (another source says something else), `shared_port` (several switches
behind the same port: an unknown device stands between). On a faceplate, such a neighbour has the protocol `STP`.

**News** (`news.json`) — `brand` is the key of an entry of `brands`: a company of the network, seen through a MAC address, a
switch or a firewall, that the notice names. It never says that a device is vulnerable: the version is still to be checked.
`product` is the followed product found in the text. `source`: `certfr_alert`, `certfr_notice`, `cisa` (catalogue of exploited
flaws, one entry per product and day), `cve` (critical ones of the last days). Notices about nothing seen here are left out,
except the exploited ones. `sources[].read_at` is the last reading that worked and `error` why the last one did not
(`unreachable`, `refused`, `http`, `too_large`, `format`, `address`): the former list stays. `enabled` is false with `NEWS = no`.
`release` is the last published version of LibrePulse, null when it was never read; the interface compares it with
`generator.version` of `meta.json`.

**Equipment** (`equipment.json`) — one entry per machine. A server and its management card (iDRAC, iLO...) are two devices of
LibreNMS: they are one entry only when both give the same serial number, never because their names look alike. `hardware_from`
is the one whose sensors describe the parts. The level of a part is the one LibreNMS gives to its state; `unknown` is an empty
slot or a state the brand does not explain. A volume is `warning` from 90 % and `critical` from 97 %. The parts of a device that
does not answer any more are its last readings: they are not counted in `reasons`. `detailed` is false when LibreNMS only pings it.
`os.hypervisor` is only given when every network card has an address of that hypervisor, or when the model names it: empty does not
prove a real machine. `ports[].slot` is the PCI bus: it groups the ports of one card, it is not the number of the slot at the rear.
`dhcp` comes from the Windows DHCP server, `guests` from the hosts LibreNMS lists the virtual machines of (VMware, Proxmox, libvirt, XCP-ng).
`other` is a device whose LibreNMS type is none of the above: router, box, controller, often behind ping. In `consumables` a toner is
`warning` from 10 % left and a paper tray when empty; a drum is `unknown`: the brands do not agree on what 0 % means. A waste box is
`warning` from 10 % of room left (`room_percent`). The Printer-MIB gives the room left, some printers how full the box is: the engine
remembers which way the number goes (`waste-boxes.json`). Until it is sure, or for a 0 that never moved, `room_percent` is null and the
level `unknown`.

**Wear parts** (`wear` of a printer) — the levels LibreNMS keeps, and what the printer says itself: the alerts of its screen (`prtAlertTable`)
and the raw level of its supplies, read with the page counters and kept in `printer-parts.json`. The code of an alert is trusted first, then its
text when the code says nothing. A level alone gives `replace` or `soon` only once it was seen going down; before that a very low one is `check`.
Only `fault` and `replace` make the reason `worn_part`. `librepulse/analysis/printer_parts.py`.

**Page counters** (`page-counters.json`, `pages` of a machine) — read about once an hour by `lnms snmp:walk`, at most 20 printers per run
(`librepulse/sources/page_counters.py`). `total` is the counter of the Printer-MIB; `mono`, `low` and `colour` come from the tables of
each brand (`librepulse/analysis/page_counters.py`) and are given only when they add up to it: `null` otherwise. When all the toners of a printer
are black, every page is black. `readings` has one list per field, to stay small: the item at one place of each list makes one reading. The
pages of a period are the last reading of the period less the last one before it; the step to a reading with `restart` is not counted.
A damaged document is renamed `page-counters-damaged-<time>.json`, never written over.

**Catalogue** (`catalogue` of a firewall or of a machine) — a fallback, for the models the interface has no drawing for. `sockets` gives the ports
in the order of the library, by runs of one kind (`rj45`, `sfp`, `sfp+`, `sfp28`, `qsfp`, `mgmt`); the library does not say where they
are on the box, and it can be wrong. `units` is 0 for a box that is not a rack one, `supplies` is 0 when not known. The model is matched
strictly (`librepulse/sources/catalogue.py`): several devices with other ports under one name, or many fewer ports than LibreNMS reads, give null.

**Network health** (`network-health.json`) — found by `librepulse/analysis/network_health.py` from the other documents, the event log and
the spanning tree of LibreNMS, and eight of its settings read once a day by `lnms config:get` (seven discovery modules, `enable_syslog`; never a password).
The checks come in the order in which to deal with them. `state` is `unknown` when the data to answer is missing: a reader must not show it as fine.
The document only holds codes, numbers and places; the explanations and the steps are texts of the interface (`health.check.<code>`). `no_syslog` is left
out when LibreNMS is not set to receive the logs. LibreNMS writes at most one topology change per switch and per poll: the numbers per day are a minimum.

**Thresholds** (`thresholds.json`) — table and preview of `librepulse/analysis/thresholds.py`. A place is reported when its `value` reaches the
threshold (goes down to it when `below`; the warning of `ups_battery` only under it), so that a reader counts the alerts of any setting. `reading` is what was measured when it is another
number: a port usually quiet is reported from 30 % of the storm threshold. A place judged by a limit of its own is not there.

**Programs** (`programs` of a machine) — what an administrator chose to watch, read at each run by `lnms snmp:walk` (`librepulse/sources/programs.py`).
`state`: `running` (service, process), `present` (software), `waiting` (not there, for less than `minutes`), `stopped`, `missing`
(software), `memory` (above its limit for `minutes`), `unknown` (not read this time: the machine did not answer, nothing is judged and
its delay starts again). `since` is the first reading that found this state: SNMP gives no start time, so a program restarted between
two readings is not seen. `list`: `hidden` when the machine answers without this part of SNMP (default of Debian and Ubuntu), `silent`
when it does not answer. A service is known by its displayed name. Windows seems to list the running services only: one that is not in
the list is stopped. Linux has no list of its services in SNMP, only processes. The version is taken out of the name of a software (`7-Zip 22.01 (x64)`:
`7-Zip (x64)`, `22.01`), so that an update is not a disappearance.

**Loops** (`loops.json`) — found by `librepulse/analysis/loops.py` from the broadcast each port receives (read by LibreNMS
at each poll), always clues to check on site. `level`: `probable` (the only one that raises the red band), `possible`,
`held` (the spanning tree blocks a socket with no switch behind it: the loop does no harm). `reason`: `storm` (at least
`threshold_per_second`, and 3 times the usual rate of the port), `jump` (20 times the usual rate, under the threshold),
`own_cable` (cable back to the same switch), `flapping` (the port goes to forwarding 100 times a day or more), `blocked`.
`port_id` is `null` when only a link shows the storm (`seen_on`): the place is somewhere under that switch. `transit`
lists the links that carry it, never its source. `reading_lost`: the switch stopped answering, its last values are kept
for an hour. `usual_*` is the average of about 7 days, `null` during the first hour. `ports_counted` at 0 means that no
switch counts the broadcast: silence then proves nothing. `stranger` depends on the MAC tables, read at each discovery
(6 hours by default): it is often missing at the beginning of a loop.
`ring`: switches of a loop between switches; `port` is then the end of the cable to unplug first.

**Way of a loop** (`loop-details.json`, `librepulse/analysis/loop_path.py`) — `kind` `port`: the links that carry the storm are followed from
the switch it comes in by up to the most connected one; `switches` goes from that one to the source, the other switches reached are in
`spread`. `kind` `ring`: links that carry it in both directions and come back to their starting point; `cut` is the one to unplug first
(`cut_reason`). A link is read from its other end when a switch no longer answers. What a link carries is what its end `received`,
else what the other one sent. In `loop-live.json`, `state` is `calm` when the port is off or nothing is left on it for two readings; a
switch that does not answer proves nothing. Both keep the `id` of the loop.

`spanning_tree` (`librepulse/analysis/spanning_tree.py`): a tree that changes at least 20 times an hour on average, in 9 hours out of 10,
over the last 24 full hours; the median of its switches is counted, since they all see the same changes (many count one change several times). Empty until 20 of these hours were
read. LibreNMS does not say by which port a change comes in: the interface gives the commands that do, starting at the root.

## Changes from 2.10.1

The regression bench (`bench/`, reference 2.10.1) shows these as expected differences.

1. An access point announced in LLDP without a name is named by its DNS name, else its IP, never `?`.
2. `port_id` is always an integer (it was a string or a number depending on where the place came from).
3. VMware MAC addresses on a switch port are a virtual machine host (`virtual_host`), not an unknown vendor: a VM
   host is no longer flagged as a desk switch.
4. Wi-Fi clients are recognised behind any access point whose place is known, proven by LLDP or located by ARP and
   MAC table; `proof_level` is one step lower in the second case.
5. A phone port carrying a tagged voice VLAN is an access port of its data VLAN and a `voice_ports` entry of the
   voice VLAN, not a link.
6. No fallback to `ifVlan` for ports without VLAN rows: their VLAN is unknown (empty list), instead of every port of
   the switch, down ones included, showing in the native VLAN.
7. The devices only seen on a port with more than 30 of them (unsupervised switch, other site, busy access point) are
   in `endpoints`, once, with `port_devices`; 2.10.1 left them out of its search and of its counts.
8. `optical_dbm` is read from the sensor that names the whole port: `1/0/2` no longer gets the light level of `1/0/25`.

Also:
- all times are Unix seconds (2.10.1 mixed ISO text, `dd/mm HH:MM` text and Unix seconds);
- 2.10.1 read `ifHighSpeed`, `ifInNUcastPkts_rate`, `ifOutNUcastPkts_rate` and `ifInBroadcastPkts_rate`, which no
  LibreNMS version has: its broadcast rate was always 0 and is dropped (1.3.0 reads the right one, in `ports_statistics`);
- `switch.mac` of 2.10.1 was the time the MAC table was last read: it is `mac_table_read_at`;
- one-letter keys and positional arrays (`pe`, `pc`, `pl`, `sb`, `sa`, `sk`, `l10`, `l100`, `bornes[].c`...) are
  named objects;
- `version` of the software is in `meta.generator` only (it was copied into several files);
- the DNS servers of each network (`etat/dns_reseaux.json` of 2.10.1) are the `dns_settings` document, and the
  state of the server (services, certificate, backups) the `server` document; both were private files of 2.10.1.

## From 2.10.1 to 1.0 (for the bench comparison)

| 2.10.1 | 1.0 |
|---|---|
| `donnees/index.json` | `switches.json` |
| `index.switchs[].id` (text), `fichier`, `nom`, `ip`, `site` | `device_id` (integer), `path`, `name`, `hostname`, `entity` |
| `index.switchs[].modele`, `marque`, `famille`, `serie`, `lieu`, `joignable`, `mac` | `model`, `brand`, `family`, `serial`, `location`, `reachable`, `mac_table_read_at` |
| `index.switchs[].ports`, `actifs`, `erreurs`, `coupures`, `vp` | `ports_total`, `ports_up`, `ports_with_errors`, `outages_24h`, `lost_neighbours` |
| `index.switchs[].sa` = [state, ko, av, cpu, mem, temp, info] | `health` {state, critical, warning, cpu_percent, memory_percent, temperature_c, info} |
| `index.switchs[].sk` = [[cat, name, state, value, critical]] | `health_issues[]` (`health_component`) |
| `index.switchs[].pe` / `pef` / `pc` / `pl` / `sb` / `l10` + `l100` | `findings[]` of kind `errors` / `stale_errors` / `outages` / `unused` / `desk_switch` / `slow` |
| `index.entites[]` {nom, complet, icone}, `sites` | `entities[]` {id, name, full_name, icon} (order = configuration order) |
| `index.bornes` = [total, offline, unlocated] | `access_points` {total, offline, unlocated} |
| `donnees/<name>.json` | `devices/<device_id>.json` (`faceplate`) |
| `switch` {id, nom, ip, modele, os, version, serie, marque, famille, lieu, uptime, releve, joignable, raison} | `device` {device_id, name, hostname, model, os, version, serial, brand, family, location, uptime_seconds, last_polled_at, reachable, status_reason} |
| `membres[]` {membre (text), cuivre} | `members[]` {member (integer), copper_ports} |
| `ports[]` id, nom, court, membre, slot, num, genre, mixte | port_id, name, short_name, member, slot, number, medium, mixed_medium |
| `ports[]` etat, admin, vitesse, duplex (text), mtu (text), depuis (seconds ago) | oper_status, admin_status, speed_bps, duplex (`full`/`half`), mtu (integer), status_changed_at |
| `ports[]` vlan (ifVlan), vlans (["10", "30 (tag)"]), trunk | vlans [{vlan, tagged}], trunk |
| `ports[]` entree, sortie, util, err_in, err_out, erreurs, taux_err, erreurs_avant, broadcast | traffic_in_bps, traffic_out_bps, utilisation_percent, errors_in_per_second, errors_out_per_second, (sum), error_ratio_percent, stale_errors_per_second, (dropped) |
| `ports[]` coupures, derniere_coupure, inactif, jamais, poe (`alimente`, `pret`, `desactive`, `defaut`, `test`) | outages_24h, last_outage_at, idle_seconds, never_up, poe (`delivering`, `searching`, `disabled`, `fault`, `test`) |
| `ports[]` appareils, liste_appareils, voisins, stp, dbm, module, mac, switch_bureau, critique, lent | mac_count, devices, neighbours, stp_state, optical_dbm, transceiver, mac_address, desk_switch, watch, slow_speed_mbps |
| `liste_appareils[]` mac, ip, nom, dns, constructeur, type, niveau, preuve, wifi, vu (`dd/mm HH:MM`) | mac, ip, name, dns_name, vendor, type, proof_level, proof {source, detail}, wifi_client, last_seen |
| `voisins[]` nom, port, protocole, id, plateforme | name, port, protocol, device_id, platform, network |
| `sante` {cpu, mem, temp, temp_limite, composants [{cat, nom, etat, valeur, critique}]} | `health` {cpu_percent, memory_percent, temperature_c, temperature_limit_c, components [{category, name, state, value, unit, text, critical}]} |
| `liaisons.json` noeuds {f, n, s, m, j, k, w, vp, x}, liens {a, pa, b, pb, v, e, u, r, c} | `links.json` nodes {id, name, entity, model, reachable, health_critical, access_points, lost_neighbours, external}, links {a {node, port}, b {node, port}, speed_bps, oper_status, utilisation_percent, has_errors, outages_24h} |
| `bornes.json` {id, n, i, m, j, e, r, d, c, f, sn, p, pid, l, vu, x, poe} | `access-points.json` {device_id, name, ip, mac, reachable, (e), status_reason, down_since, outages_24h, location {switch, port, port_id, source, last_seen, other_lldp_devices}, poe} |
| `appareils.json` {n, i, m, t, v, r, w, c, s, sn, p, pid, d}, `ports` [[f, sn, port, id, description, state]] | `endpoints.json` items {name, ip, mac, type, proof_level, proof, wifi_client, vendor, switch, port, port_id, port_description}, port_descriptions[] |
| `vlans.json` vlans {"10": {nom, noms, m: [[i, access, links]]}}, switchs [{f, n, s, p: {id: [port, state, description, neighbour, devices]}}] | `vlans.json` vlans [{vlan, name, other_names, switches [{device_id, access_ports, voice_ports, trunk_ports}]}], switches [{device_id, name, entity, ports [...]}] |
| `reseaux.json` reseaux {reseau, source (`configuré`/`vu`/`attribué`), appareils, noms, exemple, dns, herite}, serveurs | `networks.json` networks {network, source (`librenms`/`seen`/`configured`), devices, named, example_name, dns_server, inherited_dns_server}, dns_servers |
| `trafic.json` pas, points [[t, all in, all out, access in, access out, {entity: [access in, access out, all in, all out]}]] | `traffic.json` step_seconds, points [{t, all_in_bps, all_out_bps, access_in_bps, access_out_bps, by_entity}] |
| `appareils_manuels.json` {appareils: {mac: {n, t}}, motifs: {pattern: type}} | `corrections.json` {devices: {mac: {name, type}}, naming_patterns: {pattern: type}} |
| `parametres.json` {titre, sousTitre, logo, logoBlanc, logoTaille, fond, fondOu, fondSombre, fondFlou, actuPage, actuTv, facades, icones, libresJours, coupuresSeuil, ignores, alimUnique, alimModeles, lents, cartePos…} | `settings.json` values {title, subtitle, logo, logo_white, logo_size, background, background_where (`all`/`page`/`tv`), background_dark, background_blur, refresh_seconds, tv_refresh_seconds, faceplate_styles, entity_icons, free_days, outage_threshold, ignored_switches, single_power_switches, single_power_models, slow_verdicts, map_places…} |

Device types: `poste` workstation, `ordinateur portable` laptop, `téléphone` phone, `imprimante` printer, `caméra`
camera, `borne Wi-Fi` access_point, `serveur` server, `stockage` storage, `machine virtuelle` virtual_machine,
`automate / GTB` building_automation, `terminal de paiement` payment_terminal, `contrôle d'accès` access_control,
`audiovisuel` audio_video, `pare-feu` firewall, `box / routeur opérateur` isp_router, `switch` switch, `onduleur` ups,
`mobile` mobile, `objet connecté` iot, `équipement de bureau` office_equipment, `mini-PC / industriel` mini_pc,
`carte de gestion` management_card, `contrôleur Wi-Fi` wifi_controller, `équipement` network_device,
`client Wi-Fi` wifi_client, `appareil` unknown; new: `virtual_host`.
Proof levels: `manuel` manual, `certain` certain, `sûr` high, `probable` probable, `à vérifier` to_check,
`inconnu` unknown.

## Access to LibreNMS

The engine reads LibreNMS through one layer, `librepulse/librenms/`:
- one real connection (PyMySQL), read-only session, settings from the `.env` of LibreNMS, optionally a read-only
  account of its own;
- every query is a named method of `queries.py`; values are always parameters, table and column names come only
  from the declaration of `schema.py`;
- `schema.py` declares every table and column read, required or optional, and the feature each serves; the check
  runs at the start of every run and gives the `schema` document;
- errors are `DatabaseUnavailable`, `QueryError`, `SchemaError` (`errors.py`), recorded as anomalies by the caller;
  the code catches only the exceptions it expects (no `except Exception`, checked by the tests).

`python3 -m librepulse check-schema` shows the report on the command line (`--json` for the document).
