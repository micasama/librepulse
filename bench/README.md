# Regression bench

A fake LibreNMS database, rich enough to exercise the whole collector, and the outputs of version 2.10.1 on it,
kept as the non-regression reference for the rewrite.

| File | Role |
|---|---|
| `schema/librenms-schema.sql` | official LibreNMS schema, only the tables the collector uses (source commit in the header) |
| `schema/librenms-patch.sql` | later LibreNMS migrations on those tables: column set of LibreNMS 26.12 |
| `scenario.py` | deterministic dataset: devices, ports, links, MAC/ARP tables, events, sensors, SNMP answers, memory files |
| `SCENARIO.md` | every case of the dataset, and the 2.10.1 behaviours it brought out |
| `fake_lnms.py` | stands in for `lnms snmp:walk` / `lnms config:get` |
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

## Regenerating the reference

Only when a change of behaviour is intended and understood:

```sh
python3 bench/run_legacy.py --software <2.10.1 folder> --out bench/reference-2.10.1
```

## Tests of the new engine on the bench database

The LibreNMS access layer of the rewrite (`supervision/librenms/`) is checked query by query against the queries of
2.10.1 on this dataset, with the same frozen clock. Development only (creates and drops databases):

```sh
BENCH_DB_TESTS=1 python3 -m unittest tests/engine/test_librenms.py
```
