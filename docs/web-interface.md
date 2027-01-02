# Web interface

micasama — GPL-3.0-or-later

The interface (`ui/`) draws the documents of the [data contract](data-contract.md) written by the
[collection engine](engine.md). It never reads LibreNMS and never builds data: the same files work beside LibreNMS
and inside the LibreNMS plugin.

## Principles

- **Native ES modules, no build step.** The files of `ui/` are served as they are; no framework, no package to
  install, no outside resource (fonts, icons and charts are drawn by the interface). One exception, off by default: the
  radio of the TV mode (`core/radio.js`), played by the browser from the station (`media-src https:`), and the directory
  of radios asked from the settings (`connect-src https://de1.api.radio-browser.info`).
- **No global variable.** `index.html` loads one module, `app.js`; every other file is imported.
- **Escaped by default.** Every piece of markup is built with the `html` tagged template of `core/html.js`:
  interpolated values are escaped unless they come from `html` themselves. `render()` is the only function that
  writes markup into the page and refuses anything else. Only the static icons of `core/icons.js` use
  `trustedMarkup`. The tests check these rules on the sources and in a browser with trapped data.
- **Strict Content-Security-Policy.** No inline script, style or event handler: the page runs under
  `default-src 'self'; script-src 'self'; style-src 'self'` (also declared in `index.html`).
- **French and English.** Texts in `ui/i18n/fr.json` and `en.json` (same keys, checked by the tests), language of the
  browser or chosen in the settings. Dates, rates and durations are formatted in the reader's language and time zone;
  the codes of the contract (`workstation`, `delivering`...) are translated, an unknown code is shown as it is.
- **One stylesheet per component** (`ui/css/`), light and dark themes.

## Layout

