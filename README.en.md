![Logo](docs/captures/social-preview.png)

*[Version française](README.md)*

**Your switches as LibreNMS sees them, laid out like the rack.** The faceplate of every switch, the state of every
port and the device plugged into it, on one page.

LibrePulse reads the LibreNMS database. It never changes the configuration of any device.

![Home: counters and switches grouped by entity](docs/captures/accueil.png)

*The same home page in the light theme:*

![Home in the light theme](docs/captures/accueil-clair.png)

| Switch faceplate and port sheet | TV mode |
|---|---|
| ![Faceplate](docs/captures/facade.png) | ![TV mode](docs/captures/mode-tv.png) |

| Device search | Link map |
|---|---|
| ![Search](docs/captures/recherche.png) | ![Map](docs/captures/carte.png) |

*(screenshots taken on fictitious data, French interface)*

## Features

- **Home**: counters (alerts, outages, errors, free or slow ports…) and switches grouped by entity. Click a counter
  to list the ports behind it.
- **Faceplate** of every switch, stacks included, whatever the brand. It shows the state, speed, PoE and VLAN of each
  port.
- **Port sheet**: connected devices, their type with a level of proof, LLDP/CDP neighbours, LibreNMS graphs. An
  intervention sheet can be printed.
- **Search** for a device by name, IP or MAC address.
- **Views**: link map, Wi-Fi access points, VLANs, IP networks and reverse DNS, traffic.
- **TV mode** for the monitoring screen.
- **Export** to Excel, CSV or PDF.
- **Interface** in French and English.
- **Security**: only users signed in to LibreNMS can open the page, and only its administrators can change things.

## Install

Requirements: LibreNMS on Debian or Ubuntu (nginx or Apache, PHP-FPM, MariaDB or MySQL), Python 3.9 or later.
LibreNMS 26.11 and later require PHP 8.4.

1. Get the software on the LibreNMS server: the archive of the [latest release](https://github.com/micasama/librepulse/releases/latest),
   or `git clone https://github.com/micasama/librepulse.git`.
2. From its folder, as root, pick **one** of the two ways:

   ```sh
   sudo ./install.sh            # page served beside LibreNMS, by nginx or Apache (detected)
   sudo ./install.sh --plugin   # or: LibreNMS plugin, menu Plugins › LibrePulse
   ```

3. Check: `sudo ./install.sh --check`.
4. Open `https://<LibreNMS server>/librepulse/` while signed in to LibreNMS.

Running `install.sh` again updates the software and keeps settings and data. To remove it: `sudo ./uninstall.sh`.

## Documentation

- Technical documentation: [installation](docs/install.md), [engine](docs/engine.md),
  [data contract](docs/data-contract.md), [web interface](docs/web-interface.md).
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
