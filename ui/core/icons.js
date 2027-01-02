// icons.js - the interface's own line icons (static, written here: no outside resource is ever loaded).
// micasama - GPL-3.0-or-later

import { trustedMarkup } from './html.js';

// Solid pictures of the badges on the ports of a faceplate: read at 10 px, where lines run into each other.
const BADGE_PICTURES = {
  wifi: '<path d="M1.6 8.5a15.5 15.5 0 0 1 20.8 0M5.2 12.4a10.2 10.2 0 0 1 13.6 0" fill="none" stroke="currentColor" stroke-width="3.2"/><path d="M12 20.5 8 15.9a5.8 5.8 0 0 1 8 0z"/>',
  bolt: '<path d="M14 2.5 5 13.6h5.7L9.6 21.5 19 10h-5.9z"/>',
  link: '<path d="M1.5 12 8 5.5v4.2h8V5.5l6.5 6.5-6.5 6.5v-4.2H8v4.2z"/>',
  switch: '<path fill-rule="evenodd" d="M3 7.5h18A1.5 1.5 0 0 1 22.5 9v6a1.5 1.5 0 0 1-1.5 1.5H3A1.5 1.5 0 0 1 1.5 15V9A1.5 1.5 0 0 1 3 7.5zm2 2.8v3.4h3.2v-3.4zm5.4 0v3.4h3.2v-3.4zm5.4 0v3.4H19v-3.4z"/>',
  camera: '<rect x="1.5" y="5.5" width="14" height="13" rx="3"/><path d="m17 10.6 5.5-3.9v10.6L17 13.4z"/>',
  cross: '<path d="M6.2 3.4 12 9.2l5.8-5.8 2.8 2.8-5.8 5.8 5.8 5.8-2.8 2.8-5.8-5.8-5.8 5.8-2.8-2.8L9.2 12 3.4 6.2z"/>',
};

