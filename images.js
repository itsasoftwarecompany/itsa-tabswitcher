// Local slides. The list stores the file name. A copy of the file is kept in the extension's own storage.
// Chrome keeps permission to read a picked file only while a live handle to it exists somewhere, and a slide
// has no click to ask again, so the original cannot be read back after a reload or a restart. The copy can.
// These functions are shared by the options page, the slide page, and the service worker.

const IMAGE_PREFIX = 'image:';
const VIDEO_PREFIX = 'video:';
const IMAGE_MAX_BYTES = 30 * 1024 * 1024;
const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
const IMAGE_MIME = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const VIDEO_EXT = ['.mp4', '.mov', '.webm'];
const VIDEO_MIME = ['video/mp4', 'video/quicktime', 'video/webm'];
const VIDEO_MAX_BYTES = 400 * 1024 * 1024;
const VIDEO_MAX_SECONDS = 60;
const VIDEO_SECONDS_SLACK = 0.5; // a clip cut at 1:00 often reads a hair over
const VIDEO_MAX_LONG_SIDE = 3840; // 4K, either way up
const VIDEO_MAX_SHORT_SIDE = 2160;
const VIDEO_READ_MS = 15000;

// The same steps Chrome's own zoom menu uses. 100 is Chrome's zoom for the site, so it is not stored.
const ZOOM_STEPS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
const ZOOM_FACTORS = { 50: 0.5, 67: 2 / 3, 75: 0.75, 80: 0.8, 90: 0.9, 100: 1, 110: 1.1, 125: 1.25, 150: 1.5, 175: 1.75, 200: 2, 250: 2.5, 300: 3 };

function cleanZoom(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value)) {
    const n = Math.round(Number(raw));
    if (!ZOOM_FACTORS[n] || n === 100) continue;
    try {
      const u = new URL(key);
      if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.origin + u.pathname !== key) continue;
    } catch {
      continue;
    }
    out[key] = n;
  }
  return out;
}

// Off by default. A setup saved before the checkbox existed has no flag, so any stored zoom turns it on.
function zoomSwitchOn(flag, zoom) {
  if (flag === true) return true;
  if (flag === false) return false;
  return Object.keys(cleanZoom(zoom)).length > 0;
}

// The space behind a picture or video, and the gaps Flip and Cube leave on any tab.
// Six across, four rows: neutrals, then the darker shades, then the muted ones. Black is the default.
const IMAGE_BG = [
  { id: 'black', hex: '#000000', name: 'Black' },
  { id: 'charcoal', hex: '#2b2b2b', name: 'Charcoal' },
  { id: 'dark_gray', hex: '#4a4a4a', name: 'Dark gray' },
  { id: 'gray', hex: '#8a8a8a', name: 'Gray' },
  { id: 'light_gray', hex: '#d0d0d0', name: 'Light gray' },
  { id: 'white', hex: '#ffffff', name: 'White' },
  { id: 'navy', hex: '#1b2a4a', name: 'Navy' },
  { id: 'dark_blue', hex: '#1e4d7b', name: 'Dark blue' },
  { id: 'teal', hex: '#1a5c5a', name: 'Teal' },
  { id: 'forest', hex: '#1e4d32', name: 'Forest green' },
  { id: 'olive', hex: '#5c5a2e', name: 'Olive' },
  { id: 'brown', hex: '#6b4423', name: 'Brown' },
  { id: 'red', hex: '#a32020', name: 'Red' },
  { id: 'maroon', hex: '#6b2430', name: 'Maroon' },
  { id: 'plum', hex: '#4a2c4a', name: 'Plum' },
  { id: 'sky', hex: '#8eb4d4', name: 'Sky blue' },
  { id: 'mint', hex: '#9dcec4', name: 'Mint' },
  { id: 'sage', hex: '#a3b59a', name: 'Sage' },
  { id: 'sand', hex: '#d4c4a8', name: 'Sand' },
  { id: 'cream', hex: '#f3ead7', name: 'Cream' },
  { id: 'peach', hex: '#e8c4b0', name: 'Peach' },
  { id: 'rose', hex: '#e0b4b8', name: 'Rose' },
  { id: 'lavender', hex: '#c4b8d4', name: 'Lavender' },
  { id: 'steel', hex: '#7a94ab', name: 'Steel blue' },
];
const IMAGE_BG_DEFAULT = '#000000';

// Six hex digits, with or without the leading #. Anything else is empty.
function imageHex(value) {
  if (typeof value !== 'string') return '';
  let hex = value.trim().toLowerCase();
  if (/^[0-9a-f]{6}$/.test(hex)) hex = '#' + hex;
  return /^#[0-9a-f]{6}$/.test(hex) ? hex : '';
}

