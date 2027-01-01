# Installation

LibrePulse runs beside LibreNMS, on the same server. One command installs it, or installs it again over
itself while keeping its settings and data. The page is served in one of two ways, chosen at installation:
beside LibreNMS by its web server (nginx or Apache, the default), or as a LibreNMS plugin (`--plugin`, below). The 2.x scripts (`installer.sh`, `outils/`, `web/`, `securite/`,
`https/`, `systeme/`) are gone: version 3 is a new installation, not an update of 2.10.

## Minimum versions

The oldest versions tried with success. `install.sh --precheck` refuses anything older.

| Software | Beside LibreNMS | Plugin |
|---|---|---|
| LibreNMS | 24.2.0 | 24.10.1 |
| PHP | 8.1 | 8.2 |
| Python | 3.9 (installed on 3.10 and later; 3.9 is the version the code is checked against) | same |
| PyMySQL | 1.0.2 | 1.0.2 |
| MariaDB | 10.6 | 10.6 |
| or MySQL | 8.0 | 8.0 |

Tried with 3.1.0 from the installation to a signed-in page (administrator, global read, refused account), on real copies of
LibreNMS with the anonymised database of a real network:

| LibreNMS | PHP | System | Page served by |
|---|---|---|---|
| 24.3.0 | 8.1 | Ubuntu 22.04, MariaDB 10.6 | nginx, over a LibrePulse 3.0.4 |
| 24.10.1 | 8.2 | Debian 12, MariaDB 10.11 | Apache, plugin, over a 3.0.4 |
| 24.10.1 | 8.3 | Ubuntu 24.04, MySQL 8.0 | Apache, plugin |
| 25.12.0 | 8.3 | Ubuntu 24.04, MariaDB 10.11 | Apache |
| 26.1.1 | 8.3 | Ubuntu 24.04, MariaDB 10.11 | nginx, plugin, over a 3.0.4 |
| 26.12.2 | 8.4 | Ubuntu 25.10, MySQL 8.4 | nginx |
| 26.12.2 | 8.4 | Debian 13, MariaDB 11.8 | nginx, plugin, over a 3.0.4; Apache |
| 26.12.2 | 8.5 | Ubuntu 26.04, MariaDB 11.8 | Apache, plugin |

Tried again with 3.2.0 on Debian 12 and 13 and Ubuntu 22.04, 24.04, 25.10 (MySQL) and 26.04, LibreNMS 24.3 to 26.12, both web servers,
both ways: new installations, updates from 3.0.4 and 3.1.1, and the way back to 3.1.1.

Tried again with 3.3.0: LibreNMS 24.10.1 on Debian 12 (Apache, plugin, new installation) and Ubuntu 24.04 (Apache, update from 3.2.1),
LibreNMS 26.12.2 on Debian 13 (nginx, plugin, update from 3.2.1), and the way back to 3.2.1 on the last two.

Tried again with 3.3.1: LibreNMS 24.10.1 on Debian 12 (Apache, plugin, new installation) and Ubuntu 24.04 (Apache, update from 3.3.0),
LibreNMS 26.12.2 on Debian 13 (nginx, plugin, update from 3.3.0), and the way back to 3.3.0 on the last two.

Tried again with 3.3.2: LibreNMS 24.10.1 on Ubuntu 24.04 (nginx, new installation) and Debian 12 (Apache, update from 3.3.1),
LibreNMS 26.12.2 on Debian 13 (nginx, plugin, update from 3.3.1); both updates and the way back to 3.3.1 with the button of the page.

Tried with 3.0.4 only: LibreNMS 24.2.0 (Ubuntu 22.04, PHP 8.1, nginx 1.18) and 25.6.0 (Ubuntu 24.04, PHP 8.3, nginx).

LibreNMS asks for PHP 8.4 since 26.11. Two features depend on its version: optical levels need the `transceivers` table
and the members of the aggregated links need the newer `ports_stack` columns. On 24.2.0 the first are off and the second
are deduced from the ports; the page « État de LibrePulse » says so.

## Install

As root, from the folder of the software (extracted archive or cloned repository):

```sh
sudo ./install.sh --precheck          # is this server ready? changes nothing
sudo ./install.sh                     # detects LibreNMS in /opt/librenms and its web server
sudo ./install.sh --check             # checks an installation, changes nothing
```

Options: `--librenms DIR`, `--web nginx|apache`, `--plugin` (same as `--web plugin`, below), `--desk-map` / `--no-desk-map` (the
"desk switches" map drawn in LibreNMS, off by default, see below), `--lang en|fr` (language of that map),
`--no-db-account` (use the LibreNMS account of `.env` instead of an account of its own), `--yes` (no question),
`--import FILE` (see below). Only Debian packages are used (`python3`, `python3-pymysql`), never pip.

