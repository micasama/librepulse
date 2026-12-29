# Regression bench

A fake LibreNMS database, rich enough to exercise the whole collector, and the outputs of version 2.10.1 on it,
kept as the non-regression reference for the rewrite.

| File | Role |
|---|---|
| `schema/librenms-schema.sql` | official LibreNMS schema, only the tables the collector uses (source commit in the header) |
| `schema/librenms-patch.sql` | later LibreNMS migrations on those tables: column set of LibreNMS 26.12 |
| `scenario.py` | deterministic dataset: devices, ports, links, MAC/ARP tables, events, sensors, SNMP answers, memory files |
| `scenario_campus.py` | second network: Extreme, Aruba CX and one switch of each other brand, with the faceplate each must have |
| `scenario_loop.py` | the reference network with a broadcast storm behind an unmanaged switch |
| `SCENARIO.md` | every case of the dataset, and the 2.10.1 behaviours it brought out |
| `fake_lnms.py` | stands in for `lnms snmp:walk` / `lnms config:get` (settings to answer: json in `BENCH_LIBRENMS_CONFIG`, for the health report) |
| `clock/sitecustomize.py` | freezes the wall clock of the program under test |
| `run_legacy.py` | runs the 2.x collector on the bench and writes its normalised outputs |
| `compare.py` | compares two result folders, JSON path by JSON path |
| `reference-2.10.1/` | outputs of 2.10.1 (data files, memory files, LibreNMS custom map, run log) |

## Use

Needs Python 3 and a MariaDB (or MySQL) server reachable with the `mysql` client. The bench creates the database
`bench_librenms` and the account `bench` (local, rights on that database only); `BENCH_DB_ADMIN` gives the admin
options of the `mysql` client (default: local socket, current user).

```sh
python3 bench/run_legacy.py --software . --out /tmp/result      # about 3 seconds
python3 bench/compare.py bench/reference-2.10.1 /tmp/result     # exit 0 = identical
```

Two runs give byte-identical results: clock frozen for Python and for the database session, DNS answered from the
pre-filled cache, SNMP answered by the fake `lnms`, no network access.

Not recorded, because they depend on the machine and not on the data: `services.json`, `ssl.json`, the daily backup.

## LibreNMS commands of the page, at each LibreNMS release

« Paramètres > Maintenance LibreNMS » and « Rafraîchir les MAC » run commands of LibreNMS. Before LibrePulse is said
to work with a new LibreNMS, on the laboratory server and as its LibreNMS user (runs nothing on a switch but reads):

```sh
python3 bench/check_maintenance.py --librenms /opt/librenms --device <id of a switch that answers>
```

A line `FAILED` means that a command disappeared or changed: adapt or remove its button.

## Regenerating the reference

Only when a change of behaviour is intended and understood:

```sh
python3 bench/run_legacy.py --software <2.10.1 folder> --out bench/reference-2.10.1
```

## Tests of the new engine on the bench database

The LibreNMS access layer of the rewrite (`librepulse/librenms/`) is checked query by query against the queries of
2.10.1 on this dataset, with the same frozen clock. Development only (creates and drops databases):

```sh
BENCH_DB_TESTS=1 python3 -m unittest tests/engine/test_librenms.py
```

## The new engine on the bench

The collection engine of the rewrite (`librepulse/`, `python3 -m librepulse collect`) runs on the same dataset, with
the same frozen clock and fake `lnms`; its outputs are compared with the reference of 2.10.1 translated into the data
contract. Every difference must match an entry of `expected-differences.json`, which names the correction of the
contract ("Changes from 2.10.1") that explains it; some entries also verify the reason on the result (a port that left
a VLAN has no VLAN row, a phone port has a phone).

```sh
python3 bench/run_engine.py --out /tmp/engine [--desk-map fr]         # about 1 second; --desk-map: LibreNMS map too
python3 bench/run_engine.py --scenario campus --out /tmp/campus       # the switches of other brands (scenario_campus.py)
python3 bench/run_engine.py --scenario loop --out /tmp/loop           # a loop, for the red band (scenario_loop.py)
python3 bench/translate_legacy.py bench/reference-2.10.1 /tmp/ref1    # 2.10.1 outputs in the contract 1.0
python3 bench/compare_engine.py /tmp/ref1 /tmp/engine/data            # exit 0 = every difference expected
```

| File | Role |
|---|---|
| `run_engine.py` | runs the engine (settings, corrections and memory of the scenario in the engine's formats) |
| `legacy_codes.py` | French codes of 2.10.1 and their codes in the contract |
| `translate_legacy.py` | rewrites the outputs of 2.10.1 in the contract, key by key, values unchanged |
| `compare_engine.py` | canonical comparison (format removed, behaviour kept), each difference explained or reported |
| `expected-differences.json` | the expected differences and the correction behind each |
| `serve_ui.py` | shows the new web interface (`ui/`) on the documents of `run_engine.py`: `python3 bench/serve_ui.py --data /tmp/engine/data` |

Correction 2 (`port_id` always an integer) does not show: the translation already makes every identifier an integer.
With `--desk-map fr`, the map rebuilt in the bench database is dumped to `librenms_custom_map.json`: it equals the
2.10.1 one except the two virtual machine hosts (correction 3) and the short port names.
The same, with JSON Schema validation, determinism, the map and a degraded schema:
`BENCH_DB_TESTS=1 python3 -m unittest tests/engine/test_bench.py`.

## An anonymised copy of a real network

The dataset above is small and tidy: what only a real network brings out (dozens of switches, redundant links,
neighbours LibreNMS could not resolve, ports down for years, restarts) does not show there. A real LibreNMS can be
copied, anonymised on its own server, and replayed here.

On the LibreNMS server, as root (read-only: one consistent read transaction, nothing written in LibreNMS or LibrePulse):

```sh
python3 anonymised-snapshot.py export --out /root/librepulse-snapshot.json.gz
```

`tools/anonymised-snapshot.py` needs only Python 3 and PyMySQL (installed with LibrePulse). It reads the tables and
columns of `schema/` that it knows how to anonymise (any other text column is not read; SNMP secrets never), the
LibrePulse settings, corrections and memory, and replaces names, addresses, MACs (vendor prefix kept), serial numbers
and free texts before anything is written; it checks the result and writes nothing if a real word, a private address
outside 10.98.0.0/15, a mail address or a picture is left. The same real word always gives the same invented word (a
secret key that stays on the server), so naming conventions, entity rules and links keep their shape. See the header
of the tool for the details.

Here, never in the repository:

```sh
python3 tools/anonymised-snapshot.py check <file> --forbidden tests/mots_interdits.local
python3 bench/run_snapshot.py --snapshot <file> --out /tmp/real          # checks again, loads, runs the engine
python3 bench/serve_ui.py --data /tmp/real/data                          # the interface on the copy
python3 bench/run_snapshot.py --snapshot <file> --out /tmp/new --baseline /tmp/real/checks.json   # no line may disappear
```

`run_snapshot.py` writes `checks.json` next to the documents: neighbour switches seen on a faceplate but with no line
on the map, LibreNMS links between two switches not drawn, STP root ports leading to a switch with no line (a link
LLDP/CDP did not report), switches with no line at all, anomalies by code, documents
that break the data contract. Tests: `python3 -m unittest tests/engine/test_snapshot.py` (the anonymiser), with
`BENCH_DB_TESTS=1` also the whole chain on the bench database dressed up as a real site.