// A saved color, including a custom one, or the older white-background checkbox. Anything else is black.
function imageBackdrop(value, whiteImageBg) {
  const hex = imageHex(value);
  if (hex) return hex;
  return whiteImageBg === true ? '#ffffff' : IMAGE_BG_DEFAULT;
}

function imageBgMessage(key, fallback) {
  try {
    const text = chrome.i18n.getMessage(key);
    if (text) return text;
  } catch {
    // English below, when this file is read outside the extension.
  }
  return fallback;
}

function imageBgName(id) {
  const color = IMAGE_BG.find((item) => item.id === id);
  try {
    const text = chrome.i18n.getMessage('bg_' + id);
    if (text) return text;
  } catch {
    // English names below, when this file is read outside the extension.
  }
  return color ? color.name : id;
}

// The button shows the current color. The menu is four rows of six, then one custom color. Choosing one calls onChange(hex, customHex).
function mountImageBg(root, onChange) {
  const button = root.querySelector('.bgpick-btn');
  const chip = root.querySelector('.bgpick-swatch');
  const menu = root.querySelector('.bgpick-menu');
  const label = root.querySelector('[data-i18n="imageBg"]');
  if (label) menu.setAttribute('aria-label', label.textContent.trim());
  const code = document.createElement('span');
  code.className = 'bgpick-code';
  code.hidden = true;
  if (label) label.after(code);
  const grid = document.createElement('div');
  grid.className = 'bgpick-grid';
  menu.append(grid);
  let current = IMAGE_BG_DEFAULT;
  let remembered = '';
  const choices = IMAGE_BG.map((color) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'bgpick-choice';
    el.dataset.hex = color.hex;
    el.style.background = color.hex;
    el.setAttribute('role', 'option');
    el.setAttribute('aria-label', imageBgName(color.id));
    el.setAttribute('aria-selected', 'false');
    grid.append(el);
    return el;
  });
  const rule = document.createElement('div');
  rule.className = 'bgpick-rule';
  const custom = document.createElement('div');
  custom.className = 'bgpick-custom';
  const native = document.createElement('input');
  native.type = 'color';
  native.className = 'bgpick-native';
  native.value = '#808080';
  const hexInput = document.createElement('input');
  hexInput.type = 'text';
  hexInput.className = 'bgpick-hex';
  hexInput.id = root.id + 'Hex';
  hexInput.spellcheck = false;
  hexInput.autocomplete = 'off';
  hexInput.maxLength = 7;
  const customLabel = document.createElement('label');
  customLabel.htmlFor = hexInput.id;
  customLabel.textContent = imageBgMessage('bgCustom', 'Custom');
  const err = document.createElement('p');
  err.className = 'bgpick-err';
  err.hidden = true;
  err.textContent = imageBgMessage('bgCustomInvalid', 'Enter a color like #3a7d8c.');
  custom.append(native, customLabel, hexInput);
  menu.append(rule, custom, err);
  native.setAttribute('aria-label', imageBgMessage('bgCustom', 'Custom'));
  hexInput.setAttribute('aria-label', imageBgMessage('bgCustomCode', 'Custom color code'));
  const tip = document.createElement('div');
  tip.className = 'bgpick-tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  root.append(tip);
  const showTip = (el) => {
    tip.textContent = el.getAttribute('aria-label');
    tip.hidden = false;
    const swatch = el.getBoundingClientRect();
    const host = root.getBoundingClientRect();
    const menuBox = menu.getBoundingClientRect();
    const bounds = document.body.getBoundingClientRect();
    let center = swatch.left - host.left + swatch.width / 2;
    const below = menu.style.top === 'auto' && menuBox.top - bounds.top < 28;
    tip.style.transform = below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)';
    tip.style.left = `${center}px`;
    tip.style.top = below ? `${menuBox.bottom - host.top + 4}px` : `${menuBox.top - host.top - 4}px`;
    const tipBox = tip.getBoundingClientRect();
    const overflowLeft = bounds.left + 8 - tipBox.left;
    const overflowRight = tipBox.right - (bounds.right - 8);
    if (overflowLeft > 0) center += overflowLeft;
    else if (overflowRight > 0) center -= overflowRight;
    tip.style.left = `${center}px`;
  };
  const hideTip = () => { tip.hidden = true; };
  const customWord = () => imageBgMessage('bgCustom', 'Custom');
  const customTip = () => (remembered ? `${customWord()} ${remembered}` : customWord());
  const paint = () => {
    chip.style.background = current;
    const color = IMAGE_BG.find((item) => item.hex === current);
    const name = color ? imageBgName(color.id) : current;
    code.hidden = Boolean(color);
    code.textContent = color ? '' : current;
    button.setAttribute('aria-label', label ? `${label.textContent}, ${name}` : name);
    for (const el of choices) el.setAttribute('aria-selected', el.dataset.hex === current ? 'true' : 'false');
    custom.classList.toggle('is-on', !color);
    native.setAttribute('aria-label', customTip());
    if (remembered) {
      native.value = remembered;
      if (document.activeElement !== hexInput) hexInput.value = remembered;
    } else if (document.activeElement !== hexInput) {
      hexInput.value = '';
      native.value = '#808080';
    }
  };
  const useCustom = (hex) => {
    const next = imageHex(hex);
    if (!next) {
      hexInput.setAttribute('aria-invalid', 'true');
      err.hidden = false;
      return;
    }
    hexInput.removeAttribute('aria-invalid');
    err.hidden = true;
    remembered = next;
    hexInput.value = next;
    native.value = next;
    const changed = next !== current;
    current = next;
    paint();
    if (changed) onChange(current, remembered);
  };
  const close = () => {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    hideTip();
  };
  const place = () => {
    menu.style.top = 'calc(100% + 4px)';
    menu.style.bottom = 'auto';
    const box = menu.getBoundingClientRect();
    const limit = Math.min(document.documentElement.clientHeight, document.body.clientHeight);
    if (box.bottom > limit - 4 && button.getBoundingClientRect().top > box.height + 8) {
      menu.style.top = 'auto';
      menu.style.bottom = 'calc(100% + 4px)';
    }
  };
  const open = () => {
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    place();
    const selected = choices.find((el) => el.dataset.hex === current);
    (selected || (custom.classList.contains('is-on') ? hexInput : choices[0])).focus();
  };
  button.addEventListener('click', () => (menu.hidden ? open() : close()));
  menu.addEventListener('pointerover', (event) => {
    const el = event.target.closest('.bgpick-choice');
    if (el) showTip(el);
  });
  menu.addEventListener('pointerleave', hideTip);
  menu.addEventListener('focusin', (event) => {
    const el = event.target.closest('.bgpick-choice');
    if (el) showTip(el);
  });
  menu.addEventListener('focusout', (event) => {
    if (!menu.contains(event.relatedTarget)) hideTip();
  });
  menu.addEventListener('click', (event) => {
    const el = event.target.closest('.bgpick-choice');
    if (!el) return;
    const next = el.dataset.hex;
    const changed = next !== current;
    current = next;
    paint();
    close();
    button.focus();
    if (changed) onChange(current);
  });
  native.addEventListener('input', () => useCustom(native.value));
  native.addEventListener('pointerenter', () => {
    native.setAttribute('aria-label', customTip());
    showTip(native);
  });
  native.addEventListener('focus', () => {
    native.setAttribute('aria-label', customTip());
    showTip(native);
  });
  hexInput.addEventListener('input', () => {
    hexInput.removeAttribute('aria-invalid');
    err.hidden = true;
  });
  hexInput.addEventListener('change', () => useCustom(hexInput.value));
  menu.addEventListener('keydown', (event) => {
    const i = choices.indexOf(document.activeElement);
    if (i < 0) return;
    let next = i;
    if (event.key === 'ArrowRight') next = (i + 1) % choices.length;
    else if (event.key === 'ArrowLeft') next = (i - 1 + choices.length) % choices.length;
    else if (event.key === 'ArrowDown') next = Math.min(choices.length - 1, i + 6);
    else if (event.key === 'ArrowUp') next = Math.max(0, i - 6);
    else if (event.key === 'Escape') {
      event.preventDefault();
      close();
      button.focus();
      return;
    } else return;
    event.preventDefault();
    choices[next].focus();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!root.contains(event.target)) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      close();
      button.focus();
    }
  });
  paint();
  return {
    set(value, whiteImageBg, customHex) {
      current = imageBackdrop(value, whiteImageBg);
      const saved = imageHex(customHex);
      if (saved) remembered = saved;
      else if (customHex === '') remembered = '';
      if (!IMAGE_BG.some((color) => color.hex === current)) remembered = current;
      paint();
    },
    get() {
      return current;
    },
    custom() {
      return remembered;
    },
  };
}