const PATHS = {
  // tabs of the « Paramètres » dialog (2.10.1)
  tab_appearance: '<circle cx="13.5" cy="6.5" r="1.3"/><circle cx="17.5" cy="10.5" r="1.3"/><circle cx="8.5" cy="7.5" r="1.3"/><circle cx="6.5" cy="12.5" r="1.3"/><path d="M12 2a10 10 0 0 0 0 20c1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.4-.7-.4-1.1 0-.9.8-1.7 1.7-1.7H16a6 6 0 0 0 6-6C22 6 17.5 2 12 2z"/>',
  tab_refresh: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 2h6"/>',
  tab_tv: '<rect x="2" y="7" width="20" height="13" rx="2"/><path d="m8 2 4 5 4-5"/>',
  tab_faceplates: '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h2v3H6zM10 10h2v3h-2zM14 10h2v3h-2z"/><path d="M18 10h.01"/>',
  tab_entities: '<path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-5h6v5"/><path d="M9 10h.01M15 10h.01"/>',
  tab_devices: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M7 9h4M7 12h7"/>',
  tab_dns: '<circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19"/><path d="M12 2.5a14 14 0 0 1 0 19 14 14 0 0 1 0-19z"/>',
  tab_check: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5"/><path d="m9 14.5 2 2 4-4"/>',
  tab_https: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/><path d="M12 15v2"/>',
  tab_shared: '<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>',
  tab_backup: '<rect x="3" y="4" width="18" height="5" rx="1.5"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M12 8.5v4M12 15.8h.01"/>',
  dashboard: '<rect x="3" y="3" width="8" height="10" rx="2"/><rect x="13" y="3" width="8" height="6" rx="2"/><rect x="3" y="15" width="8" height="6" rx="2"/><rect x="13" y="11" width="8" height="10" rx="2"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  map: '<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M7.5 6h9M6.3 8.2l4.4 7.6M17.7 8.2l-4.4 7.6"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>',
  // the same, solid, under 16 px
  wifi_small: `<g fill="currentColor" stroke="none">${BADGE_PICTURES.wifi}</g>`,
  camera_small: `<g fill="currentColor" stroke="none">${BADGE_PICTURES.camera}</g>`,
  vlan: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="10" cy="18" r="1.6"/>',
  network: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M6.5 10v4.5h11V14M17.5 10V6.5H10"/>',
  traffic: '<path d="M3 17l5-6 4 4 8-9"/><path d="M15 6h5v5"/>',
  status: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  leave: '<path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8"/><path d="M10 12h11M17 8l4 4-4 4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  sparkles: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16v5M16.5 18.5h5M4.5 3v4M2.5 5h4"/>',
  snowflake: '<path d="M12 2.5v19M9.5 4 12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5" transform="rotate(0 12 12)"/><path d="M12 2.5v19M9.5 4 12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5" transform="rotate(60 12 12)"/><path d="M12 2.5v19M9.5 4 12 6.5 14.5 4M9.5 20l2.5-2.5 2.5 2.5" transform="rotate(120 12 12)"/>',
  flower: '<circle cx="12" cy="6.2" r="3.7" transform="rotate(0 12 12)"/><circle cx="12" cy="6.2" r="3.7" transform="rotate(72 12 12)"/><circle cx="12" cy="6.2" r="3.7" transform="rotate(144 12 12)"/><circle cx="12" cy="6.2" r="3.7" transform="rotate(216 12 12)"/><circle cx="12" cy="6.2" r="3.7" transform="rotate(288 12 12)"/><circle cx="12" cy="12" r="1.6"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
  leaf: '<path d="M5 20C3 10 9 3 20 4c1 11-6 17-15 15"/><path d="M3 22c3-6 7-9.5 11-12"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  switch: '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  unplugged: '<path d="M9 2v5M15 2v5"/><path d="M6 7h12v4a6 6 0 0 1-12 0z"/><path d="M12 17v5M3 3l18 18"/>',
  to_top: '<path d="M5 4h14M12 20V9M6.5 14 12 8.5l5.5 5.5"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  heart: '<path d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 0 0-7.1 7.1L12 21.5l8.8-8.8a5 5 0 0 0 0-7.1z"/><path d="M3.5 12h4l2-3 3 6 2-3h6"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  hub: '<rect x="3" y="9" width="18" height="7" rx="1.5"/><path d="M7 12.5h.01M10 12.5h.01M13 12.5h.01"/><path d="M17 9V5M12 9V6M17 16v3M7 16v3"/>',
  gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l-4-5"/><path d="M12 18h.01"/>',
  plug: '<path d="M9 2v6M15 2v6"/><path d="M6 8h12v4a6 6 0 0 1-12 0z"/><path d="M12 18v4"/>',
  building: '<path d="M4 21V5l8-3v19"/><path d="M12 9l8 3v9"/><path d="M2 21h20"/><path d="M7.5 8h.01M7.5 12h.01M7.5 16h.01M16 15h.01M16 18h.01"/>',
  antenna: '<path d="M12 12v10"/><path d="M8 22h8"/><circle cx="12" cy="9" r="2"/><path d="M7.8 4.8a6 6 0 0 0 0 8.4M16.2 4.8a6 6 0 0 1 0 8.4M4.9 2a10 10 0 0 0 0 14M19.1 2a10 10 0 0 1 0 14"/>',
  school: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/><path d="M22 9v6"/>',
  pin: '<path d="M12 22s7-6.5 7-12a7 7 0 0 0-14 0c0 5.5 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  code: '<path d="m16 18 6-6-6-6M8 6l-6 6 6 6"/>',
  bell_off: '<path d="M18 16V11a6 6 0 0 0-9.6-4.8M6 9.5V16l-1.5 2H17M10 21.5h4M3 3l18 18"/>',
  print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5V21h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  chart: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  arrow_left: '<path d="M19 12H5"/><path d="m11 6-6 6 6 6"/>',
  eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.6.6 1 1.2 1 2.4h5.6c0-1.2.4-1.8 1-2.4A6 6 0 0 0 12 3z"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  chevron_up: '<path d="m6 15 6-6 6 6"/>',
  organise: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M17.5 14v7M14 17.5h7"/>',
  resize: '<path d="M20 8 8 20M20 15l-5 5"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 15.5"/><path d="M3 21v-5.5h5.5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8.5"/><path d="M21 3v5.5h-5.5"/>',
};
export const badgePicture = (name) => trustedMarkup(BADGE_PICTURES[name]);