```
ui/
  index.html       page frame, settings attributes, Content-Security-Policy
  app.js           preferences, language, header and footer, views by address, new runs of the engine
  core/            html (escaping), i18n, format, age (readings of LibreNMS too old to be counted), data (documents, version check, new runs), router, prefs,
                   settings (attributes of the page), api (corrections), csv, icons, appearance (title, logo,
                   background and entity icons chosen in « Paramètres »), loops (what is said of a loop), loop-follow (way, story and close readings of a loop put together), network-health (health report, without what was ignored; state of each switch), choices (ports and alerts ignored, single power supply wanted, desk switches confirmed), alerts (takes the ignored alerts out of what every view reports),
                   inventory (every equipment, followed or seen), written (values written by hand), account and perimeter (dashboards, entities shown), radio, map-* (places and lines of the map), xlsx and download, news (which alerts, in which order), brands (logos: chosen, else those of LibreNMS), os-icons, motion (smooth dragging and resizing)
  components/
    header, header-buttons, back-to-top, toast, bubble (follows the mouse over the ports of a drawing), export (Excel, CSV, PDF)
    ui               chips, bars, sortable tables...
    tiles, tile-dialog, boards   tiles of the home page, « Ajouter une vignette », dashboards of the account
    faceplate        SVG drawing of a switch; aggregates (its aggregated links), port-who (who is on a port), commands (useful
                     commands per switch family, never run), report (intervention sheet, printed from print/report.html)
    chassis, firewall-models     SVG drawing of a firewall from a list of parts, and their catalogue: add a model there
    catalogue-models a box from the NetBox catalogue, for the models without drawing
    ups-drawing      SVG drawing of a UPS
    rack, rack-parts front, rear and inside of the models it knows (add one to `MODELS`); ports, trays, power supplies
    rack-chassis, rack-generic   catalogue of the boxes of each maker and the one made for an unknown model; their front and rear
    equipment-drawing, device-drawing, system-card, printer-card   parts of a server or storage; printers, routers and other boxes; a
                     virtual machine or a system; toners and paper
    machine-links    cables of a machine to the ports of the switches, sheet of a port
    equipment-finder search, filters and list of the equipment, over `core/inventory.js`
    equipment-browse states and types around that list
    row-list         the list itself: one line per equipment, filters, unfolding; what a line says comes from machine-list,
                     printer-list, ups-rows, point-rows (access points) and seen-rows (devices only the switches see)
    equipment-actions   buttons at the end of a line and under it; the sheet of the switch port that slides over the list
    device-dialog    « Modifier »: name, type, location, brand and model written by hand
    alert-notes      « Ignorer » an alert of an equipment: dialog with its compulsory comment, blue « i » that shows it
    health-steps, health-print   steps and commands of each point of the health report, and its printed form
    programs, programs-dialog   programs watched on a server: their state, the choice of what to watch
    settings-dialog  the « Paramètres » dialog and its tabs; threshold-settings (sliders of the alert thresholds); maintenance (LibreNMS commands), update (new version of LibrePulse), server-logs, news-settings,
                     tv-settings, catalogue-settings
    loop-band        red scrolling band « Alerte boucle »; `<body>` has the class `has-loop` and the document gets the event
                     `librepulse:loop` while it is shown
    loop-parts       drawings of the page of a loop: way, ring, chart, story, ports, « C'est quoi, une boucle ? »
    news-band        blue scrolling band of the home page, gives its place to loop-band
    decor, decor-catalogue   decoration of the pages, over the cards found in the page; what each one draws: add one there and its
                     name in `i18n`
    chart            SVG lines
    tv-*             TV mode: tv-model and tv-parts (shared), one module per layout (tv-sober, tv-control, tv-map with tv-hive for its
                     hexagons, tv-wall, tv-classic with tv-alerts), tv-radio, tv-news
  views/           one module per page: home (+ home-*: tiles, details behind a tile, « À traiter maintenant », widgets), switch
                   (+ port-sheet), loop, search, map, equipment (the one page, with ups + ups-list), firewalls, alerts, vlans,
                   networks, traffic, health, status, server, tv, settings; findings (notable ports, shared)
  i18n/            fr.json, en.json
  css/             base, home, faceplate, port-sheet, map, firewalls, ups, equipment, equipment-home, machine-links, alert-notes, systems, boards, brand, chart, lists, loops, health, news, tv, tv-layouts, tv-classic, settings, decor
```

## Pages

| Address | Page | Documents |
|---|---|---|
| `#/` | counters, notable ports behind each counter (`?show=desk_switch`, `outages`...), switches by entity | switches, schema, loops |
| `#/switch/<device_id>?port=<port_id>` | identity, health, faceplate, ports, sheet of a port, CSV export | switches, `devices/<id>.json`, loops |
| `#/loop/<id>` | where to go, way of the loop up to its port, story, chart; `loop-live.json` read again every 5 s; « Rapport PDF » prints the page | loops, loop_details, loop_live, `devices/<id>.json` |
| `#/search?q=` | switches, connected devices (name, IP, MAC in any format, vendor), port descriptions | switches, endpoints |
| `#/map` | links between network devices, firewalls (one node per pair) | links, firewalls |
| `#/health?tab=switches&open=<codes>` | health report of the network: points to fix, to improve, missing data, each with its steps; table by switch; PDF | network_health, switches |
| `#/firewalls?view=boxes` | firewalls of every brand: one card per pair, both boxes drawn, switches behind them; table of the boxes, CSV export | firewalls |
| `#/firewalls/<box id>` | front and rear of a box, model and modules to confirm (choice kept in `firewall_models`), interfaces, links | firewalls |
| `#/equipment` (`?q=`, `state`, `brand`, `entity`), `?kind=` (`physical`, `storage`, `system`, `ups`, `wifi`, `printer`, `other`, or a device type of the contract), `filter` (buttons over the list), `#/equipment/<device_id>` | search, menu of the types and list, all on one page; one page per machine: drawing, system, virtual machines, volumes, disks, network cards, the switch ports; those only pinged | equipment, brands, ups, access_points, endpoints |
| `#/ups`, `#/ups/<device_id>` | type « Onduleurs » of the page above, and the page of a UPS: one drawing each, what is to be looked at, the switch port; those not followed by LibreNMS | ups, endpoints, switches, `devices/<id>.json` |
| `#/alerts?show=mine` | security alerts: brands of the network and products followed first (`show`: `mine`, `certfr`, `cisa`, `cve`; `q`: search; `sort`: `newest`, `oldest`, `level`, `name`, `name_desc`; `level`: `exploited`, `ongoing`, `critical`; `days`: 7, 30, 90; `brand`; `id`: one alert) | news |
| `#/access-points?filter=` | type « Bornes Wi-Fi » of the page above: Wi-Fi controller, access points, state, where they hang from | access_points |
| `#/vlans`, `#/vlans/<vlan>` | VLANs, ports of each VLAN on every switch | vlans |
| `#/networks` | IP networks, share of named devices | networks |
| `#/traffic` | traffic over 7 days, whole network or by entity | traffic |
| `#/status` | last run, LibreNMS schema check, anomalies | meta, schema, anomalies |
| `#/tv` | full-screen board for a wall screen, in the layout of the preference `tv_layout` or of the address (`?layout=sober`, `control`, `map`, `wall`, `classic`; `classic` has its own alert window, `&alerts=all` for every port) | switches, settings; access_points, links, traffic (according to the layout) |
| `#/settings[/tab]` | the home page with the « Paramètres » dialog of 2.10.1 open (appearance, refresh, faceplates, entities, devices, DNS, files check, HTTPS, common settings, backups); the header button opens it on any page | switches, endpoints, corrections, server, settings |

