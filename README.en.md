![Logo](docs/captures/social-preview.webp)

*[Version française](README.md)*

**Your switches as LibreNMS sees them, laid out like the rack.** The faceplate of every switch, the state of every
port and the device plugged into it, on one page.

LibrePulse reads the LibreNMS database. It never changes the configuration of any device.

![Home: counters and switches grouped by entity](docs/captures/accueil.webp)

*The same home page in the light theme:*

![Home in the light theme](docs/captures/accueil-clair.webp)

| Network health: the report and the method, point by point | Following a loop live, down to the port |
|---|---|
| ![Network health](docs/captures/sante.webp) | ![Following a loop](docs/captures/suivi-boucle.webp) |

| Switch faceplate | TV mode |
|---|---|
| ![Faceplate](docs/captures/facade.webp) | ![TV mode](docs/captures/mode-tv.webp) |

| Port sheet | Link map |
|---|---|
| ![Port sheet](docs/captures/fiche-port.webp) | ![Map](docs/captures/carte.webp) |

| Firewalls | Device search |
|---|---|
| ![Firewalls](docs/captures/pare-feux.webp) | ![Search](docs/captures/recherche.webp) |

| Loop alert: the port to unplug | Security alerts |
|---|---|
| ![Loop alert](docs/captures/boucle.webp) | ![Security alerts](docs/captures/alertes.webp) |

| TV mode: an entity opened | Winter décor and Settings menu |
|---|---|
| ![TV mode, entity opened](docs/captures/mode-tv-ouverture.webp) | ![Winter décor](docs/captures/decor.webp) |

| « Classic » TV mode | Server logs |
|---|---|
| ![Classic TV mode](docs/captures/mode-tv-classique.webp) | ![Server logs](docs/captures/logs.webp) |

| UPSs: one line each, a click opens the drawing | Wi-Fi access points |
|---|---|
| ![UPSs](docs/captures/onduleurs.webp) | ![Wi-Fi access points](docs/captures/bornes-wifi.webp) |

| Equipment: find anything at once | Physical servers: one line each, a click opens the drawing |
|---|---|
| ![Equipment](docs/captures/equipements.webp) | ![Physical servers](docs/captures/serveurs.webp) |

| Printers: toner, paper, wear parts | Report of the copies, with their price |
|---|---|
| ![Printers](docs/captures/imprimantes.webp) | ![Report of the copies](docs/captures/copies.webp) |

| Sheet of an equipment | Name, location, brand and model by hand |
|---|---|
| ![Sheet of an equipment](docs/captures/fiche-equipement.webp) | ![Edit an equipment](docs/captures/modifier.webp) |

| A home page per account | Ignored alert, with its comment |
|---|---|
| ![Dashboards of each account](docs/captures/tableaux.webp) | ![Ignored alert](docs/captures/alerte-ignoree.webp) |

| Programs watched on a server | Choosing what to watch |
|---|---|
| ![Watched programs](docs/captures/programmes.webp) | ![Choosing what to watch](docs/captures/programmes-choix.webp) |

| Alert thresholds: one slider each | One-click update |
|---|---|
| ![Alert thresholds](docs/captures/seuils.webp) | ![One-click update](docs/captures/mise-a-jour.webp) |

*(screenshots taken on fictitious data, French interface)*

## Features

- **Home** in three groups: overview (alerts, outages, errors, free or slow ports…), switches by entity, and a dashboard
  with « To handle now », one problem per line. Click a counter to list the ports behind it. Everything can be moved and
  resized with the mouse.
- **A home page per LibreNMS account**: everyone arranges their own, with several dashboards, private or shared, and finds it on
  every computer.
- **Network health**: a report made again by itself at each collection, written for any IT person. The weather of the network, then for
  each point: what is seen, why it matters and the method step by step. LibrePulse advises, it changes nothing on the switches.
