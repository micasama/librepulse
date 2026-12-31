# Collection engine

micasama — GPL-3.0-or-later

The engine reads LibreNMS (read-only), works out what the data means, and writes the documents of the
[data contract](data-contract.md). It never builds HTML and never writes into LibreNMS. Package name
`librepulse`, the name of the software.

## Layout

```
librepulse/
  librenms/      the only access to the LibreNMS database: one read-only connection, named parameterised queries,
                 schema check
  sources/       everything else read from outside: SNMP through `lnms` (PoE, combo ports, programs of the servers, page counters and parts of the printers, ports of a loop), reverse DNS, public lists
                 of security alerts and news (feeds), ports of the models without drawing (catalogue), the engine's memory between runs, the inputs written by the interface
  analysis/      pure functions only: data in, data out, no file, no connection, no clock (`now` is an argument)
    recognition    type of a connected device, proof level and proof
    ports          faceplate ports, names of every brand, speed, errors, idle time, watch reason, slow ports
    chassis        sockets of a switch (copper, SFP, QSFP cages) from its model and port names, any brand
    health         components of a switch (processor, memory, sensors)
    endpoints      devices of a port, the one place where each device is counted, search index
    desk_switches  unmanaged switches suspected behind an access port
    vlans          VLANs of the ports, network-wide view per VLAN
    networks       IP networks seen, reverse DNS coverage, DNS server per network
    aggregates     aggregated links and their ports (ports_stack, else deduced and marked as such)
    cabling        links between switches: LLDP/CDP, spanning tree, MAC and ARP tables crossed
    firewalls      firewalls: every box once, pairs, high availability
    loops          loops and broadcast storms: the port to unplug, usual broadcast of each port
    loop_path      way of a loop from switch to switch up to its port, or ring of switches and cable to unplug; its story
    thresholds     alert thresholds that can be moved, and what they would have reported over 7 days
    network_health report on the whole network: what to fix, to improve, and what LibreNMS does not read
    spanning_tree  a tree that keeps changing day and night, and its root
    relays         ports that lead to a switch or a device LibreNMS does not follow
    printers       toners, drums and paper trays of a printer
    printer_parts  wear parts of a printer: levels and alerts compared
    equipment      servers, storage, printers, Wi-Fi controllers, other devices: parts read from the sensors, a server joined to its card by serial number
    systems        what a server says of itself: operating system, hypervisor, network cards, memory, DHCP scopes, virtual machines
    programs       services, processes and software watched on the servers: names made readable, stopped since when
    ups            UPSs: battery, phases, alarms, whatever the brand (UPS-MIB and APC by index, the others by their words)
    brands         brands seen on the network, and whether a security notice is about one of them
    topology       map of the links, traffic history, access points and where they hang from
    faceplate      one switch: from the LibreNMS rows to its faceplate document and home page summary
  outputs/       the documents, written atomically; meta.json last
    librenms_map   the "desk switches" custom map in LibreNMS (separate command `desk-map`)
  server/        what cron runs besides the engine: requests of the page, state of the server, backups, certificate, LibreNMS commands,
                 security alerts and news, service restarts and system logs (root)
  config.py      settings of one organisation (the only place for them)
  collector.py   one run: sources -> analysis -> outputs
  anomalies.py   every problem met, with a stable code, written to anomalies.json
```

## Command

```sh
python3 -m librepulse collect --data <folder> --state <folder> [--config FILE] [--librenms-dir DIR] \
    [--account-file FILE] [--dns-settings FILE] [--quick] [--progress] [--verbose]
python3 -m librepulse check-schema [--json]
python3 -m librepulse news [--config FILE]
python3 -m librepulse desk-map --data <folder> [--lang en|fr] [--dry-run] [--librenms-dir DIR] [--account-file FILE]
python3 -m librepulse tasks --config FILE               # LibreNMS user, every minute: requests of the page, backup, state
python3 -m librepulse watch-loops --config FILE         # LibreNMS user, every minute: ports of a loop, every 15 s while it lasts
python3 -m librepulse restarts --config FILE            # root, every minute: service restarts, system logs
python3 -m librepulse import-settings FILE --config FILE  # settings exported from 2.10
```

`news` (every minute from cron, reads each source at most once an hour, the NVD every two hours, the last version of LibrePulse every six hours, 15 minutes after a failure)
writes `news.json`. **Nothing about the network leaves the server**: the addresses asked are the same whatever the network and
the products followed (whole lists of CERT-FR and CISA, critical CVE between two dates), the sorting by brand is done here.
`tests/server/test_news.py` checks it. A feed added by hand must be public and in `https`; the answers are limited in size and
kept as plain text.

`--data` receives the documents the interface reads (and holds `corrections.json`, written by the interface);
`--state` is private (memory, lock). `--quick` (first run of an installation) leaves PoE and most reverse DNS questions
to the next run; `--progress` prints the steps. Exit status of `collect`: 0 done (anomalies, if any, in `anomalies.json`),
2 blocking schema, 3 database unreachable or settings unreadable, 4 another run holds the lock.

## Desk switches map in LibreNMS