// A single file name. No folders, no ".." .
function imageName(value) {
  if (typeof value !== 'string') return null;
  let text = value.trim();
  if (text.startsWith(IMAGE_PREFIX)) text = text.slice(IMAGE_PREFIX.length).trim();
  if (!text || text.length > 200) return null;
  if (/[\\/]/.test(text) || text === '.' || text === '..' || text.includes(':')) return null;
  const lower = text.toLowerCase();
  if (!IMAGE_EXT.some((ext) => lower.endsWith(ext))) return null;
  return text;
}

function imageKey(value) {
  const name = imageName(value);
  return name ? IMAGE_PREFIX + name : null;
}

function isImageKey(key) {
  return typeof key === 'string' && imageName(key) !== null;
}

// A video name, same file-name rules as a picture. A video slide shows its first frame; playback is not built yet.
function videoName(value) {
  if (typeof value !== 'string') return null;
  let text = value.trim();
  if (text.startsWith(VIDEO_PREFIX)) text = text.slice(VIDEO_PREFIX.length).trim();
  if (!text || text.length > 200) return null;
  if (/[\\/]/.test(text) || text === '.' || text === '..' || text.includes(':')) return null;
  const lower = text.toLowerCase();
  if (!VIDEO_EXT.some((ext) => lower.endsWith(ext))) return null;
  return text;
}