- **Faceplate** of every switch, stacks included, whatever the brand: built from the model and the port names, as close as
  possible to the real one for HPE, Aruba, Extreme, Cisco, Netgear, Dell, Juniper, Ubiquiti and Allied Telesis. It shows
  the state, speed, PoE and VLAN of each port, and the aggregated ports.
- **Port sheet**: connected devices, their name (reverse DNS, then LLDP) and type with a level of proof, neighbours,
  LibreNMS graphs, commands to copy for the brand of the switch. An intervention sheet can be printed.
- **Link map**: LLDP/CDP, spanning tree, MAC and ARP tables are crossed. A link that nobody announces is drawn only when
  the spanning tree and the MAC tables agree. An aggregate is a single line, with its number of cables. Under each
  switch, how many access points and cameras it carries.
- **Firewalls** grouped by pair, with their high availability (proven, deduced, off or unknown) and their box, front and
  rear: Stormshield, Fortinet, Palo Alto, Sophos, Netgate, Deciso; the other models from the NetBox catalogue, shipped with LibrePulse.
- **UPSs** followed by LibreNMS, whatever the brand: one line each, unfolded by a click into a drawing, with the mains, the bypass, the load of each phase, the
  battery and its runtime. A value LibreNMS does not read is a dash.
- **Equipment**: all that LibreNMS follows and all that the switches see, on one page, what is faulty first, with the reason.
  Four tiles and a menu of the types narrow the list on the spot, with a search and filters (state, brand, entity).
  One line per equipment, its buttons at the end (ignore, counters, switch port, web page), unfolded by a click.
  Physical servers and storage drawn front and rear for many brands, virtual machines and systems with the icon of their system, UPSs, access points, printers with their toners and paper when LibreNMS follows them. Disks, power supplies, fans,
  processors, memory and volumes of each machine. Each port leads to the one of the switch: cables drawn, sheet on click. Name,
  location, brand and model can be written by hand when SNMP does not give them. A server and its management card (iDRAC, iLO…)
  become one when their serial number is the same.
- **Printers**: what is left of the toner, the paper and the room in the waste toner box, and the wear parts to replace. Report of the copies
  made between two dates, by site, with the price of a page, to print or export in order to charge them.
- **Programs of the servers**: Windows services, processes and software to watch, chosen in the list read by SNMP, without any agent.
  A stopped program is reported on the sheet of the server and on the home page.
- **Alert thresholds you can move**: one slider per threshold, three ready-made settings (Calm, Normal, Vigilant) and the number of
  alerts each setting would have given over 7 days.
- **« How is it detected? »**: for each alert, what is read, the threshold, the delay and the limits, in plain words (page in French).
- **Alerts and ports to ignore**: a known fault is ignored with a compulsory comment, kept with its author and date; it comes back
  if it gets worse. A port that goes down normally can be ignored too: its errors and a loop are still reported.
- **Switches not followed**: a port that leads to a switch missing from LibreNMS is reported, with how to add it.
- **Loops and broadcast storms**: a red band names the port to unplug, from the counters LibreNMS already reads. One click
  follows it live: where to go, what to do, the path from switch to switch, and the page tells whether the right cable was unplugged.
- **Security alerts**: CERT-FR (ANSSI), the known exploited vulnerabilities of CISA and critical CVEs, the brands found on the
  network first; search, sort and filters. Nothing about the network is sent out.
- **Search** for a device by name, IP or MAC address.
- **Views**: Wi-Fi access points, VLANs, IP networks and reverse DNS, traffic.
- **TV mode** for the monitoring screen, five layouts to choose from, among them the live map in hexagons; news band and
  radio as options.
- **Naming patterns**: a name shape once accepted (`pc-####`, `mitel ####`) gives their type to all the devices that
  follow it.
- **One-click update**: a new version installs from the page, with a way back to the former one (administrators).
- **LibreNMS maintenance**: test, poll or rediscover a switch, update the vendor list, validate the installation and read the
  server logs, from the page (administrators).