export function icon(name, size = 16) {
  const paths = PATHS[name] || PATHS.status;
  return trustedMarkup(`<svg class="icon" width="${Number(size)}" height="${Number(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`);
}

// Six dots to drag a switch card (« Organiser » of the home page).
export function grip() {
  return trustedMarkup('<svg class="grip" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>');
}

// Device types of the contract: a symbol each, shown before a device name.
const DEVICE_SYMBOLS = {
  workstation: '🖥', laptop: '💻', phone: '☎', printer: '🖨', camera: '📷', access_point: '📶', server: '🗄',
  storage: '💾', virtual_machine: '🧩', virtual_host: '🧱', building_automation: '🏭', payment_terminal: '💳',
  access_control: '🔐', audio_video: '📺', firewall: '🛡', isp_router: '🌐', switch: '🔀', ups: '🔋', mobile: '📱',
  iot: '💡', office_equipment: '📠', mini_pc: '🔲', management_card: '🛠', wifi_controller: '📡',
  network_device: '🔌', wifi_client: '📳', unknown: '❔',
};

export function deviceSymbol(type) {
  return DEVICE_SYMBOLS[type] || DEVICE_SYMBOLS.unknown;
}

// Big tile pictures of 2.10.1 (filled shape plus outline), drawn as a tilted watermark in the corner of each tile.
const TILE_PATHS = {
  pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
  battery: '<rect x="2" y="7" width="17" height="10" rx="2.5"/><path d="M22 11v2M11 8.8 8.5 12.4h4L10 15.6"/>',
  disk: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  payment: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  screen: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/>',
  box: '<rect x="3" y="12" width="18" height="7" rx="2"/><path d="M7 15.5h.01M11 15.5h.01M8 12l-2-6M16 12l2-6"/>',
  tuning: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  load: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  poe: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  slow: '<path d="M2.5 17a9.5 9.5 0 1 1 19 0z" fill="currentColor" opacity=".24" stroke="none"/><path d="M2.5 17a9.5 9.5 0 1 1 19 0"/><path d="m12 15-5-4"/><circle cx="12" cy="15" r="1.6"/><path d="M7 20.5h10"/>',
  switch: '<rect x="2" y="7" width="20" height="10" rx="2.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="2" y="7" width="20" height="10" rx="2.5"/><path d="M6 12h.01M9.5 12h.01M13 12h.01M16.5 12h.01"/><path d="M8 4h8M12 4v3"/>',
  error: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" fill="currentColor" opacity=".24" stroke="none"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  ports: '<rect x="3" y="4" width="18" height="16" rx="3" fill="currentColor" opacity=".24" stroke="none"/><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 16v-4h8v4M10 12V9.5h4V12"/>',
  tree: '<rect x="8.5" y="2.5" width="7" height="6" rx="1.8" fill="currentColor" opacity=".24" stroke="none"/><rect x="8.5" y="2.5" width="7" height="6" rx="1.8"/><path d="M12 8.5V12M5.5 15.5V12h13v3.5"/><rect x="2.5" y="15.5" width="6" height="6" rx="1.8"/><rect x="15.5" y="15.5" width="6" height="6" rx="1.8"/>',
  loop: '<circle cx="12" cy="12" r="9.5" fill="currentColor" opacity=".24" stroke="none"/><path d="M20.5 12a8.5 8.5 0 0 1-14.6 5.9L3.5 15.5"/><path d="M3.5 20.5v-5h5"/><path d="M3.5 12a8.5 8.5 0 0 1 14.6-5.9l2.4 2.4"/><path d="M20.5 3.5v5h-5"/>',
  outage: '<circle cx="12" cy="12" r="9.5" fill="currentColor" opacity=".24" stroke="none"/><path d="M9 16.5H7.5a4.5 4.5 0 0 1 0-9H9"/><path d="M15 7.5h1.5a4.5 4.5 0 0 1 2.8 8"/><path d="M8.5 12h2"/><path d="m3.5 3.5 17 17"/>',
  free: '<rect x="3" y="5" width="18" height="14" rx="3" fill="currentColor" opacity=".24" stroke="none"/><rect x="3" y="5" width="18" height="14" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  health: '<path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6a5 5 0 1 1 7.5 6.6z" fill="currentColor" opacity=".24" stroke="none"/><path d="M19.5 12.6 12 20l-7.5-7.4A5 5 0 1 1 12 6a5 5 0 1 1 7.5 6.6z"/><path d="M6 12.5h3l1.5-3 3 6 1.5-3h3"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="6" y="6" width="12" height="12" rx="2.5"/><path d="M9 2.5v3.5M15 2.5v3.5M9 18v3.5M15 18v3.5M2.5 9h3.5M2.5 15h3.5M18 9h3.5M18 15h3.5"/><path d="M10 10h4v4h-4z"/>',
  desk: '<rect x="4" y="8" width="16" height="7" rx="2" fill="currentColor" opacity=".24" stroke="none"/><rect x="4" y="8" width="16" height="7" rx="2"/><path d="M8 11.5h.01M11 11.5h.01M14 11.5h.01"/><path d="M2 19h20M6 15v4M18 15v4"/>',
  printer: '<rect x="3" y="9" width="18" height="8" rx="2" fill="currentColor" opacity=".24" stroke="none"/><path d="M6 9V3.5h12V9"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v6.5H6z"/><path d="M17 11.5h.01"/>',
  laptop: '<rect x="5" y="5" width="14" height="10" rx="1.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M2.5 18.5h19l-1.5-3.5H4z"/>',
  computer: '<rect x="3" y="4" width="18" height="12" rx="2" fill="currentColor" opacity=".24" stroke="none"/><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20.5h8M12 16v4.5"/>',
  phone: '<rect x="5" y="2.5" width="14" height="19" rx="3" fill="currentColor" opacity=".24" stroke="none"/><rect x="5" y="2.5" width="14" height="19" rx="3"/><path d="M9 7h6M9 11h.01M12 11h.01M15 11h.01M9 14h.01M12 14h.01M15 14h.01M9 17h.01M12 17h.01M15 17h.01"/>',
  camera: '<rect x="2" y="6" width="14" height="12" rx="2.5" fill="currentColor" opacity=".24" stroke="none"/><rect x="2" y="6" width="14" height="12" rx="2.5"/><path d="m16 10.5 5.5-3.5v10L16 13.5"/><circle cx="9" cy="12" r="2.5"/>',
  wifi: '<circle cx="12" cy="12" r="9.5" fill="currentColor" opacity=".24" stroke="none"/><path d="M6.5 11.5a8 8 0 0 1 11 0"/><path d="M9 14.5a4.3 4.3 0 0 1 6 0"/><path d="M4 8.5a12 12 0 0 1 16 0"/><path d="M12 17.5h.01"/>',
};