Off unless `DESK_MAP = yes` (`install.sh --desk-map`): the engine otherwise has read-only rights. `desk-map` rebuilds the custom map "Desk switches - by site" (French: "Switchs de bureau - par site"), in its own
section of the LibreNMS Maps menu, from the `desk_switch` findings of `switches.json`: one column per entity, each
suspected port linked to its switch (LibreNMS colours the link with the port's traffic). Run it after `collect`
(weekly is enough). It is the only command that writes into LibreNMS, and only into its own map, in one transaction:
the map keeps its number, whatever its language. The account needs SELECT, INSERT, UPDATE, DELETE on `custom_maps`,
`custom_map_nodes` and `custom_map_edges` (the engine's account stays read-only). Exit status: 0 done, 1
`switches.json` missing or unreadable, 3 database unreachable, change refused or settings unreadable.

## Settings

One `KEY = VALUE` per line, every key optional (details in `librepulse/config.py`):

| Key | Meaning | Default |
|---|---|---|
| `ORGANISATION` | name shown by the interface | LibrePulse |
| `ENTITY` (repeated) | `id ; regex on the switch name ; full name ; icon`, in display order | one group |
| `NAMING_PATTERN` (repeated) | `shape : device type`, digits as `#` (`pc-#### : workstation`); 2 to 40 characters, spaces and accents included (`mitel #### : phone`) | none |
| `VENDOR_TYPE` (repeated) | `vendor : device type`, added to the vendors that make one kind of device | none |
| `WATCH_KEYWORDS` | regex on port descriptions: an outage there deserves an alert | uplink, core, server... |
| `END_DEVICE_NEIGHBOURS` | regex on LLDP/CDP names of end devices | `mitel\|axis\|snc-\|sep\|linux` |
| `POE`, `POE_MINUTES` | read PoE and combo media by SNMP, at most every N minutes | yes, 15 |
| `PROGRAMS` | read the services, processes and software of the servers by SNMP: the list once a day (6 servers per run), what is watched at each run | yes |
| `DESK_MAP` | draws the "desk switches" map in LibreNMS every Monday | no |
| `LOOP_WATCH` | while a probable loop lasts, read the broadcast of the ports it goes through every 15 seconds (`server/loop_watch.py`) | yes |
| `BROADCAST_STORM` | broadcast packets per second received by a port from which a storm is suspected (100 at least); 30 % of it is enough for a quiet port, at 20 times its usual rate | 1000 |
| `NEWS`, `NEWS_PROXY` | security alerts and news read from the Internet (`no`: never); proxy of these readings | yes, none |
| `UNUSED_DAYS` | a port down this long is listed as unused | 30 |

A bad line is skipped and recorded (`config.invalid`). Device types are the codes of the contract (`workstation`,
`printer`...).

DNS server per network (optional JSON file `dns-settings.json`, written by the interface):
`{"servers": [{"ip": "...", "name": "...", "replicas": ["..."]}], "networks": {"10.98.20.0/24": "<server ip>"}}`.

## Memory

Private to the engine, in `--state`, may change at any version: ARP history (30 days), last time each port was up
(60 days after the port disappears), where each access point hangs from (90 days), reverse DNS cache, number of
LLDP/CDP neighbours per switch, last SNMP readings, traffic history (7 days), usual broadcast of
each port, topology changes and loops of the last day, since when each watched program runs or is stopped, since when each port has errors, a few settings of LibreNMS (read once a day). A damaged file is recorded
(`memory.unreadable`) and the engine starts again from an empty memory.

## Proof of a device type

`proof.source` says which rule decided, `proof.detail` the value that matched:

| source | rule | detail |
|---|---|---|
| `manual` | corrected in the interface | |
| `librenms` | the device is followed by LibreNMS | vendor when it refines a vague LibreNMS type |
| `lldp` | the device announces itself in LLDP | announced text |
| `default_hostname` | maker's default host name (`mfp…`, `SEP…`, `DESKTOP-…`) | host name |
| `naming_pattern` | naming pattern of the settings or of the interface | pattern |
| `vendor_main_product` | vendor that makes one kind of device, virtualisation MAC prefix, or a vendor contradicting the name (`to_check`) | vendor and reason |
| `wifi_client` | seen on the port of an access point (`certain` when proven by LLDP, `high` when located by ARP + MAC table) | |
| `vendor` | vendor making several kinds: most common one; `virtual_host` for the server carrying virtual machines | vendor |
| `random_mac` | locally administered MAC address | |
| `none` | nothing allows a conclusion | |

## Not in the engine

- State of the services, HTTPS check, daily backup, requests from the page (MAC table refresh, DNS tests): the
  `tasks` command (`librepulse/server/`).
- The "desk switches" map in LibreNMS: separate command `desk-map` (above); the engine itself never writes into
  LibreNMS.
- Partial runs (a few switches): every run is complete; a run of the bench takes about a second.

## Validation

`bench/` runs the engine on the fake LibreNMS and compares it with the reference outputs of 2.10.1 translated into
the contract; every difference must be explained by a correction listed in the contract (see `bench/README.md`).
