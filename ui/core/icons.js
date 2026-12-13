// icons.js - the interface's own line icons (static, written here: no outside resource is ever loaded).
// micasama - GPL-3.0-or-later

import { trustedMarkup } from './html.js';

const PATHS = {
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  map: '<circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M7.5 6h9M6.3 8.2l4.4 7.6M17.7 8.2l-4.4 7.6"/>',
  wifi: '<path d="M2 9a15 15 0 0 1 20 0"/><path d="M5 12.5a10 10 0 0 1 14 0"/><path d="M8.5 16a5 5 0 0 1 7 0"/><path d="M12 19.5h.01"/>',
  vlan: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="10" cy="18" r="1.6"/>',
  network: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><path d="M6.5 10v4.5h11V14M17.5 10V6.5H10"/>',
  traffic: '<path d="M3 17l5-6 4 4 8-9"/><path d="M15 6h5v5"/>',
  status: '<circle cx="12" cy="12" r="9.5"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>',
  tv: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8M12 17v4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  switch: '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 12h.01M9 12h.01M12 12h.01M15 12h.01M18 12h.01"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
};

export function icon(name, size = 16) {
  const paths = PATHS[name] || PATHS.status;
  return trustedMarkup(`<svg class="icon" width="${Number(size)}" height="${Number(size)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`);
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

// Entity icons of the configuration (free text): a few known names, otherwise a generic building.
const ENTITY_SYMBOLS = { datacenter: '🗄', offices: '🏢', bureaux: '🏢', antenne: '📡', school: '🏫', site: '📍', home: '🏠' };

export function entitySymbol(name) {
  const key = String(name || '').toLowerCase().replace(/^i_/, '');
  return ENTITY_SYMBOLS[key] || '🏢';
}
