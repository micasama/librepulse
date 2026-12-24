![Logo](docs/captures/social-preview.png)

*[Version française](README.md)*

**Your switches as LibreNMS sees them, laid out like the rack.** The faceplate of every switch, the state of every
port and the device plugged into it, on one page.

LibrePulse reads the LibreNMS database. It never changes the configuration of any device.

![Home: counters and switches grouped by entity](docs/captures/accueil.png)

*The same home page in the light theme:*

![Home in the light theme](docs/captures/accueil-clair.png)

| Switch faceplate | TV mode |
|---|---|
| ![Faceplate](docs/captures/facade.png) | ![TV mode](docs/captures/mode-tv.png) |

| Port sheet | Link map |
|---|---|
| ![Port sheet](docs/captures/fiche-port.png) | ![Map](docs/captures/carte.png) |

| Firewalls | Device search |
|---|---|
| ![Firewalls](docs/captures/pare-feux.png) | ![Search](docs/captures/recherche.png) |

| « Classic » TV mode | LibreNMS maintenance |
|---|---|
| ![Classic TV mode](docs/captures/mode-tv-classique.png) | ![LibreNMS maintenance](docs/captures/maintenance.png) |

*(screenshots taken on fictitious data, French interface)*

## Features

- **Home** in three groups: overview (alerts, outages, errors, free or slow ports…), switches by entity, and a dashboard
  with « To handle now », one problem per line. Click a counter to list the ports behind it. Everything can be moved and
  resized with the mouse.
- **Faceplate** of every switch, stacks included, whatever the brand: built from the model and the port names, as close as
  possible to the real one for HPE, Aruba, Extreme, Cisco, Netgear, Dell, Juniper, Ubiquiti and Allied Telesis. It shows
  the state, speed, PoE and VLAN of each port, and the aggregated ports.
- **Port sheet**: connected devices, their name (reverse DNS, then LLDP) and type with a level of proof, neighbours,
  LibreNMS graphs, commands to copy for the brand of the switch. An intervention sheet can be printed.
- **Link map**: LLDP/CDP, spanning tree, MAC and ARP tables are crossed. A link that nobody announces is drawn only when
  the spanning tree and the MAC tables agree. An aggregate is a single line, with its number of cables.
- **Firewalls** grouped by pair, with their high availability (proven, deduced, off or unknown) and their box, front and
  rear: Stormshield, Fortinet, Palo Alto, Sophos, Netgate, Deciso.
- **Search** for a device by name, IP or MAC address.
- **Views**: Wi-Fi access points, VLANs, IP networks and reverse DNS, traffic.
- **TV mode** for the monitoring screen, five layouts to choose from.
- **Naming patterns**: a name shape once accepted (`pc-####`, `mitel ####`) gives their type to all the devices that
  follow it.
- **LibreNMS maintenance**: test, poll or rediscover a switch, update the vendor list and validate the installation, from
  the page (administrators).
- **Export** to Excel, CSV or PDF.
- **Interface** in French and English.
- **Security**: only LibreNMS administrators and global read accounts can open the page, and only administrators can change things.
  The LibreNMS database is only read.

## Install

### Minimum versions

Oldest versions tried with success (details: [docs/install.md](docs/install.md#minimum-versions)).

| Software | Page beside LibreNMS | LibreNMS plugin |
|---|---|---|
| LibreNMS | 24.2 | 24.10 |
| PHP | 8.1 | 8.2 |
| Python | 3.9 (tried from 3.10) | 3.9 (tried from 3.10) |
| PyMySQL (`python3-pymysql`) | 1.0.2 | 1.0.2 |
| MariaDB | 10.6 | 10.6 |
| or MySQL | 8.0 | 8.0 |
| Web server | nginx 1.18 or Apache 2.4, with PHP-FPM | the one of LibreNMS |
| System | Ubuntu 22.04 | Ubuntu 24.04 |

Debian 12 and 13 ship these versions and were tried. LibreNMS has its own requirements: PHP 8.2 since 25.6 at the latest, PHP 8.4 since 26.11.

### In four steps

1. Get the software on the LibreNMS server: the archive of the [latest release](https://github.com/micasama/librepulse/releases/latest),
   or `git clone https://github.com/micasama/librepulse.git`.
2. Check that the server is ready, without changing anything: `sudo ./install.sh --precheck` (or `--precheck --plugin`).
3. From the same folder, pick **one** of the two ways:

   ```sh
   sudo ./install.sh            # page served beside LibreNMS, by nginx or Apache (detected)
   sudo ./install.sh --plugin   # or: LibreNMS plugin, menu Plugins › LibrePulse
   ```

4. Open `https://<LibreNMS server>/librepulse/` while signed in to LibreNMS.

If a step fails, the installer puts the server back as it was. `sudo ./install.sh --check` checks an installation at any
time. Running `install.sh` again updates the software and keeps settings and data. To remove it: `sudo ./uninstall.sh`.

## Documentation

- Technical documentation: [installation](docs/install.md), [engine](docs/engine.md),
  [data contract](docs/data-contract.md), [web interface](docs/web-interface.md).
- [Short notice](docs/NOTICE.md), in French: the plugin on a LibreNMS already in service.
- [Data sheet](docs/FICHE-TECHNIQUE.md), in French: versions, rights, network flows, devices, files, on one page.
- User guide, in French: [docs/GUIDE.md](docs/GUIDE.md). [Release notes](CHANGELOG.md), in French.

## Contributing

```sh
npm ci                     # once: eslint
bash tests/lint.sh         # ruff, eslint, shellcheck, php -l
bash tests/run_tests.sh    # fast tests
```

The CI runs these checks on every pull request, plus the regression bench and the browser tests. Code and technical
documentation are in English.

## Licence

© 2026 micasama, licence **GPL-3.0-or-later** ([LICENCE](LICENCE)). Provided without warranty, written with the help of
an AI. LibreNMS ([librenms.org](https://www.librenms.org/)) is an independent project.