// Entity pictures of 2.10.1, keyed by the icon name written in the configuration (contract: entities[].icon).
const ENTITY_PATHS = {
  i_universite: '<path d="M22 9.5 12 4.5 2 9.5l10 5 10-5z"/><path d="M6 11.5V16c3.5 2.6 8.5 2.6 12 0v-4.5"/><path d="M22 9.5V15"/>',
  i_thermes: '<path d="M12 21.5a6 6 0 0 0 6-6c0-4-6-11-6-11s-6 7-6 11a6 6 0 0 0 6 6z"/><path d="M9 15.5c1 .9 2 .9 3 0s2-.9 3 0"/><path d="M18.5 3.5c.8.8.8 1.7 0 2.5M21 2.5c1 1.2 1 2.6 0 3.8"/>',
  i_tour: '<path d="M2 21h20"/><path d="M4 21V9h2.5V6.5H9V9h6V6.5h2.5V9H20v12"/><path d="M10 21v-3.5a2 2 0 0 1 4 0V21"/><path d="M8 13h.01M16 13h.01"/>',
  i_pont: '<path d="M2 8.5h20"/><path d="M4 8.5V16M20 8.5V16"/><path d="M4 16a8 6.5 0 0 1 16 0"/><path d="M2 20c1.7 1 3.3 1 5 0s3.3-1 5 0 3.3 1 5 0 3.3-1 5 0"/>',
  i_edifice: '<path d="M12 2.5 3 7.5h18z"/><path d="M4 10h16"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8"/><path d="M3 21h18"/>',
  i_mairie: '<path d="M3 21h18"/><path d="M5 21V10h14v11"/><path d="M12 3 4 10h16z"/><circle cx="12" cy="7.5" r="1.3"/><path d="M9 21v-5h6v5"/><path d="M7.5 13h1M15.5 13h1"/>',
  i_ecole: '<path d="M3 21h18"/><path d="M5 21V11l7-4 7 4v10"/><path d="M12 7V3l3 1-3 1"/><path d="M9.5 21v-4h5v4"/><path d="M8 13h2M14 13h2"/>',
  i_creche: '<rect x="3" y="13" width="7" height="7" rx="1"/><rect x="14" y="13" width="7" height="7" rx="1"/><rect x="8.5" y="5" width="7" height="7" rx="1"/><path d="M6.5 15.5v2M17.5 15.5v2M12 7.5v2"/>',
  i_biblio: '<path d="M4 19.5V5a1.5 1.5 0 0 1 1.5-1.5H11v16H5.5A1.5 1.5 0 0 0 4 21"/><path d="M20 19.5V5a1.5 1.5 0 0 0-1.5-1.5H13v16h5.5A1.5 1.5 0 0 1 20 21"/><path d="M7 7.5h2M15 7.5h2"/>',
  i_theatre: '<path d="M3 4h8v6a4 4 0 0 1-8 0z"/><path d="M5.5 7.5h.01M8.5 7.5h.01M5.5 11a2 2 0 0 0 3 0"/><path d="M13 9h8v6a4 4 0 0 1-8 0z"/><path d="M15.5 12.5h.01M18.5 12.5h.01M15.5 16.5a2 2 0 0 1 3 0"/>',
  i_piscine: '<path d="M8 15V5a2 2 0 0 1 4 0M16 15V5a2 2 0 0 0-4 0"/><path d="M8 8h8M8 11.5h8"/><path d="M2 18c1.7 1 3.3 1 5 0s3.3-1 5 0 3.3 1 5 0 3.3-1 5 0"/>',
  i_sport: '<circle cx="12" cy="12" r="9"/><path d="m12 7.5 4 2.9-1.5 4.7h-5L8 10.4z"/><path d="M12 3v4.5M20.6 9.2l-4.6 1.2M17.3 19.3l-2.8-4.2M6.7 19.3l2.8-4.2M3.4 9.2l4.6 1.2"/>',
  i_sante: '<path d="M12 21s-7.5-4.6-9-9.4A5 5 0 0 1 12 6a5 5 0 0 1 9 5.6C19.5 16.4 12 21 12 21z"/><path d="M12 10v5M9.5 12.5h5"/>',
  i_secours: '<path d="M12 22a7 7 0 0 0 7-7c0-4-3-6-4-10-2 2-2 4-2 5-1-1-2-2-2-4C8 9 5 11 5 15a7 7 0 0 0 7 7z"/><path d="M12 22a3 3 0 0 0 3-3c0-2-1.5-3-3-5-1.5 2-3 3-3 5a3 3 0 0 0 3 3z"/>',
  i_police: '<path d="M12 2.5 4.5 5.5v6c0 5 3.2 8.6 7.5 10 4.3-1.4 7.5-5 7.5-10v-6z"/><path d="m12 8 1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 14.2l-2.5 1.4.6-2.8L8 10.9l2.8-.3z"/>',
  i_eau: '<path d="M12 3s-6 6.5-6 11a6 6 0 0 0 12 0c0-4.5-6-11-6-11z"/><circle cx="12" cy="14.5" r="2.2"/><path d="M12 10.8v1.5M12 16.7v1.5M8.3 14.5h1.5M14.2 14.5h1.5"/>',
  i_dechets: '<path d="m7 19.5-3-5 2.5-4.3"/><path d="M4 14.5h7"/><path d="M9 4.5h6l2.5 4.3"/><path d="m13 6.5 2 3.5h-4"/><path d="M20 14.5 17 19.5h-5"/><path d="m14 17.5-2 2 2 2"/>',
  i_transport: '<rect x="4" y="3.5" width="16" height="14" rx="3"/><path d="M4 10.5h16M4 14h16"/><path d="M7.5 17.5V20M16.5 17.5V20"/><circle cx="8" cy="14" r=".6"/><circle cx="16" cy="14" r=".6"/><path d="M8 6.5h8"/>',
  i_atelier: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3.5 17.5a2 2 0 0 0 3 3l5.8-5.8a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.5-.6-.6-2.5z"/>',
  i_usine: '<path d="M3 21V10l5 3V10l5 3V10l5 3V4h3v17z"/><path d="M3 21h18"/><path d="M7 17h2M12 17h2M17 17h1"/>',
  i_parc: '<path d="M12 22v-6"/><path d="M12 16a5 5 0 0 0 5-5 4 4 0 0 0-2-3.5A4 4 0 0 0 12 3a4 4 0 0 0-3 4.5A4 4 0 0 0 7 11a5 5 0 0 0 5 5z"/><path d="M9 22h6"/>',
  i_patrimoine: '<path d="M12 2v4M10.5 3.5h3"/><path d="m8 10 4-4 4 4v11H8z"/><path d="M4 21v-7l4-3M20 21v-7l-4-3"/><path d="M11 21v-3a1 1 0 0 1 2 0v3"/><path d="M3 21h18"/>',
  i_tourisme: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".7"/>',
  i_bureaux: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M9 7h1.5M13.5 7H15M9 11h1.5M13.5 11H15M9 15h1.5M13.5 15H15"/><path d="M10.5 21v-3h3v3"/>',
  i_datacenter: '<rect x="4" y="3" width="16" height="5.5" rx="1.5"/><rect x="4" y="9.5" width="16" height="5.5" rx="1.5"/><rect x="4" y="16" width="16" height="5" rx="1.5"/><path d="M7.5 5.75h.01M7.5 12.25h.01M7.5 18.5h.01M11 5.75h6M11 12.25h6M11 18.5h6"/>',
  i_antenne: '<path d="M12 12v9M8.5 21h7"/><circle cx="12" cy="10" r="1.6"/><path d="M8.5 6.5a5 5 0 0 0 0 7M15.5 6.5a5 5 0 0 1 0 7M5.7 3.7a9 9 0 0 0 0 12.6M18.3 3.7a9 9 0 0 1 0 12.6"/>',
  i_maison: '<path d="m3 11 9-7.5 9 7.5"/><path d="M5.5 9v12h13V9"/><path d="M10 21v-6h4v6"/>',
  i_montagne: '<path d="m2 20 7-11 4 6 2.5-3.5L22 20z"/><path d="m7.5 11.5 1.5 1 1.5-1"/><circle cx="17.5" cy="5.5" r="2"/>',
  i_etoile: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>',
  site: '<path d="M3 21h18M5 21V7l7-4 7 4v14"/>',
};