Before the first change, the installer checks everything it can: versions, web server configuration, rights, disk space,
and the LibreNMS database (`check-schema`). `--precheck` stops there. It then installs, runs a first `collect` (its
progress is shown; PoE and most DNS names are left to the next runs) and only after that puts the page and the tasks in
place, then prints the address of the page: `https://<LibreNMS>/librepulse/`.

If a step fails, or if the installation is interrupted, everything it changed is put back as it was: software, settings,
database account, web server or plugin, tasks. An earlier installation keeps working. The log of the attempt stays in
`/var/log/librepulse-install-failed.log`.

## Update

From the folder of the new version (check the archive first: `sha256sum -c librepulse-X.Y.Z.tar.gz.sha256`):

```sh
sudo ./install.sh --precheck
sudo ./install.sh                     # keeps settings, data, dashboards, database account and the way the page is served
sudo ./install.sh --check             # also: do the data of the page come from the installed version?
```

It waits for a running collection, five minutes at most. A failure leaves the earlier version in place. Nothing is to be cleared
in the browsers: the page has new file addresses at each installation, and an open tab reloads by itself (since 3.1.1). To go
back, run `install.sh` from the folder of the earlier version (tried from 3.3.2 to 3.3.1).

## As a LibreNMS plugin

```sh
sudo ./install.sh --plugin            # once; afterwards a plain "sudo ./install.sh" keeps the plugin
```

The page is then served by LibreNMS itself, at the same address `https://<LibreNMS>/librepulse/`, with an entry
**Plugins > LibrePulse** in the LibreNMS menu. No web server setting is written: it works the same under nginx and
Apache. Everything else (engine, settings, tasks, database account) is identical to the other way.

How it is put in place, the LibreNMS way:

- the plugin is the Composer package `micasama/librepulse-plugin` (`librenms-plugin/`), added with
  `lnms plugin:add`: LibreNMS records it in `composer.plugins.json` and adds it again at each of its updates
  (`daily.sh`). Composer finds it through one setting of the LibreNMS user
  (`composer config --global repositories.librepulse`), pointing at `/opt/librepulse/librenms-plugin`;
- Composer copies it into `<LibreNMS>/vendor/micasama/librepulse-plugin` (with `server/core.php`, the PHP shared
  with `api.php`): LibreNMS never runs code from `/opt/librepulse`, and keeps working if it is removed;
- the interface files are served as they are from `<LibreNMS>/html/plugins/librepulse`, a link to
  `/opt/librepulse/ui` (the `html/plugins/` folder of LibreNMS is left out of its git). Their address holds
  `v-<version>-<time>/`, a copy new at each installation, so that no browser mixes the scripts of two versions;
- `Plugin Admin` of LibreNMS can turn it off: the page then answers 404;
- the page asks for its data documents as `/librepulse/data?document=<name>.json`: under Apache, the `.htaccess`
  of LibreNMS never hands an address containing `.js` (so `.json`) to LibreNMS.

The session, the rights and the answers are those of `api.php` (`server/core.php` is shared): global read
accounts read, LibreNMS administrators change. Limits of the LibreNMS web server apply: with nginx, a logo and a background
picture over 1 MiB together, or a faceplate catalogue over 700 KB imported by hand (the one shipped is 106 KB), need `client_max_body_size` raised in the LibreNMS server block.

Going from one way to the other: `sudo ./install.sh --plugin` takes away the nginx or Apache setting of LibrePulse;
`sudo ./install.sh --web nginx` (or `apache`) removes the plugin (`lnms plugin:remove`).

## Where things go

| What | Where | Owner |
|---|---|---|
| software | `/opt/librepulse` | root, read-only |
| settings | `/etc/librepulse/librepulse.conf` (example: `config/librepulse.conf.example`) | root:librenms 640 |
| database account | `/etc/librepulse/db-account.env`, password generated by the installer, never shown | root:librenms 640 |
| data, state, requests, backups | `/var/lib/librepulse/{data,users,state,requests,backups}` | librenms 750 |
| results of root tasks | `/var/lib/librepulse/root` | root 755 |
| logs | `/var/log/librepulse/` (logrotate) | librenms |
| command | `/usr/local/bin/librepulse` (`librepulse --help`) | root |
| scheduled tasks | `/etc/cron.d/librepulse` | root |
| web | nginx: `/etc/librepulse/nginx*.conf`; Apache: `conf-available/librepulse.conf`; plugin: see above | root |

Scheduled tasks: `collect` every 5 minutes, `tasks` every minute (requests of the page, daily backup, hourly
certificate check, state of the services), `news` every minute (reads the Internet once an hour at most, never with `NEWS = no`),
`watch-loops` every minute (stops at once when there is no loop),
`restarts` every minute as root (service restarts, system logs and updates of LibrePulse asked from the page), and with `--desk-map` only, `desk-map` every
Monday at 7:40.

## What changes in LibreNMS

