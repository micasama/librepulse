# Web interface

micasama — GPL-3.0-or-later

The interface (`ui/`) draws the documents of the [data contract](data-contract.md) written by the
[collection engine](engine.md). It never reads LibreNMS and never builds data: the same files work as a standalone
page and, later, inside a LibreNMS plugin.

## Principles

- **Native ES modules, no build step.** The files of `ui/` are served as they are; no framework, no package to
  install, no outside resource (fonts, icons and charts are drawn by the interface).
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
  core/            html (escaping), i18n, format, data (documents, version check, new runs), router, prefs,
                   settings (attributes of the page), api (corrections), csv, icons
  components/      ui (chips, bars, sortable tables...), faceplate (SVG drawing of a switch), chart (SVG lines)
  views/           one module per page: home, switch (+ port-sheet), search, map, access-points, vlans, networks,
                   traffic, status, tv, settings; findings (notable ports, shared)
  i18n/            fr.json, en.json
  css/             base, home, faceplate, port-sheet, map, chart, lists, tv
```

## Pages

| Address | Page | Documents |
|---|---|---|
| `#/` | counters, notable ports behind each counter (`?show=desk_switch`, `outages`...), switches by entity | switches, schema |
| `#/switch/<device_id>?port=<port_id>` | identity, health, faceplate, ports, sheet of a port, CSV export | switches, `devices/<id>.json` |
| `#/search?q=` | switches, connected devices (name, IP, MAC in any format, vendor), port descriptions | switches, endpoints |
| `#/map` | links between network devices | links |
| `#/access-points` | access points, state, where they hang from | access_points |
| `#/vlans`, `#/vlans/<vlan>` | VLANs, ports of each VLAN on every switch | vlans |
| `#/networks` | IP networks, share of named devices | networks |
| `#/traffic` | traffic over 7 days, whole network or by entity | traffic |
| `#/status` | last run, LibreNMS schema check, anomalies | meta, schema, anomalies |
| `#/tv` | full-screen board for a wall screen | switches, access_points, links |
| `#/settings` | preferences of the browser, manual corrections | corrections |

Every address can be bookmarked. The interface reads `meta.json` every minute (setting) and draws the current page
again when the engine has finished a new run.

## Settings of the page

Set by whoever serves the page (installer, plugin), as attributes of `<html>`:

| Attribute | Meaning | Default |
|---|---|---|
| `data-data-url` | folder of the contract documents, relative to the page | `data/` |
| `data-api-url` | endpoint that writes `corrections.json`; empty: corrections are read-only | empty |
| `data-librenms-url` | base address of LibreNMS, for links to its device and port pages; empty: no link | empty |

Preferences of a user (language, theme, refresh, folded entities, TV mode) stay in their browser (`localStorage`).

## Corrections endpoint (server side, step 4)

`core/api.js` is the only module that asks the server to change something. Each request is a `POST` to
`data-api-url`, same origin, with the session cookie, `Content-Type: application/json` and the header
`X-Supervision-Request: 1` (a cross-site form cannot send it). Body, one of:

```json
{"action": "set_device", "mac": "aa:bb:cc:dd:ee:ff", "name": "reception-pc", "type": "laptop"}
{"action": "remove_device", "mac": "aa:bb:cc:dd:ee:ff"}
{"action": "set_naming_pattern", "pattern": "pc-####", "type": "workstation"}
{"action": "remove_naming_pattern", "pattern": "pc-####"}
```

`type` is a device type of the contract (`""` keeps the recognised type). The server checks the user's right,
validates the values again, updates `corrections.json` atomically and answers `200 {"ok": true}`; `400` invalid,
`401`/`403` refused. The engine applies the corrections at its next run.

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
  faceplate and the correction request, refusal of a document of another major version, language and theme
  switches.