function picture(paths, size, className, strokeWidth) {
  return trustedMarkup(`<svg class="${className}" width="${Number(size)}" height="${Number(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`);
}

// Catalogue offered in « Paramètres > Entités », in the order of 2.10.1.
export const ENTITY_ICONS = ['i_mairie', 'i_ecole', 'i_creche', 'i_biblio', 'i_theatre', 'i_piscine', 'i_sport', 'i_sante', 'i_secours',
  'i_police', 'i_eau', 'i_dechets', 'i_transport', 'i_atelier', 'i_usine', 'i_parc', 'i_patrimoine', 'i_tourisme', 'i_universite', 'i_bureaux',
  'i_datacenter', 'i_antenne', 'i_maison', 'i_montagne', 'i_etoile', 'site'];

// Line icon of an entity (gradient badge and watermark of the home page); unknown names fall back to « site ».
export function entityIcon(name, size = 26) {
  return picture(ENTITY_PATHS[name] || ENTITY_PATHS.site, size, 'icon', 2);
}

// Watermark picture of a tile: link, load, poe, slow, switch, error, loop, ports, outage, free, health, chip, desk, printer, laptop, computer, phone, camera, wifi.
export function tileIcon(name, size = 22) {
  return picture(TILE_PATHS[name] || TILE_PATHS.switch, size, 'icon', 2);
}