function videoKey(value) {
  const name = videoName(value);
  return name ? VIDEO_PREFIX + name : null;
}

function isVideoKey(key) {
  return typeof key === 'string' && videoName(key) !== null;
}

// A picture or a video. Both stay on this computer and open on the slide page.
function localKey(value) {
  return imageKey(value) || videoKey(value);
}

function isLocalKey(key) {
  return isImageKey(key) || isVideoKey(key);
}

function slideUrl(key) {
  const name = imageName(key) || videoName(key);
  if (!name) return null;
  return chrome.runtime.getURL('slide.html') + '#' + encodeURIComponent(name);
}

// The playlist key for a tab. A slide tab carries its file name in the hash. Anything else is left to tabKey.
function listedKey(url) {
  if (typeof url !== 'string') return null;
  let slide = '';
  try {
    slide = chrome.runtime.getURL('slide.html');
  } catch {
    return null;
  }
  if (url.split('#')[0] !== slide) return typeof tabKey === 'function' ? tabKey(url) : null;
  const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  try {
    return localKey(decodeURIComponent(hash));
  } catch {
    return null;
  }
}

function imageText(key, english) {
  try {
    return chrome.i18n.getMessage(key) || english;
  } catch {
    return english;
  }
}

function imageProblem(file) {
  if (!file) return imageText('chooseImage', 'Choose an image file.');
  const name = String(file.name || '').toLowerCase();
  if (!IMAGE_EXT.some((ext) => name.endsWith(ext))) return imageText('imageType', 'Use a JPEG, PNG, GIF, or WebP image.');
  if (file.type && !IMAGE_MIME.includes(file.type)) return imageText('imageType', 'Use a JPEG, PNG, GIF, or WebP image.');
  if (!file.size) return imageText('fileEmpty', 'That file is empty.');
  if (file.size > IMAGE_MAX_BYTES) return imageText('imageTooBig', 'That image is over 30 MB.');
  return '';
}

// What can be told from the file alone: name, type, empty, size. Length, shape, and playability need readVideo.
function videoProblem(file) {
  if (!file) return imageText('chooseImage', 'Choose an image file.');
  const name = String(file.name || '').toLowerCase();
  const english = 'Use a JPEG, PNG, GIF, or WebP image, or an MP4, MOV, or WebM video.';
  if (!VIDEO_EXT.some((ext) => name.endsWith(ext))) return imageText('mediaType', english);
  if (file.type && !VIDEO_MIME.includes(file.type)) return imageText('mediaType', english);
  if (!file.size) return imageText('fileEmpty', 'That file is empty.');
  if (file.size > VIDEO_MAX_BYTES) return imageText('videoTooBig', 'That video is over 400 MB.');
  return '';
}

