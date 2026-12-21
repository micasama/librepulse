// download.js - hands a file made in the page to the browser.
// micasama - GPL-3.0-or-later

export function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const downloadJson = (value, name) => download(new Blob([JSON.stringify(value, null, 1)], { type: 'application/json' }), name);