- **Export** to Excel, CSV or PDF.
- **Interface** in French and English, light or dark theme, seasonal décors as an option.
- **Security**: only LibreNMS administrators and global read accounts can open the page, and only administrators can change things.
  The LibreNMS database is only read.

## Compatibility

Every line was tried with success, from the installation to the open page. `sudo ./install.sh --precheck` tells whether
your server fits, without changing anything.

| | Minimum, page beside LibreNMS | Minimum, LibreNMS plugin | Tried up to |
|---|---|---|---|
| **LibreNMS** | 24.2 | 24.10 | 26.12.2 |
| **Ubuntu** | 22.04 | 24.04 | 26.04 |
| **Debian** | 12 | 12 | 13 |
| **PHP** | 8.1 | 8.2 | 8.5 |
| **Python** | 3.9 (tried from 3.10) | 3.9 (tried from 3.10) | 3.14 |
| **PyMySQL** (`python3-pymysql`) | 1.0.2 | 1.0.2 | the one of Ubuntu 26.04 |
| **MariaDB** | 10.6 | 10.6 | 11.8 |
| **or MySQL** | 8.0 | 8.0 | 8.4 |
| **Web server** | nginx 1.18 or Apache 2.4, with PHP-FPM | the one of LibreNMS | nginx and Apache |

LibreNMS has its own requirements: PHP 8.2 since 25.6 at the latest, PHP 8.4 since 26.11. The servers tried are listed in
[docs/install.md](docs/install.md#minimum-versions).

**Browsers**: Chrome, Edge and the other Chromium browsers (automatic tests), Firefox (tried with ESR 153). Safari was not
tried. The TV mode is made for a large screen, not for a phone.

**Devices**: LibrePulse does not talk to the devices, it reads LibreNMS. Every switch monitored by LibreNMS is shown.

| Device | What is recognised | How it is checked |
|---|---|---|
| HPE switches (Comware, ProCurve) | faceplate close to the real switch, commands to copy | on a real network in service |
| Aruba (CX included), Extreme, Cisco (Catalyst, Nexus, Business), Juniper, Dell, Netgear, Ubiquiti, Allied Telesis switches | faceplate close to the real switch, commands to copy | test data and vendor documentation, without a real switch at hand |
| Another brand or an unknown model | faceplate built from the port names | test data |
| Stormshield, Fortinet, Palo Alto, Sophos, Netgate (pfSense), Deciso (OPNsense) firewalls | front and rear of the box, pairs, high availability | test data and vendor documentation; the model is confirmed on the page |
| Servers, storage, UPSs, access points, printers and other devices followed by LibreNMS | state, parts, alerts, switch port; drawing of the model, or a box made from what LibreNMS reads | test data and readings published by LibreNMS |

A switch drawn wrong? **Settings › Faceplates** prepares a report without names or addresses, to attach to an
[issue](https://github.com/micasama/librepulse/issues).

## Install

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
time. To remove it: `sudo ./uninstall.sh`.

### Update

From the folder of the new archive, the same commands. Settings, data and the way the page is served (beside LibreNMS or plugin)
are kept; nothing to clear in the browsers.

```sh
sudo ./install.sh --precheck && sudo ./install.sh && sudo ./install.sh --check
```

Step by step, with the check of the archive and the way back: [docs/install.md](docs/install.md#update).

## Documentation

- Technical documentation: [installation](docs/install.md), [engine](docs/engine.md),
  [data contract](docs/data-contract.md), [web interface](docs/web-interface.md).
- [Short notice](docs/NOTICE.md), in French: the plugin on a LibreNMS already in service.
- [Data sheet](docs/FICHE-TECHNIQUE.md), in French: versions, rights, network flows, devices, files, on one page.
- User guide, in French: [docs/GUIDE.md](docs/GUIDE.md). [Release notes](CHANGELOG.md), in French.
- How each alert is detected (data read, threshold, delay, limits), in French: [docs/DETECTION.md](docs/DETECTION.md).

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