// Two gears of the « Settings » button (3.0.4, css/brand.css), and the large one that turns behind the whole button on hover.
const GEARS = `<svg class="gears-large" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
  <path fill-rule="evenodd" d="M88.52 43.90L98.81 45.64L98.81 54.36L88.52 56.10L86.41 63.98L94.45 70.63L90.09 78.18L80.31 74.54L74.54 80.31L78.18 90.09L70.63 94.45L63.98 86.41L56.10 88.52L54.36 98.81L45.64 98.81L43.90 88.52L36.02 86.41L29.37 94.45L21.82 90.09L25.46 80.31L19.69 74.54L9.91 78.18L5.55 70.63L13.59 63.98L11.48 56.10L1.19 54.36L1.19 45.64L11.48 43.90L13.59 36.02L5.55 29.37L9.91 21.82L19.69 25.46L25.46 19.69L21.82 9.91L29.37 5.55L36.02 13.59L43.90 11.48L45.64 1.19L54.36 1.19L56.10 11.48L63.98 13.59L70.63 5.55L78.18 9.91L74.54 19.69L80.31 25.46L90.09 21.82L94.45 29.37L86.41 36.02ZM67 50a17 17 0 1 0 -34 0a17 17 0 1 0 34 0Z"/></svg>
  <svg class="gears" width="29" height="24" viewBox="0 0 29 24" aria-hidden="true" focusable="false">
  <path class="gear-one" fill-rule="evenodd" d="M17.54 11.50L20.03 11.86L20.03 14.14L17.54 14.50L16.86 16.38L18.53 18.26L17.07 20.00L14.93 18.67L13.20 19.68L13.27 22.19L11.04 22.59L10.25 20.20L8.28 19.85L6.72 21.82L4.75 20.69L5.68 18.35L4.39 16.82L1.93 17.33L1.15 15.19L3.37 14.00L3.37 12.00L1.15 10.81L1.93 8.67L4.39 9.18L5.68 7.65L4.75 5.31L6.72 4.18L8.28 6.15L10.25 5.80L11.04 3.41L13.27 3.81L13.20 6.32L14.93 7.33L17.07 6.00L18.53 7.74L16.86 9.62ZM13.4 13a2.9 2.9 0 1 0 -5.8 0a2.9 2.9 0 1 0 5.8 0Z"/>
  <path class="gear-two" fill-rule="evenodd" d="M26.35 5.51L28.23 5.70L28.23 7.50L26.35 7.69L25.72 9.01L26.74 10.60L25.33 11.72L24.01 10.37L22.58 10.70L21.98 12.48L20.23 12.09L20.46 10.21L19.31 9.30L17.54 9.94L16.76 8.32L18.37 7.33L18.37 5.87L16.76 4.88L17.54 3.26L19.31 3.90L20.46 2.99L20.23 1.11L21.98 0.72L22.58 2.50L24.01 2.83L25.33 1.48L26.74 2.60L25.72 4.19ZM24.1 6.6a1.7 1.7 0 1 0 -3.4 0a1.7 1.7 0 1 0 3.4 0Z"/></svg>`;