- nginx: one `include` line in the LibreNMS server block, after `root .../html;`. The file is saved before the
  change (`/etc/librepulse/nginx-site.before-install`), `nginx -t` is run and the file is put back if it fails.
- Apache: modules `alias`, `headers`, `proxy_fcgi` and the configuration `librepulse` enabled; `configtest`, and
  rollback if it fails. The PHP handler is copied from the LibreNMS virtual host.
- Database: an account `librepulse`@`localhost` with `SELECT` on the LibreNMS database, and nothing else. With
  `--desk-map` (`DESK_MAP = yes` in the settings) it also gets `INSERT, UPDATE, DELETE` on `custom_maps`,
  `custom_map_nodes`, `custom_map_edges`, for the one map it draws; `--no-desk-map` takes these rights back. An upgrade
  from 3.0.3, where the map was always on, keeps it.
  When the database is on another server, create the account there by hand, with the password of
  `/etc/librepulse/db-account.env` typed on that server:

  ```sql
  CREATE USER 'librepulse'@'<address of the LibreNMS server>' IDENTIFIED BY '<password>';
  GRANT SELECT ON librenms.* TO 'librepulse'@'<address of the LibreNMS server>';
  -- the next three only with --desk-map
  GRANT SELECT, INSERT, UPDATE, DELETE ON librenms.custom_maps TO 'librepulse'@'<address of the LibreNMS server>';
  GRANT SELECT, INSERT, UPDATE, DELETE ON librenms.custom_map_nodes TO 'librepulse'@'<address of the LibreNMS server>';
  GRANT SELECT, INSERT, UPDATE, DELETE ON librenms.custom_map_edges TO 'librepulse'@'<address of the LibreNMS server>';
  ```

- Plugin (`--plugin` only): the package added by `lnms plugin:add` (`composer.json`, `composer.lock`,
  `composer.plugins.json`, `vendor/`, as for any LibreNMS plugin), the link `html/plugins/librepulse`, and the
  Composer setting `repositories.librepulse` of the LibreNMS user. `uninstall.sh` removes all three and puts
  `composer.json` and `composer.lock` back as git has them.

Nothing else of LibreNMS is changed. The PHP code is `server/core.php`, used by `server/api.php` (beside LibreNMS:
never under its `html/` folder, cannot be called directly) or by the plugin.

## Access

`api.php` asks LibreNMS itself whether the browser is signed in (it boots LibreNMS with the request cookies), so
the page needs a LibreNMS session (second factor included, when LibreNMS asks for one) and nothing else: no `auth_request`, no password of its own.

- Global read account (LibreNMS ability `global-read`): reads the page, asks a new collection, arranges its own dashboards.
- LibreNMS administrator: also corrections, alerts and ports ignored for everyone, DNS settings and tests, MAC refresh, backups, certificate check,
  service restarts, and the LibreNMS commands of « Paramètres > Maintenance LibreNMS »: a closed list (`device:ping`,
  `device:poll`, `device:discover` or `discovery.php` before 25.12, `maintenance:fetch-ouis`, `validate.php`), run by the
  LibreNMS user, one at a time. None changes the configuration of a device. Also the end of the server logs, a closed list:
  those of the system (web server, PHP, database, cron, journal) are read by the root task when one is asked, and kept an
  hour in `ROOT_DIR/logs/`, readable by the LibreNMS group only. Recognised passwords, tokens and SNMP communities are
  hidden. `SYSTEM_LOGS = no` turns the system logs off. Also the update of LibrePulse (« Paramètres > Mise à jour »): the root
  task installs the last version published on GitHub, from an address written in the software, once its SHA-256 is the
  published one; never a file or an address given by the page. `SELF_UPDATE = no` turns it off.
- Any other signed-in user (limited to some devices): refused, since the page shows the whole network.

## Settings of version 2.10

On the old server, before deleting it:

```sh
sudo python3 tools/export-2.10.py --out /root/librepulse-settings.json
```

It reads the 2.10 settings (entities, naming patterns, vendor types, watch keywords, end-device neighbours,
organisation name), the devices corrected by hand, the type icons and the DNS servers of each network, and writes
one JSON file (mode 600). Copy it to the new server, then:

```sh
sudo ./install.sh --import /root/librepulse-settings.json
```

or, on an installed server, `librepulse import-settings FILE --config /etc/librepulse/librepulse.conf`.

## Uninstall

```sh
sudo ./uninstall.sh            # software, tasks, command, web configuration or plugin; keeps settings, data, logs, account
sudo ./uninstall.sh --purge    # and settings, data, backups, logs and the database account
```

## Lab

The tests of `tests/server/` run without LibreNMS (a stub stands for it), and try the safety functions of `install.sh` in
a temporary folder. The whole chain was tried in containers with the versions above. A failure was provoked at each
step (database rights, schema, first collection, nginx, Apache, Composer, tasks, interruption), on new installations and
over a 3.0.3: each time, files, web server settings and database rights were those of before.