Every address can be bookmarked. The interface reads `meta.json` every minute (setting) and draws the current page
again when the engine has finished a new run.

## Settings of the page

Set by whoever serves the page, as attributes of `<html>` (the installer sets `data-api-url="api"` and
`data-librenms-url` to the path of `APP_URL` in the `.env` of LibreNMS, `/` without it, in its copy of
`ui/index.html`; the plugin gives the address LibreNMS knows itself):

| Attribute | Meaning | Default |
|---|---|---|
| `data-data-url` | folder of the contract documents, relative to the page | `data/` |
| `data-api-url` | endpoint of the server (`server/api.php`); empty: read-only page, no session | empty |
| `data-librenms-url` | base address of LibreNMS, for links to its device and port pages, its graphs and « Back to LibreNMS »; empty: none (an address set in « Paramètres > Apparence », `librenms_url`, wins) | empty |

Preferences are read in layers, the last one wins (`core/prefs.js`): defaults, common settings (`settings.json`), browser
(`localStorage`: refresh, layout of the TV mode...), then the account of the signed-in user.

### Choices made on alerts

`core/choices.js` keeps them in the settings, and `core/alerts.js` applies them when a document is read, so that all the views agree;
the documents of the engine are not changed.

- `ignored_ports` (« deviceId|portId »): the outages of the port are not reported any more; its errors and a loop still are.
- `ignored_alerts` (« deviceId|code »): an alert of an equipment, with its comment (3 to 300 characters), author and date, and the
  level, count and names it had: a worse alert, another part or a new outage is reported again.

An administrator's choice goes to the common settings (everybody); another reader's stays in the browser.

### Dashboards of each account

Since 3.2 the home page belongs to the LibreNMS account (`core/account.js`, `components/boards.js`, `server/accounts.php`).
One file per LibreNMS user id in `USERS_DIR` (`/var/lib/librepulse/users/<id>.json`), outside the published documents;
nothing is written in LibreNMS:

- `boards`: `{id: {name, shared, entities, values}}`, `values` holding the keys of `BOARD_KEYS` (blocks, tiles, widgets,
  order); `entities` empty means every entity, also those added later;
- `prefs`: the keys of `ACCOUNT_KEYS` (language, theme, decor, open entities, watched ports), the same on every board;
- `opening`: the board shown first.