// Small TV of the « TV mode » button (3.0.2, css/brand.css): antenna, screen with a running pulse, and the large pulse
// drawn behind the whole button. Same path length (pathLength = 1) and same animation for both pulses: they keep in step.
const TV_SET = `<svg class="tv-wave" viewBox="0 0 44 38" preserveAspectRatio="none" aria-hidden="true" focusable="false">
  <path class="tv-pulse" pathLength="1" d="M0 23 H14 L17 23 L19.5 15 L23 30 L26 18 L28 23 H44"/></svg>
<svg class="tv-set" viewBox="0 0 44 38" aria-hidden="true" focusable="false">
  <defs><linearGradient id="tv-button-gradient" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3b82f6"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs>
  <path class="tv-antenna" d="M15 2 L22 9 L29 2"/>
  <rect class="tv-body" x="2" y="9" width="40" height="27" rx="6"/>
  <path class="tv-pulse" pathLength="1" d="M6 23 H14 L17 23 L19.5 15 L23 30 L26 18 L28 23 H38"/></svg>`;

// Wall of bricks under a flame, of the « Firewalls » button (animated by brand.css).
const FIRE_WALL = `<svg class="fire-wall" width="26" height="24" viewBox="0 0 26 24" aria-hidden="true"><defs>
  <linearGradient id="fire-wall-edge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f87171"/><stop offset="1" stop-color="#fb923c"/></linearGradient>
  <linearGradient id="fire-wall-flame" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ef4444"/><stop offset=".6" stop-color="#f97316"/><stop offset="1" stop-color="#fbbf24"/></linearGradient></defs>
  <path class="flame" d="M13 1.2c1.2 2.4 4.2 3.6 4.2 6.6 0 1.4-.7 2.4-1.6 3H9.4c-.9-.6-1.6-1.6-1.6-3 0-1.7 1-2.6 1.9-3.6.2 1 .7 1.7 1.4 2 .1-2 .8-3.6 1.9-5z"/>
  <path class="flame-heart" d="M13 5.6c.6 1.1 1.8 1.8 1.8 3.2 0 .8-.4 1.5-1 2h-1.6c-.6-.5-1-1.2-1-2 0-1 .9-1.7 1.8-3.2z"/>
  <rect class="wall" x="1.5" y="10.5" width="23" height="12" rx="1.8"/>
  <path class="joints" d="M1.5 14.5h23M1.5 18.5h23M8 10.5v4M18 10.5v4M5 14.5v4M13 14.5v4M21 14.5v4M9 18.5v4M17 18.5v4"/></svg>`;