// Opens the clip in a hidden video, only far enough to learn its length and shape and to see that Chrome can show a frame.
// Resolves { seconds } (the length rounded up, never more than the one-minute limit) or { problem }.
function readVideo(file) {
  return new Promise((resolve) => {
    const cannot = imageText('videoCantPlay', "Chrome can't play that video. Save it as an MP4 and try again.");
    const url = URL.createObjectURL(file);
    const probe = document.createElement('video');
    probe.muted = true;
    probe.preload = 'auto';
    let seconds = 0;
    let done = false;
    let timer = 0;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      probe.removeAttribute('src');
      probe.load();
      URL.revokeObjectURL(url);
      resolve(result);
    };
    timer = setTimeout(() => finish({ problem: cannot }), VIDEO_READ_MS);
    probe.addEventListener('error', () => finish({ problem: cannot }));
    probe.addEventListener('loadedmetadata', () => {
      const length = probe.duration;
      const wide = probe.videoWidth;
      const high = probe.videoHeight;
      if (!wide || !high || !Number.isFinite(length) || length <= 0) return finish({ problem: cannot });
      if (length > VIDEO_MAX_SECONDS + VIDEO_SECONDS_SLACK) {
        return finish({ problem: imageText('videoTooLong', 'That video is longer than 1 minute.') });
      }
      if (Math.max(wide, high) > VIDEO_MAX_LONG_SIDE || Math.min(wide, high) > VIDEO_MAX_SHORT_SIDE) {
        return finish({ problem: imageText('videoTooLarge', 'That video is larger than 4K.') });
      }
      seconds = Math.min(VIDEO_MAX_SECONDS, Math.max(1, Math.ceil(length)));
    });
    probe.addEventListener('loadeddata', () => {
      if (seconds) finish({ seconds });
    });
    probe.src = url;
  });
}

// The copies live in the origin private file system, one file per list key. Nothing outside the extension can
// see them, and removing the extension deletes them. The original is never changed.
function copyName(key) {
  return encodeURIComponent(key);
}

async function mediaDir() {
  return navigator.storage.getDirectory();
}

// Write the copy. Chrome writes to a scratch file and swaps it in when the stream closes, so a copy that
// fails part way leaves the earlier copy, if there was one, as it was.
async function saveMediaFile(key, file) {
  const dir = await mediaDir();
  const handle = await dir.getFileHandle(copyName(key), { create: true });
  const writable = await handle.createWritable();
  await file.stream().pipeTo(writable);
}

// The copy, or null when there is none on this computer.
async function loadMediaFile(key) {
  const dir = await mediaDir();
  let handle = null;
  try {
    handle = await dir.getFileHandle(copyName(key));
  } catch (e) {
    if (e && e.name === 'NotFoundError') return null;
    throw e;
  }
  return handle.getFile();
}

// Picture and video keys in `keys` whose copy is not on this computer. A preset keeps the file name
// either way. The caller decides what to tell the user, and switching skips these until the file is added again.
async function missingMediaKeys(keys) {
  const missing = [];
  for (const key of Array.isArray(keys) ? keys : []) {
    if (!isLocalKey(key)) continue;
    let file = null;
    try {
      file = await loadMediaFile(key);
    } catch {
      file = null;
    }
    if (!file) missing.push(key);
  }
  return missing;
}

// Drop every copy that no list and no preset names any more.
async function pruneMediaFiles(keep) {
  const dir = await mediaDir();
  const wanted = new Set(keep.map(copyName));
  const stale = [];
  for await (const name of dir.keys()) if (!wanted.has(name)) stale.push(name);
  await Promise.all(stale.map((name) => dir.removeEntry(name).catch(() => {})));
}

// Version 3 dropped the file handles that earlier versions kept here. The copies replaced them.
function imageDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('itsa-tab-switcher', 3);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
      else if (event.oldVersion < 3) req.transaction.objectStore('handles').clear();
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// A video's length is kept on this computer next to its copy. It is the most seconds the row may be set to.
async function saveVideoLength(key, seconds) {
  const db = await imageDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('handles', 'readwrite');
    tx.objectStore('handles').put(seconds, 'length:' + key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function loadVideoLength(key) {
  const db = await imageDb();
  const value = await new Promise((resolve, reject) => {
    const tx = db.transaction('handles', 'readonly');
    const req = tx.objectStore('handles').get('length:' + key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  const seconds = Math.round(Number(value));
  return Number.isFinite(seconds) && seconds >= 1 && seconds <= VIDEO_MAX_SECONDS ? seconds : 0;
}

// One picker for pictures and videos. Any mix can be chosen at once.
async function chooseMedia(multiple = true) {
  return showOpenFilePicker({
    multiple: multiple !== false,
    excludeAcceptAllOption: true,
    id: 'itsa-tab-switcher-images',
    types: [{
      description: 'Pictures and videos',
      accept: {
        'image/jpeg': ['.jpg', '.jpeg'],
        'image/png': ['.png'],
        'image/gif': ['.gif'],
        'image/webp': ['.webp'],
        'video/mp4': ['.mp4'],
        'video/quicktime': ['.mov'],
        'video/webm': ['.webm'],
      },
    }],
  });
}