A user writes only their own file: the id comes from the LibreNMS session, never from the request. A shared board is sent to
the other users to look at or copy; it carries the layout only, and the data stay subject to the rights of the reader.
`entities` is a display filter of the home page (`core/perimeter.js`), **not an access right**: accounts limited to some
devices will need the documents themselves to be filtered by the server.

At the first sign-in the layout of the browser becomes the first board; the browser forgets it once the server has kept it.
Changes are sent 0.7 s after the last one, and again after 30 s when it failed. When `whoami` has no `account` (page
without endpoint), everything stays in the browser as before.

## Server endpoint

`server/core.php` is the only server code. It serves the page (`/librepulse/`), the documents
(`/librepulse/data/*.json`), the backups (`/librepulse/backups/*.tar.gz`, administrators) and the endpoint
(`/librepulse/api`), in one of two ways:

- beside LibreNMS, through `server/api.php` (nginx or Apache): it boots LibreNMS with the request cookies and asks
  it who is signed in; the interface files are served from the same `/librepulse/` folder;
- as a LibreNMS plugin (`librenms-plugin/`): LibreNMS routes `/librepulse/...` to the plugin, which reads the
  signed-in user from LibreNMS; the interface files are served from `/plugins/librepulse/v-<version>-<time>/`, a copy new
  at each installation, and the page gets their address in `ui/index.html` (the modules find the rest from their own address: `UI_URL` of `core/settings.js`).

Every request needs a LibreNMS session; administrator means the LibreNMS `admin` role, reader the `global-read`
ability (administrators have it). Without a session the page redirects to the LibreNMS sign-in page and the rest
answers `401`; any other signed-in user gets `403` everywhere.

`core/api.js` is the only module that talks to the endpoint. Each request is a `POST`, same origin, with the session
cookie, `Content-Type: application/json` and the header `X-LibrePulse-Request: 1` (a cross-site form cannot send
it); a foreign `Origin` is refused. Body at most 256 KiB, `{"action": ..., ...}`:

| Action | Who | Effect |
|---|---|---|
| `whoami` | reader | `{"user", "admin", "restart_enabled", "librenms_logo", "user_id", "account", "shared_boards"}` (`account`: null at the first sign-in; `librenms_logo`: custom logo of LibreNMS, its `title_image` setting, `""` when none), read at start: buttons of administrators are hidden otherwise |
| `collect` | reader | queues a collection now |
| `set_account` `{boards: {id: {create, name, shared, entities, values} or null}, opening, prefs}` | reader | changes the dashboards of the signed-in user, only what is sent; a null board is removed, a null value goes back to the default; at most 20 boards and 512 KiB |
| `set_device` `{mac, name, type, brand, location}` / `remove_device` `{mac}` | admin | writes `corrections.json`; `brand` and `location` stay as they are when they are not sent |
| `set_followed` `{device_id, name, location, brand, model}` | admin | what is shown for a device LibreNMS follows, in `corrections.json`; an empty value goes back to the one of LibreNMS, all empty removes the entry |
| `set_naming_pattern` `{pattern, type}` (2 to 40 characters, any but control ones) / `remove_naming_pattern` `{pattern}` | admin | writes `corrections.json` |
| `set_dns` `{servers: [{ip, name, replicas}], networks: {cidr: server ip}}` | admin | writes `dns-settings.json` |
| `set_news` `{sources, feeds, products, proxy}` | admin | writes `news-settings.json`; feeds in `https`, proxy without password |
| `set_programs` `{machines: {device_id: {minutes, items: [{kind, name, memory_limit_mb}]}}}` | admin | writes `program-settings.json`, these machines only; no item removes the machine; 50 programs per machine at most |
| `set_thresholds` `{values: {id: [value] or [warning, critical]}}` | admin | replaces `threshold-settings.json`; whole numbers within the range of each threshold; one left out goes back to `base` |
| `programs_read` `{device_id}` | admin | queues a new reading of the services, processes and software of a server |
| `set_settings` `{values: {...}}` / `remove_settings` | admin | writes the common settings `settings.json` (the previous one is kept as `settings.json.previous`); unknown names are left out and listed in `ignored`; body up to 3 MiB (logo and background pictures) |
| `dns_test` `{network}` / `dns_check` | admin | queues a reverse DNS test of a network / of the servers |
| `mac_refresh` `{device_ids}` | admin | queues a forced re-read of the MAC tables by LibreNMS |
| `catalogue_update` `{url}` / `catalogue_import` `{content}` (base64 of a `.json.gz` of 1.5 MB at most) | admin | queues the update of the NetBox catalogue, checked by the server before it replaces the one in use |
| `backup` / `delete_backup` `{file}` / `ssl_check` | admin | queues a backup, its deletion, a certificate check |
| `maintenance` `{command, device_id}` | admin | queues one LibreNMS command of a closed list: `ping`, `poll`, `discover` (with a switch), `fetch_ouis`, `validate`; its output lands in the `maintenance` document while it runs |
| `restart` `{unit}` | admin | queues a service restart (only when `RESTART_SERVICES = yes`, only listed units, never cron) |
| `update` `{what}` | admin | `what`: `state` (only reads), `check` (last published version), `install`, `back` (former version), done by root (`librepulse restarts`, `librepulse/server/update.py`) within a minute; no address nor version is taken from the request. Answer: `{enabled, request, update}`, `update` being `ROOT_DIR/update.json`: `latest`, `checked_at`, `check_error`, `previous`, `run` (`state`, `step`, `code`, `values`, `version_from`, `version_to`, `output`). `403` when `SELF_UPDATE = no` |
| `log` `{log, lines}` | admin | the last 200, 500 or 1000 lines of one log of a closed list: `librenms`, `daily`, `collect`, `tasks`, `news`, `loops`, `desk_map`, `install`, read at once; `web`, `php`, `database`, `cron`, `system`, read by root (`librepulse restarts`) within a minute (a `system_log` request is left when the copy is older than 55 s). Answer: `{state, source, read_at, pending, lines}`, `state` being `ok`, `absent`, `unreadable`, `waiting` or `off` (`SYSTEM_LOGS = no`) |

`type` is a device type of the contract (`""` keeps the recognised type). Documents are changed under a lock and
renamed in place. Queued actions are files of `REQUESTS_DIR`, at most 50 waiting, the same request waiting once:
`librepulse tasks` (user librenms, every minute) runs all of them except `system_log`, `update` and `restart`, which only
`librepulse restarts` (root, every minute) runs after checking the unit again, that it is loaded, and that it was
not restarted in the last 10 minutes. Results land in the `server` document. Answers: `200 {"ok": true, ...}`,
`400` invalid, `401` no session, `403` refused, `404`, `405`, `429` too many waiting requests.

## Try it

```sh
python3 bench/run_engine.py --out /tmp/e          # documents of the bench (MariaDB needed, see bench/README.md)
python3 bench/serve_ui.py --data /tmp/e/data      # then http://127.0.0.1:8080/
```

## Tests

- `tests/ui/test_ui_static.py` (fast, no browser): markup only through `core/html.js`, `trustedMarkup` only for
  icons, no inline script, style or handler, no global, no outside resource, every stylesheet linked, every view
  routed; same keys in French and English, same placeholders, every key used exists, every code of the contract
  translated.
- `tests/ui/test_ui_browser.py` (Playwright): every page in French and English on the examples of the contract with
  trapped texts, under a strict CSP; fails on a script error, a policy violation, a trap that ran or an
  untranslated key. Also: traps shown as text, the "Desk switches" counter and its list, port sheet opened from the
  faceplate and the correction request, server page, DNS settings and test, MAC refresh, page of a user who is
  not an administrator, refusal of a document of another major version, language and theme
  switches.