export function fireWall() {
  return trustedMarkup(FIRE_WALL);
}

export function gears() {
  return trustedMarkup(GEARS);
}

export function tvSet() {
  return trustedMarkup(TV_SET);
}

// Marks of the public sources of the alerts, drawn here: an official logo is protected (the one of ANSSI needs its
// written agreement), so none is shipped, and the name is always written beside.
const FRENCH_MARK = '<path d="M4 4h8v24H4z" fill="#1d3fbb"/><path d="M12 4h8v24h-8z" fill="#fff"/><path d="M20 4h8v24h-8z" fill="#e1323f"/><path d="m16 8 7 2.5v5.2c0 4-2.9 6.9-7 8.3-4.1-1.4-7-4.3-7-8.3v-5.2z" fill="#0b1733"/><path d="m12.8 16 2.3 2.3 4.2-4.5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
const SOURCE_MARKS = {
  certfr_alert: FRENCH_MARK,
  certfr_notice: FRENCH_MARK,
  cisa: '<path d="M4 4h24v24H4z" fill="#12386b"/><path d="m16 7.5 2.2 5.5 5.9.4-4.5 3.8 1.4 5.8-5-3.2-5 3.2 1.4-5.8-4.5-3.8 5.9-.4z" fill="#fff"/>',
  cve: '<path d="M4 4h24v24H4z" fill="#0e7490"/><g fill="none" stroke="#fff" stroke-width="1.8"><ellipse cx="16" cy="11" rx="6.5" ry="2.6"/><path d="M9.5 11v10c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6V11M9.5 16c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6"/></g>',
};

export function sourceMark(source, size = 40) {
  return trustedMarkup(`<svg class="source-mark" width="${Number(size)}" height="${Number(size)}" viewBox="4 4 24 24" aria-hidden="true">${SOURCE_MARKS[source] || SOURCE_MARKS.cve}</svg>`);
}
