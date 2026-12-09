// Itsa Tab Switcher service worker. Contract: chrome.storage.local {running, intervalSec, windowId, transition}.
const WATCHDOG = 'tab-rotator-watchdog';
const DEFAULTS = {
  running: false,
  intervalSec: 10,
  transition: 'none',
  transitionSec: 2,
  keepAwake: false,
  fullscreenOnStart: false,
  startOnStartup: false,
  reloadOnLeave: false,
  hideCursor: false,
  imageBg: '#000000',
  randomPool: null,
  perTabTimes: false,
  tabTimes: {},
  tabMuted: {},
  tabZoom: {},
  zoomPerPage: false,
  playlist: null,
  hoursOn: false,
  hoursStart: '08:00',
  hoursEnd: '18:00',
  hoursDays: [1, 2, 3, 4, 5],
  hoursMode: 'basic',
  hoursWeek: null,
  muteAudio: false,
  resistMouse: false,
};
const HOURS_ALARM = 'tab-rotator-hours';
const HOURS_APPLIED = 'hoursApplied'; // session: 'closed' while every tab in the window is black
const HOURS_FADE_OUT_MS = 2500;
const HOURS_FADE_IN_MS = 1500;
const MAINT_MS = 60000; // how long the page stays visible after the last mouse or key input, outside the hours
const MAINT_UNTIL = 'maintenanceUntil';
const HOURS_RELOAD_MS = 10000; // cap on waiting for tabs to reload when the hours begin
const POOL_VERSION = 8;
const POOL_ADDS = {
  2: ['diamonds', 'squares'],
  3: ['push-left', 'slide-left'],
  4: ['push-right', 'slide-right'],
  5: ['cube', 'flip'],
  6: ['fall', 'peel', 'stagger'],
  7: ['door', 'slide-up'],
  8: ['pinch-whirl', 'push-up', 'zoom-in'],
};
const POOL_DROPS = {
  7: ['peel', 'stagger'],
};
const EFFECTS = ['barn-doors', 'blinds', 'blur-fade', 'clock', 'cube', 'diamonds', 'dissolve', 'door', 'fade-black', 'fade-white', 'fall', 'flip', 'iris', 'pinch-whirl', 'push-left', 'push-right', 'push-up', 'shutters', 'slide-left', 'slide-right', 'slide-up', 'slow-zoom', 'split', 'squares', 'swipe-down', 'swipe-left', 'swipe-right', 'swipe-up', 'zoom-in', 'zoom-out'];
const MODES = new Set(['none', 'random', ...EFFECTS]);

const FAILED_PAGES = 'failedPages'; // session: tabs whose page did not load, as { tabId: { tries, next } }
const RETRY_MS = [30000, 60000, 120000, 300000]; // wait before the first retry, then before each one after; the last wait repeats
const RETRY_SETTLE_MS = 400; // after a retry finishes loading, let Chrome record whether it worked

const PAUSE_MS = 3000;
const EFFECT_BAG = 'effectBag';
const PAUSE_UNTIL = 'pauseUntil';
const PAUSE_WIN = 'pauseWindowId';
const PAUSE_PINNED = 'pausePinned'; // session: the Pause button is holding the page until Play

let timer = null;
let armedInterval = 0; // intervalSec the current timer loop was armed with
let generation = 0; // bumped whenever the timer is cancelled, so a late tick cannot switch tabs
let missingSlides = new Set(); // picture and video keys whose copy is not on this computer; switching skips them
let priming = false; // visiting tabs to take their pictures; a switch waits until that is done
let switching = false; // a switch is in progress; opening a missing saved page waits until it finishes
let recovering = false; // a check of the pages that did not load is running
let recheck = false; // another check was asked for while that one ran
let pauseTimer = null;
let pauseGen = 0;
let pauseWindowId = null;
let pausePinned = false; // the Pause button is holding this page until Play
const RESIST_EVENTS = 4; // Resist mouse input: this many movements
const RESIST_WINDOW_MS = 2000; // within this long
let mouseBurst = [];
let mouseQuietUntil = 0; // pointer events caused by a switch are not the user reaching for the mouse

async function getState() {
  const s = await chrome.storage.local.get([...Object.keys(DEFAULTS), 'windowId']);
  const n = Math.round(Number(s.intervalSec));
  const hoursStart = cleanClock(s.hoursStart, DEFAULTS.hoursStart);
  const hoursEnd = cleanClock(s.hoursEnd, DEFAULTS.hoursEnd);
  const hoursDays = cleanDays(s.hoursDays);
  return {
    running: s.running === true,
    intervalSec: Number.isFinite(n) ? Math.min(3600, Math.max(1, n)) : DEFAULTS.intervalSec,
    windowId: s.windowId,
    transition: MODES.has(s.transition) ? s.transition : 'none',
    transitionSec: clampTransitionSec(s.transitionSec),
    keepAwake: s.keepAwake === true,
    fullscreenOnStart: s.fullscreenOnStart === true,
    startOnStartup: s.startOnStartup === true,
    reloadOnLeave: s.reloadOnLeave === true,
    hideCursor: s.hideCursor === true,
    randomPool: poolFrom(s.randomPool),
    perTabTimes: s.perTabTimes === true,
    tabTimes: cleanTimes(s.tabTimes),
    tabMuted: cleanMuted(s.tabMuted),
    tabZoom: cleanZoom(s.tabZoom),
    zoomPerPage: zoomSwitchOn(s.zoomPerPage, s.tabZoom),
    playlist: cleanPlaylist(s.playlist),
    hoursOn: s.hoursOn === true,
    hoursStart,
    hoursEnd,
    hoursDays,
    hoursWeek: s.hoursMode === 'advanced' && Array.isArray(s.hoursWeek)
      ? cleanWeek(s.hoursWeek, hoursStart, hoursEnd, hoursDays)
      : cleanWeek(null, hoursStart, hoursEnd, hoursDays),
    muteAudio: s.muteAudio === true,
    resistMouse: s.resistMouse === true,
  };
}

function cleanClock(value, fallback) {
  const m = /^(\d{2}):(\d{2})$/.exec(typeof value === 'string' ? value : '');
  return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? value : fallback;
}

function cleanDays(value) {
  const days = Array.isArray(value) ? [...new Set(value.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
  return days.length ? days : DEFAULTS.hoursDays.slice();
}

const clockMinutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

// Advanced hours: one entry per weekday (0 is Sunday) with its own switch and times.
// Anything missing or damaged takes the saved start, end, and days, and one day stays on.
function cleanWeek(value, start, end, days) {
  const seed = (d) => ({ on: days.includes(d), start, end });
  if (!Array.isArray(value)) return Array.from({ length: 7 }, (_, d) => seed(d));
  const week = Array.from({ length: 7 }, (_, d) => {
    const item = value[d];
    if (!item || typeof item !== 'object') return seed(d);
    return { on: item.on === true, start: cleanClock(item.start, start), end: cleanClock(item.end, end) };
  });
  return week.some((day) => day.on) ? week : Array.from({ length: 7 }, (_, d) => seed(d));
}

// The seven daily windows. A schedule saved before per-day hours is read as those times on its checked days.
function weekOf(s) {
  return s.hoursWeek;
}

// Is the schedule open at this moment? A day stands on its own. Both times at 00:00 mean that whole calendar day.
// An end of 00:00 with a later start means midnight at the end of that day, so 08:00 to 00:00 runs until midnight and stops there.
// Any other end earlier than the start is not a window. Past midnight is the next day's own start at 00:00.
// With hours off, the schedule is always open.
function dayOpen(day, now) {
  if (!day.on) return false;
  const start = clockMinutes(day.start);
  const end = clockMinutes(day.end);
  if (start === 0 && end === 0) return true;
  if (end === 0) return now >= start;
  return start < end && now >= start && now < end;
}

function isOpenAt(date, s) {
  if (!s.hoursOn) return true;
  return dayOpen(weekOf(s)[date.getDay()], date.getHours() * 60 + date.getMinutes());
}

const hoursClosedNow = (s) => s.hoursOn && !isOpenAt(new Date(), s);

// The next moment the schedule flips between open and closed, or null when it never does.
// Every start and end in the week is a candidate, plus midnight, where an all-day window begins and ends.
function nextHoursChange(from, s) {
  const open = isOpenAt(from, s);
  const times = new Set(['00:00']);
  for (const day of weekOf(s)) {
    times.add(day.start);
    times.add(day.end);
  }
  const marks = [];
  for (let day = 0; day <= 8; day += 1) {
    for (const hhmm of times) {
      const at = new Date(from.getFullYear(), from.getMonth(), from.getDate() + day, Number(hhmm.slice(0, 2)), Number(hhmm.slice(3, 5)), 0, 0);
      if (at > from) marks.push(at);
    }
  }
  marks.sort((a, b) => a - b);
  return marks.find((at) => isOpenAt(at, s) !== open) || null;
}

async function hoursApplied() {
  const saved = await chrome.storage.session.get(HOURS_APPLIED).catch(() => ({}));
  const value = saved[HOURS_APPLIED];
  return value === 'closed' || value === 'awake' ? value : 'open';
}

const setHoursApplied = (value) => chrome.storage.session.set({ [HOURS_APPLIED]: value }).catch(() => {});

function clampTransitionSec(value) {
  const n = Math.round(Number(value) * 2) / 2;
  return Number.isFinite(n) ? Math.min(10, Math.max(1, n)) : 2;
}

function poolFrom(value) {
  if (!Array.isArray(value)) return EFFECTS.slice();
  const picked = [...new Set(value.filter((id) => EFFECTS.includes(id)))];
  if (!picked.length) return EFFECTS.slice();
  return picked;
}

// Runs once per update. Each pool version adds its effects to a saved pool; the user's other choices stay as they were.
async function migratePool() {
  const s = await chrome.storage.local.get({ randomPool: null, poolVersion: 0 });
  const from = Number.isFinite(Number(s.poolVersion)) ? Number(s.poolVersion) : 0;
  if (from >= POOL_VERSION) return;
  const next = Array.isArray(s.randomPool) && s.randomPool.length ? [...s.randomPool] : EFFECTS.slice();
  for (let step = from + 1; step <= POOL_VERSION; step += 1) {
    for (const id of POOL_ADDS[step] || []) if (!next.includes(id)) next.push(id);
    for (const id of POOL_DROPS[step] || []) {
      const at = next.indexOf(id);
      if (at >= 0) next.splice(at, 1);
    }
  }
  const kept = next.filter((id) => EFFECTS.includes(id));
  await chrome.storage.local.set({ randomPool: kept.length ? kept : EFFECTS.slice(), poolVersion: POOL_VERSION });
}

importScripts('images.js');

// Per-tab times are keyed by address without the query string, so a dashboard's time range does not split it.
function tabKey(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin + u.pathname;
  } catch {
    return null;
  }
}

function cleanMuted(value) {
  const out = {};
  if (!value || typeof value !== 'object') return out;
  for (const [key, on] of Object.entries(value)) if (key && on === true) out[key] = true;
  return out;
}

// Zoom one web tab to the percent saved for its address. Per-tab, so two pages on one site can differ,
// and so Chrome's saved zoom for that site is left alone. A reload clears it, so every reload puts it back.
async function applyTabZoom(tab, state) {
  const s = state || (await getState());
  if (!s.zoomPerPage || !s.running || !tab || tab.windowId !== s.windowId || !isWeb(tab) || !chrome.tabs.setZoom) return;
  const key = listedKey(tab.url);
  const percent = key && s.tabZoom[key];
  if (!percent) return;
  await chrome.tabs.setZoomSettings(tab.id, { mode: 'automatic', scope: 'per-tab' }).catch(() => {});
  await chrome.tabs.setZoom(tab.id, ZOOM_FACTORS[percent]).catch(() => {});
}

async function applyZooms(state) {
  if (!state || !state.running || typeof state.windowId !== 'number') return;
  const all = await chrome.tabs.query({ windowId: state.windowId }).catch(() => null);
  if (!all) return;
  for (const tab of rotationTabs(all, state.playlist)) await applyTabZoom(tab, state);
}

async function applyLoadedZoom(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) await applyTabZoom(tab);
}

// Stop, or clearing a row, puts the tab back. Only a tab this extension isolated is touched.
async function clearTabZoom(tab) {
  if (!tab || !chrome.tabs.getZoomSettings) return;
  const settings = await chrome.tabs.getZoomSettings(tab.id).catch(() => null);
  if (!settings || settings.scope !== 'per-tab') return;
  await chrome.tabs.setZoom(tab.id, 0).catch(() => {});
  await chrome.tabs.setZoomSettings(tab.id, { mode: 'automatic', scope: 'per-origin' }).catch(() => {});
}

async function releaseZooms(state) {
  if (!state || typeof state.windowId !== 'number') return;
  const tabs = await chrome.tabs.query({ windowId: state.windowId }).catch(() => null);
  if (!tabs) return;
  for (const tab of tabs) {
    const key = listedKey(tab && tab.url);
    if (!key || !state.tabZoom[key]) continue;
    await clearTabZoom(tab);
  }
}

function cleanTimes(value) {
  const out = {};
  if (!value || typeof value !== 'object') return out;
  for (const [key, sec] of Object.entries(value)) {
    const n = Math.round(Number(sec));
    if (key && Number.isFinite(n) && n >= 1 && n <= 3600) out[key] = n;
  }
  return out;
}

// null means the user has not chosen a list, so every tab in the window is in the rotation.
// An array is that list, in order. Each entry is an address without its query string.
function playlistKey(item) {
  if (item && typeof item === 'object' && typeof item.image === 'string') return imageKey(item.image);
  if (item && typeof item === 'object' && typeof item.video === 'string') return videoKey(item.video);
  if (typeof item === 'string' && item.startsWith(IMAGE_PREFIX)) return imageKey(item);
  if (typeof item === 'string' && item.startsWith(VIDEO_PREFIX)) return videoKey(item);
  return tabKey(item);
}

const MAX_LIST = 60;

function cleanPlaylist(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const item of value) {
    if (out.length >= MAX_LIST) break;
    const key = playlistKey(item);
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

// The playlist key for a tab that is open or still navigating to its address.
function tabListKey(tab) {
  if (!tab) return null;
  return listedKey(tab.url) || listedKey(tab.pendingUrl);
}

// Advanced options, the help page, and the preview are this extension's own pages. A picture or video slide is not.
// Those pages never take a turn, so Advanced options can stay open while the screen runs.
function isOwnPage(tab) {
  const url = (tab && (tab.url || tab.pendingUrl)) || '';
  if (!url.startsWith('chrome-extension:')) return false;
  try {
    return new URL(url).pathname !== '/slide.html';
  } catch {
    return true;
  }
}

// Look up the copies for the saved list and for any slide already open. A missing copy is skipped, not retried:
// reloading the slide will not bring the file back.
async function refreshMissingSlides(playlist, tabs) {
  const keys = [];
  const add = (key) => {
    if (isLocalKey(key) && !keys.includes(key)) keys.push(key);
  };
  if (Array.isArray(playlist)) for (const key of playlist) add(key);
  for (const tab of tabs || []) add(tabListKey(tab));
  try {
    missingSlides = new Set(await missingMediaKeys(keys));
  } catch {
    missingSlides = new Set();
  }
}

function slideGone(tab) {
  const key = tabListKey(tab);
  return !!(key && missingSlides.has(key));
}

// The slide on screen has no file. Move to the next page that can be shown before its error sentence is drawn.
// True when this did move. False when the slide stays, which is when it is the only page that can be shown.
async function stepOffGoneSlide(windowId) {
  if (switching || priming || typeof windowId !== 'number') return false;
  let all = [];
  try {
    all = await chrome.tabs.query({ windowId });
  } catch {
    return false;
  }
  const state = await getState();
  if (!state.running || state.windowId !== windowId) return false;
  await refreshMissingSlides(state.playlist, all);
  const current = all.find((tab) => tab.active);
  if (!current || !slideGone(current)) return false;
  const tabs = rotationTabs(all, state.playlist);
  if (tabs.length < 2) return false;
  const next = await chooseNext(tabs, current, 1, async (tab) => slideGone(tab) || (await pageFailed(tab)));
  if (!next || next.id === current.id || slideGone(next)) return false;
  await chrome.tabs.update(next.id, { active: true }).catch(() => {});
  return true;
}

// The pages switching moves through. With no saved list, that is the first 60 tabs, in tab order.
function rotationTabs(tabs, playlist) {
  const sorted = tabs.slice().sort((a, b) => a.index - b.index).filter((tab) => !isOwnPage(tab));
  if (playlist === null) return sorted.slice(0, MAX_LIST);
  const used = new Set();
  const out = [];
  for (const key of playlist) {
    const tab = sorted.find((item) => !used.has(item.id) && tabListKey(item) === key);
    if (!tab) continue;
    used.add(tab.id);
    out.push(tab);
  }
  return out;
}

// True when the last navigation in the tab ended in an error: no network, a name that does not resolve, a refused connection.
// A page the server did answer, even with an error such as 503, is a loaded page and keeps its turn.
async function pageFailed(tab) {
  if (!tab || typeof tab.id !== 'number') return false;
  try {
    const frame = await chrome.webNavigation.getFrame({ tabId: tab.id, frameId: 0 });
    return !!(frame && frame.errorOccurred === true);
  } catch {
    return false;
  }
}

// The tab to show after `current`, going `offset` places at a time. A page that did not load is passed over while another can be shown.
// With none to move to, the page that is up stays (null). When every page failed, they take turns as usual.
// `failed` is passed in so the order can be checked without Chrome.
async function chooseNext(tabs, current, offset, failed = pageFailed) {
  const n = tabs.length;
  const pos = tabs.indexOf(current);
  if (pos < 0) {
    for (const tab of tabs) if (!(await failed(tab))) return tab;
    return tabs[0];
  }
  for (let step = 1; step < n; step += 1) {
    const tab = tabs[(((pos + offset * step) % n) + n) % n];
    if (!(await failed(tab))) return tab;
  }
  return (await failed(current)) ? tabs[(((pos + offset) % n) + n) % n] : null;
}

// Show a tab that has no picture yet, photograph it, and come back to the page that was up.
// A switch can animate onto it only after that picture exists. Two tries per tab, so a page Chrome
// cannot photograph does not flash again on every switch.
const shotTries = new Map();
let lastShotAt = 0;

async function photographTabs(windowId, ids, returnToId) {
  const pending = ids.filter((id) => (shotTries.get(id) || 0) < 2);
  if (!pending.length || priming) return null;
  priming = true;
  mouseQuietUntil = Math.max(mouseQuietUntil, Date.now() + (PRIME_LOAD_MS + CAPTURE_GAP_MS) * pending.length + 1000);
  let lastImage = null;
  try {
    for (const id of pending) {
      shotTries.set(id, (shotTries.get(id) || 0) + 1);
      if (!(await getState()).running) return lastImage;
      await chrome.tabs.update(id, { active: true }).catch(() => {});
      await waitUntilLoaded(id, PRIME_LOAD_MS);
      await applyTabZoom(await chrome.tabs.get(id).catch(() => null));
      const remain = CAPTURE_GAP_MS - (Date.now() - lastShotAt);
      if (remain > 0) await sleep(remain);
      const tab = await chrome.tabs.get(id).catch(() => null);
      if (!tab || !isShown(tab)) continue;
      await ensurePageScript(id);
      await ask(id, { type: 'status', text: '' }, 500, false);
      const image = await capture(windowId);
      lastShotAt = Date.now();
      const [shown] = await chrome.tabs.query({ windowId, active: true });
      if (!(image && shown && shown.id === id)) continue;
      if (await storeShot(id, image, originOf(shown.url))) {
        shotTries.set(id, 2);
        lastImage = image;
      }
    }
    return lastImage;
  } finally {
    if (typeof returnToId === 'number') {
      await chrome.tabs.update(returnToId, { active: true }).catch(() => {});
      await sleep(200);
    }
    priming = false;
  }
}

// Open any saved page that is not already open. Skipped while the screen is black or up for maintenance.
// Calls line up with a close, so a page the user just closed is not opened again.
let ensureChain = Promise.resolve();
function ensurePlaylist() {
  const run = ensureChain.then(() => restoreMissingPages());
  ensureChain = run.catch((e) => console.error('tab-rotator restore pages failed', e));
  return run;
}

async function restoreMissingPages() {
  while (switching) await sleep(200);
  await waitForCloses();
  const state = await getState();
  if (!state.running || state.playlist === null || !state.playlist.length || typeof state.windowId !== 'number') return;
  if (hoursClosedNow(state) || (await hoursApplied()) === 'awake') return;
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ windowId: state.windowId });
  } catch {
    return;
  }
  const open = new Set(tabs.map(tabListKey).filter(Boolean));
  const [active] = tabs.filter((tab) => tab.active);
  const created = [];
  for (const key of state.playlist) {
    await waitForCloses();
    if (open.has(key) || justClosed(state.windowId, key)) continue;
    // The list may have dropped this page while an earlier open was still running.
    const latest = await getState();
    if (!latest.running || latest.windowId !== state.windowId || !Array.isArray(latest.playlist) || !latest.playlist.includes(key)) continue;
    if (justClosed(latest.windowId, key)) continue;
    const url = isLocalKey(key) ? slideUrl(key) : key;
    const tab = await chrome.tabs.create({ windowId: state.windowId, url, active: false }).catch(() => null);
    if (!tab) continue;
    open.add(key);
    created.push(tab.id);
  }
  // Start photographs every tab itself. Here, only a tab opened while already running needs a picture.
  if (created.length && state.transition !== 'none' && !priming) await photographTabs(state.windowId, created, active && active.id);
}

// The wait before the next switch: the time set for the tab that is now active, or the default.
async function delayFor(windowId, state) {
  const s = state || (await getState());
  if (s.playlist === null && !s.perTabTimes) return s.intervalSec;
  let active = null;
  try {
    [active] = await chrome.tabs.query({ windowId, active: true });
  } catch {
    return s.intervalSec;
  }
  const key = active ? listedKey(active.url) : null;
  const sec = key ? s.tabTimes[key] : undefined;
  return Number.isInteger(sec) ? sec : s.intervalSec;
}

// Hide the pointer only while switching, in a fullscreen window.
async function syncCursor(windowId) {
  if (typeof windowId !== 'number') return;
  const state = await getState();
  let tabs = [];
  let fullscreen = false;
  try {
    const win = await chrome.windows.get(windowId);
    fullscreen = win.state === 'fullscreen';
    tabs = await chrome.tabs.query({ windowId });
  } catch {
    return;
  }
  const paused = pauseWindowId === windowId;
  const hidden = state.running && state.hideCursor && state.windowId === windowId && fullscreen && !paused;
  await Promise.all(tabs.map((tab) => chrome.tabs.sendMessage(tab.id, { type: 'cursor', hidden, resist: state.resistMouse }).catch(() => {})));
}

// Keep the display awake while switching runs, including while the screen is black for the hours.
// The display is never allowed to sleep on its own, so a lit panel shows black until the hours begin.
async function applyWake() {
  const s = await getState();
  if (s.running && s.keepAwake) chrome.power.requestKeepAwake('display');
  else chrome.power.releaseKeepAwake();
}

// While switching, mute the whole window or the rows marked muted. Stopping gives back only the tabs this extension muted.
// A tab the user muted themselves is never touched.
const mutedByUs = (tab) => !!(tab.mutedInfo && tab.mutedInfo.muted && tab.mutedInfo.reason === 'extension' && tab.mutedInfo.extensionId === chrome.runtime.id);

async function applyMute(state) {
  const blanket = state.running && state.muteAudio && typeof state.windowId === 'number';
  if (blanket) {
    const tabs = await chrome.tabs.query({ windowId: state.windowId }).catch(() => []);
    await Promise.all(tabs.filter((tab) => !(tab.mutedInfo && tab.mutedInfo.muted)).map((tab) => chrome.tabs.update(tab.id, { muted: true }).catch(() => {})));
    return;
  }
  const tabs = await chrome.tabs.query({}).catch(() => []);
  await Promise.all(tabs.filter(mutedByUs).map((tab) => chrome.tabs.update(tab.id, { muted: false }).catch(() => {})));
  if (!state.running || typeof state.windowId !== 'number') return;
  const inWindow = await chrome.tabs.query({ windowId: state.windowId }).catch(() => []);
  const chosenMute = state.tabMuted || {};
  const chosen = inWindow.filter((tab) => {
    const key = tabListKey(tab);
    return key && chosenMute[key] && !(tab.mutedInfo && tab.mutedInfo.muted);
  });
  await Promise.all(chosen.map((tab) => chrome.tabs.update(tab.id, { muted: true }).catch(() => {})));
}

// A tab opened, or one that starts playing, between watchdog passes is muted at once.
async function muteIfNeeded(tab) {
  if (!tab || (tab.mutedInfo && tab.mutedInfo.muted)) return;
  const s = await getState();
  const key = tabListKey(tab);
  if (s.running && tab.windowId === s.windowId && (s.muteAudio || (key && s.tabMuted && s.tabMuted[key]))) await chrome.tabs.update(tab.id, { muted: true }).catch(() => {});
}

// Random works in rounds. Each checked effect may play up to MAX_PER_ROUND times in a round.
// A round ends once every checked effect has played at least once, and the next round starts fresh.
// An effect that just played is skipped when another choice exists. A checked box joins the current round
// with no plays yet, and an unchecked box drops out. Counts live in session storage so a suspended worker keeps its place.
const MAX_PER_ROUND = 2;

async function pickEffect(pool) {
  const saved = (await chrome.storage.session.get(EFFECT_BAG))[EFFECT_BAG] || {};
  const counts = {};
  for (const id of pool) {
    const n = saved.counts && saved.counts[id];
    if (Number.isFinite(n) && n > 0) counts[id] = n;
  }
  let last = pool.includes(saved.last) ? saved.last : null;
  if (pool.every((id) => counts[id] >= 1)) {
    for (const id of Object.keys(counts)) delete counts[id];
  }
  const open = pool.filter((id) => (counts[id] || 0) < MAX_PER_ROUND);
  let choices = open.filter((id) => id !== last);
  if (!choices.length) choices = open;
  const effect = choices[Math.floor(Math.random() * choices.length)];
  counts[effect] = (counts[effect] || 0) + 1;
  last = effect;
  await chrome.storage.session.set({ [EFFECT_BAG]: { counts, last } }).catch(() => {});
  return effect;
}

async function resolveEffect(mode, pool) {
  if (mode !== 'random') return EFFECTS.includes(mode) ? mode : 'none';
  return pickEffect(poolFrom(pool));
}

function disarm() {
  clearTimeout(timer);
  timer = null;
  armedInterval = 0;
  generation += 1;
}

function pausedLabel() {
  return chrome.i18n.getMessage('paused') || 'Paused';
}

function cancelPause() {
  const windowId = pauseWindowId;
  pauseGen += 1;
  clearTimeout(pauseTimer);
  pauseTimer = null;
  pauseWindowId = null;
  pausePinned = false;
  chrome.storage.session.remove([PAUSE_UNTIL, PAUSE_WIN, PAUSE_PINNED]).catch(() => {});
  if (typeof windowId === 'number') setStatus(windowId, '').catch(() => {});
}

function holdPause(windowId) {
  pausePinned = false;
  pauseGen += 1;
  const gen = pauseGen;
  pauseWindowId = windowId;
  clearTimeout(pauseTimer);
  pauseTimer = setTimeout(() => releasePause(gen), PAUSE_MS);
  chrome.storage.session.set({ [PAUSE_UNTIL]: Date.now() + PAUSE_MS, [PAUSE_WIN]: windowId, [PAUSE_PINNED]: false }).catch(() => {});
  disarm();
  setStatus(windowId, pausedLabel(), true, false).catch(() => {});
}

// The Pause button. The page stays up until Play, with no countdown.
async function pinPause(windowId) {
  pauseGen += 1;
  pauseWindowId = windowId;
  pausePinned = true;
  clearTimeout(pauseTimer);
  pauseTimer = null;
  disarm();
  await chrome.storage.session.set({ [PAUSE_PINNED]: true, [PAUSE_WIN]: windowId }).catch(() => {});
  await chrome.storage.session.remove(PAUSE_UNTIL).catch(() => {});
  await setStatus(windowId, pausedLabel(), true, true);
  await syncCursor(windowId);
}

async function releasePause(gen) {
  if (gen !== pauseGen) return;
  pauseTimer = null;
  pausePinned = false;
  const windowId = pauseWindowId;
  pauseWindowId = null;
  await chrome.storage.session.remove([PAUSE_UNTIL, PAUSE_WIN, PAUSE_PINNED]).catch(() => {});
  if (gen !== pauseGen) return;
  const s = await getState();
  if (s.running && s.windowId === windowId && !timer) schedule(s.intervalSec, s.windowId, await delayFor(s.windowId, s));
  await setStatus(windowId, '');
  await syncCursor(windowId);
}

// True while input has paused rotation, so the watchdog does not start it again early.
async function pauseIsHeld(windowId) {
  if (pauseWindowId === windowId && (pauseTimer || pausePinned)) return true;
  const saved = await chrome.storage.session.get([PAUSE_UNTIL, PAUSE_WIN, PAUSE_PINNED]);
  if (saved[PAUSE_WIN] !== windowId) return false;
  if (saved[PAUSE_PINNED] === true) {
    pauseGen += 1;
    pauseWindowId = windowId;
    pausePinned = true;
    clearTimeout(pauseTimer);
    pauseTimer = null;
    setStatus(windowId, pausedLabel(), true, true).catch(() => {});
    return true;
  }
  const until = saved[PAUSE_UNTIL];
  if (typeof until !== 'number') return false;
  const remain = until - Date.now();
  if (remain <= 0) {
    await chrome.storage.session.remove([PAUSE_UNTIL, PAUSE_WIN, PAUSE_PINNED]).catch(() => {});
    await setStatus(windowId, '');
    return false;
  }
  pauseGen += 1;
  const gen = pauseGen;
  pauseWindowId = windowId;
  pausePinned = false;
  clearTimeout(pauseTimer);
  pauseTimer = setTimeout(() => releasePause(gen), remain);
  setStatus(windowId, pausedLabel(), true, false).catch(() => {});
  return true;
}

// Previous, next, pause, and play from the buttons on the paused page.
async function onTransport(tab, action) {
  if (!tab || !['prev', 'next', 'hold', 'play'].includes(action)) return;
  const s = await getState();
  if (!s.running || tab.windowId !== s.windowId || hoursClosedNow(s)) return;
  if (!(await pauseIsHeld(s.windowId))) return;
  if (action === 'hold') return pinPause(s.windowId);
  if (action === 'play') {
    // The user may have left fullscreen while paused. With Fullscreen on start on, Play puts the window back.
    if (s.fullscreenOnStart) await restoreFullscreen(s.windowId);
    pauseGen += 1;
    return releasePause(pauseGen);
  }
  const gen = generation;
  try {
    // A cut. The buttons stay up, and the page being shown already has them, so they do not blink.
    await switchBy(s.windowId, action === 'next' ? 1 : -1, gen, true);
  } finally {
    if (pauseWindowId === s.windowId && (pausePinned || pauseTimer)) await setStatus(s.windowId, pausedLabel(), true, pausePinned);
  }
}

async function stop() {
  cancelPause();
  disarm();
  await chrome.storage.local.set({ running: false }).catch(() => {});
}

const isWeb = (tab) => /^https?:/.test((tab && tab.url) || '');
const isShown = (tab) => isWeb(tab) || isLocalKey(listedKey(tab && tab.url));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const CAPTURE_GAP_MS = 600; // Chrome allows about two visible-tab captures per second
const PRIME_LOAD_MS = 5000; // give up on a tab that has not finished loading

// Selecting a restored tab is what starts it loading. Wait until that tab fires its load event.
function waitUntilLoaded(tabId, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    function onUpdated(id, info) {
      if (id === tabId && info.status === 'complete') finish();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.get(tabId).then((tab) => {
      if (tab && tab.status === 'complete') finish();
    }).catch(finish);
  });
}

// A page that never answers must not hold the rotation. The switch becomes a cut instead.
function withTimeout(promise, ms, fallback) {
  let timer;
  const limit = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise.catch(() => fallback), limit]).finally(() => clearTimeout(timer));
}

function ask(tabId, message, ms, fallback) {
  return withTimeout(chrome.tabs.sendMessage(tabId, message, { frameId: 0 }), ms, fallback);
}

async function setStatus(windowId, text, controls = false, pinned = false) {
  if (typeof windowId !== 'number') return;
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ windowId });
  } catch {
    return;
  }
  const show = controls === true && !!text;
  const message = { type: 'status', text, controls: show, pinned: pinned === true && show };
  await Promise.all(tabs.filter(isShown).map((tab) => ask(tab.id, message, 500, false)));
}

async function capture(windowId) {
  try {
    const image = await chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 55 });
    return image && image.length <= 6000000 ? image : null;
  } catch {
    return null;
  }
}

// Tabs opened before the extension loaded or reloaded do not have the page script yet.
async function ensurePageScript(tabId) {
  const present = await ask(tabId, { type: 'ping' }, 1000, false);
  if (present === true) return true;
  if (!(await hasSiteAccess())) return false;
  await withTimeout(
    chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['content.js'] }),
    3000,
    null,
  );
  return (await ask(tabId, { type: 'ping' }, 1000, false)) === true;
}

async function ensurePageScripts(windowId) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({ windowId });
  } catch {
    return;
  }
  await Promise.all(tabs.filter(isShown).map((tab) => ensurePageScript(tab.id)));
}

// Each tab keeps its own latest picture in its page script, so it survives the service worker being suspended.
async function storeShot(tabId, image, origin) {
  if (!origin) return false;
  if (!(await ensurePageScript(tabId))) return false;
  return (await ask(tabId, { type: 'shot-store', image, origin }, 2000, false)) === true;
}

function originOf(url) {
  try {
    const u = new URL(url);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'chrome-extension:') return u.origin;
    return null;
  } catch {
    return null;
  }
}

async function getShot(tabId) {
  const image = await ask(tabId, { type: 'shot-get' }, 1000, null);
  return typeof image === 'string' ? image : null;
}

// With a transition, reloading is required: the tab just left is hidden while still showing the transition's last frame,
// and Chrome keeps that frame and shows it for an instant when the tab returns. A reload discards it.
// It also gives the page a full cycle to load before it comes around again.
async function reloadInBackground(tabId, image, origin) {
  await reloadAndWait(tabId);
  if (image) await storeShot(tabId, image, origin);
}

async function enterFullscreen(windowId) {
  await chrome.windows.update(windowId, { state: 'fullscreen' }).catch(() => {});
  for (let i = 0; i < 20; i += 1) {
    const win = await chrome.windows.get(windowId).catch(() => null);
    if (!win || win.state === 'fullscreen') break;
    await sleep(100);
  }
  await sleep(800); // let the fullscreen animation settle before taking pictures
}

// Used by Play. A window that is already fullscreen is left alone, so Play does not wait for nothing.
async function restoreFullscreen(windowId) {
  const win = await chrome.windows.get(windowId).catch(() => null);
  if (!win || win.state === 'fullscreen') return;
  await enterFullscreen(windowId);
}

// Visit each tab once, ending on the tab Start was pressed on, so every tab has a picture before the first switch.
// A slide whose file is gone is not visited. When Start was on that slide, the pass ends on the first page that can be shown.
async function primeShots(windowId) {
  const state = await getState();
  const all = await chrome.tabs.query({ windowId });
  await refreshMissingSlides(state.playlist, all);
  // The first pass does not show a slide whose file is gone. The run ends on a page that can be shown.
  const tabs = rotationTabs(all, state.playlist).filter((tab) => !slideGone(tab));
  const active = all.find((tab) => tab.active);
  const start = Math.max(0, tabs.indexOf(active));
  if (tabs.length < 2) return;
  const order = [...tabs.slice(start + 1), ...tabs.slice(0, start + 1)];
  await setStatus(windowId, chrome.i18n.getMessage('working') || 'Working...');
  let lastCapture = 0;
  try {
    for (const tab of order) {
      if (!(await getState()).running) return;
      const last = tab === order[order.length - 1];
      if (!isShown(tab) && !last) continue;
      await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
      if (isShown(tab)) {
        await waitUntilLoaded(tab.id, PRIME_LOAD_MS);
        await applyTabZoom(await chrome.tabs.get(tab.id).catch(() => tab));
      }
      const remain = CAPTURE_GAP_MS - (Date.now() - lastCapture);
      if (remain > 0) await sleep(remain);
      if (!isShown(tab)) continue;
      await ask(tab.id, { type: 'status', text: '' }, 500, false);
      const image = await capture(windowId);
      lastCapture = Date.now();
      // Someone may have clicked another tab during the wait. Never store one tab's picture in another.
      const [shown] = await chrome.tabs.query({ windowId, active: true });
      if (image && shown && shown.id === tab.id) await storeShot(tab.id, image, originOf(shown.url));
    }
  } finally {
    await setStatus(windowId, '');
  }
}

async function begin() {
  const s = await getState();
  if (!s.running || typeof s.windowId !== 'number') return safeSync(true);
  // Outside the hours there is nothing to show. The first pictures are taken when the hours begin.
  if (hoursClosedNow(s)) return safeSync(true);
  await stepOffGoneSlide(s.windowId);
  priming = true;
  try {
    await ensurePlaylist(s);
    if (s.fullscreenOnStart) await enterFullscreen(s.windowId);
    if (s.transition !== 'none') {
      await ensurePageScripts(s.windowId);
      await primeShots(s.windowId);
    }
  } catch (e) {
    console.error('tab-rotator start failed', e);
  } finally {
    priming = false;
  }
  return safeSync(true);
}

function reloadAndWait(tabId) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      applyLoadedZoom(tabId).then(resolve, resolve);
    };
    const timeout = setTimeout(finish, 15000);
    function onUpdated(id, info) {
      if (id === tabId && info.status === 'complete') finish();
    }
    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.reload(tabId).catch(finish);
  });
}

function isVideoTab(tab) {
  return isVideoKey(listedKey(tab && tab.url));
}

// A video starts when its visit does, which is when the timer is armed for the tab now showing.
// A tab that is already playing ignores this, so re-arming the timer never restarts a clip.
// The slide page puts the video back on its first frame by itself when the tab is hidden or Stop is pressed.
async function startVideo(windowId) {
  let tab = null;
  try {
    [tab] = await chrome.tabs.query({ windowId, active: true });
  } catch {
    return;
  }
  if (!tab || !isVideoTab(tab)) return;
  await ask(tab.id, { type: 'video-play' }, 1500, false);
}

async function restVideos(tabs) {
  await Promise.all(tabs.filter(isVideoTab).map((tab) => ask(tab.id, { type: 'video-rest' }, 800, false)));
}

// The timer always advances one tab.
// The transition plays on the tab being left, which is still on screen, so nothing paints late.
async function switchBy(windowId, offset, gen, cut = false) {
  if (gen !== generation || priming) return;
  switching = true;
  try {
    await switchNow(windowId, offset, gen, cut);
  } finally {
    switching = false;
  }
}

async function switchNow(windowId, offset, gen, cut = false) {
  if (gen !== generation) return;
  const state = await getState();
  if (hoursClosedNow(state)) return;
  const all = await chrome.tabs.query({ windowId }); // rejects if the window is gone
  await refreshMissingSlides(state.playlist, all);
  const tabs = rotationTabs(all, state.playlist);
  if (tabs.length < 2) return;
  const current = all.find((t) => t.active);
  if (!current) return;
  // A slide whose file is gone is passed over, the same as a page that did not load. It is not retried.
  const next = await chooseNext(tabs, current, offset, async (tab) => (await pageFailed(tab)) || slideGone(tab));
  if (!next) return; // every other page failed to load, so this one stays up
  if (gen !== generation) return;
  const effect = cut ? 'none' : await resolveEffect(state.transition, state.randomPool);
  if (gen !== generation) return;
  // There is nothing to animate away from on a page that never loaded. It is a cut, and the page is reloaded below.
  const leavingFailed = (await pageFailed(current)) || slideGone(current);
  if (cut && isShown(next)) {
    // Paint the buttons on the page about to be shown, before it is visible, so they do not blink on.
    await ensurePageScript(next.id);
    await ask(next.id, { type: 'status', text: pausedLabel(), controls: true, pinned: pausePinned === true }, 500, false);
  }
  let image = null;
  let played = false;
  if (effect !== 'none' && isShown(current) && !leavingFailed) {
    // A tab opened to replace a closed one has no picture yet. Take one, then come back and animate.
    let incoming = isShown(next) || tabListKey(next) ? await getShot(next.id) : null;
    if (!incoming && (isShown(next) || tabListKey(next))) {
      incoming = await photographTabs(windowId, [next.id], current.id);
      const remain = CAPTURE_GAP_MS - (Date.now() - lastShotAt);
      if (remain > 0) await sleep(remain);
    }
    if (gen !== generation) return;
    await sleep(40);
    if (gen !== generation) return;
    image = await capture(windowId);
    if (gen !== generation) return;
    if (image && incoming) {
      const ms = state.transitionSec * 1000;
      mouseQuietUntil = Math.max(mouseQuietUntil, Date.now() + ms + 700);
      await ask(next.id, { type: 'arrival-hold' }, 1500, false);
      if (gen !== generation) return;
      played = (await ask(
        current.id,
        { type: 'transition-run', effect, from: image, to: incoming, duration: ms },
        ms + 2500,
        false,
      )) === true;
      if (!played) chrome.tabs.sendMessage(current.id, { type: 'transition-clear' }, { frameId: 0 }).catch(() => {});
      if (!(await getState()).running) {
        chrome.tabs.sendMessage(current.id, { type: 'transition-clear' }, { frameId: 0 }).catch(() => {});
        chrome.tabs.sendMessage(next.id, { type: 'arrival-clear' }, { frameId: 0 }).catch(() => {});
        return;
      }
    }
  }
  await chrome.tabs.update(next.id, { active: true });
  mouseQuietUntil = Math.max(mouseQuietUntil, Date.now() + 500);
  if (played) chrome.tabs.sendMessage(current.id, { type: 'transition-clear' }, { frameId: 0 }).catch(() => {});
  await syncCursor(windowId);
  if (!isShown(current)) return;
  const origin = originOf(current.url);
  // A video reloads after a transition for the same reason a page does: Chrome would otherwise keep the
  // transition's last frame and flash it when the tab returns. The picture put back is the first frame already
  // stored, not the capture just taken, which shows the clip part way through. With None there is no frame to
  // flash, so a video is left as it is. Its page also puts it back on the first frame when the tab is hidden.
  if (isVideoTab(current)) {
    if (!cut && state.transition !== 'none') {
      getShot(current.id)
        .then((first) => reloadInBackground(current.id, first, origin))
        .catch(() => {});
    }
    return;
  }
  if (!cut && state.transition !== 'none') {
    reloadInBackground(current.id, image, origin).catch(() => {});
  } else if (state.reloadOnLeave) {
    reloadAndWait(current.id).catch(() => {});
  } else if (image) {
    storeShot(current.id, image, origin).catch(() => {});
  }
}

function schedule(intervalSec, windowId, delaySec = intervalSec) {
  clearTimeout(timer);
  timer = null;
  const gen = generation + 1;
  generation = gen;
  armedInterval = intervalSec;
  startVideo(windowId).catch(() => {});
  timer = setTimeout(async () => {
    if (gen !== generation) return;
    timer = null;
    try {
      await switchBy(windowId, 1, gen);
    } catch {
      // Window closed -> stop; a tab closed mid-switch is transient -> keep going.
      const gone = await chrome.windows.get(windowId).then(() => false, () => true);
      if (gone) return stop();
    }
    if (gen !== generation) return;
    // Only continue if still running with the same settings (state may have changed during tick).
    const s = await getState();
    if (hoursClosedNow(s)) {
      safeSync(false); // the hours ended during the tick; cover the screen instead of switching again
    } else if (s.running && s.windowId === windowId && s.intervalSec === intervalSec && !timer) {
      schedule(intervalSec, windowId, await delayFor(windowId, s));
    }
  }, delaySec * 1000);
}

async function saveFailed(found) {
  const saved = (await chrome.storage.session.get(FAILED_PAGES).catch(() => ({})))[FAILED_PAGES] || {};
  if (JSON.stringify(saved) !== JSON.stringify(found)) await chrome.storage.session.set({ [FAILED_PAGES]: found }).catch(() => {});
}

// When the page on screen did not load and another one did, move on within a second, not after the full time.
async function leaveFailedPage(state, tabs, found) {
  const active = tabs.find((tab) => tab.active);
  if (!active || !found[active.id]) return;
  if (!tabs.some((tab) => !found[tab.id])) return; // every page failed; they keep taking turns
  if (!timer || switching || priming || (await pauseIsHeld(state.windowId))) return;
  disarm();
  schedule(state.intervalSec, state.windowId, 1);
}

// Pages that did not load are passed over, and each one is tried again: after 30 seconds, then 1, 2, and 5 minutes, and every 5 minutes after that.
// A page that loads goes back into its turn. `retry` false only looks. `now` makes every wait over, for when the network comes back.
async function checkPages(retry, now = false) {
  if (recovering) {
    recheck = true;
    return;
  }
  recovering = true;
  try {
    const s = await getState();
    if (!s.running || typeof s.windowId !== 'number') {
      await saveFailed({});
      return;
    }
    if (priming || hoursClosedNow(s)) return;
    const all = await chrome.tabs.query({ windowId: s.windowId }).catch(() => null);
    if (!all) return;
    const tabs = rotationTabs(all, s.playlist);
    const saved = (await chrome.storage.session.get(FAILED_PAGES).catch(() => ({})))[FAILED_PAGES] || {};
    const flags = await Promise.all(tabs.map(pageFailed));
    const found = {};
    tabs.forEach((tab, i) => {
      if (flags[i]) found[tab.id] = saved[tab.id] || { tries: 0, next: Date.now() + RETRY_MS[0] };
    });
    await saveFailed(found);
    await leaveFailedPage(s, tabs, found);
    if (!retry) return;
    for (const tab of tabs) {
      const rec = found[tab.id];
      if (!rec || (!now && rec.next > Date.now())) continue;
      if (priming || !(await getState()).running) break;
      rec.tries += 1;
      // Right after the network comes back, a page that still fails is tried again soon, not after the long wait.
      rec.next = Date.now() + (now ? RETRY_MS[0] : RETRY_MS[Math.min(rec.tries, RETRY_MS.length - 1)]);
      await saveFailed(found);
      await reloadAndWait(tab.id);
      await sleep(RETRY_SETTLE_MS);
      if (!(await pageFailed(tab))) {
        delete found[tab.id];
        shotTries.delete(tab.id); // it has no picture now; the first switch to it takes one
        await saveFailed(found);
      }
    }
  } finally {
    recovering = false;
    if (recheck) {
      recheck = false;
      setTimeout(() => checkPages(false).catch((e) => console.error('tab-rotator page check failed', e)), 0);
    }
  }
}

// A web tab that can be covered. When the visible tab is not one (a new tab page, for example),
// move to the first web tab so the black cover is what the screen shows.
async function coverTabs(windowId) {
  const tabs = (await chrome.tabs.query({ windowId })).sort((a, b) => a.index - b.index);
  const web = tabs.filter(isShown);
  let active = tabs.find((t) => t.active) || null;
  if (web.length && !isShown(active)) {
    await chrome.tabs.update(web[0].id, { active: true }).catch(() => {});
    active = web[0];
  }
  return { web, activeId: active ? active.id : null };
}

async function blackoutTab(tabId, on, fadeMs) {
  const message = { type: 'blackout', on, fadeMs };
  if ((await ask(tabId, message, 1500, false)) === true) return;
  if (!on) return;
  // A tab opened before the extension loaded or reloaded does not have the cover script yet.
  if (!(await hasSiteAccess())) return;
  await withTimeout(chrome.scripting.executeScript({ target: { tabId }, files: ['blackout.js'] }), 3000, null);
  await ask(tabId, message, 1500, false);
}

let hoursBusy = false;
let maintenanceTimer = null;
let maintenanceGen = 0;
let waking = false;

function bumpMaintenance() {
  maintenanceGen += 1;
  const gen = maintenanceGen;
  clearTimeout(maintenanceTimer);
  maintenanceTimer = setTimeout(() => endMaintenance(gen), MAINT_MS);
  chrome.storage.session.set({
    [HOURS_APPLIED]: 'awake',
    [MAINT_UNTIL]: Date.now() + MAINT_MS,
  }).catch(() => {});
}

function cancelMaintenance() {
  maintenanceGen += 1;
  clearTimeout(maintenanceTimer);
  maintenanceTimer = null;
  chrome.storage.session.remove(MAINT_UNTIL).catch(() => {});
}

// True while someone is using the machine outside the hours, so the watchdog does not cover the screen again.
// The deadline is in session storage, so a suspended worker can finish it.
async function maintenanceAwake() {
  const saved = await chrome.storage.session.get([MAINT_UNTIL, HOURS_APPLIED]).catch(() => ({}));
  if (saved[HOURS_APPLIED] !== 'awake') return false;
  const remain = Number(saved[MAINT_UNTIL]) - Date.now();
  if (!Number.isFinite(remain) || remain <= 0) return false;
  if (!maintenanceTimer) {
    maintenanceGen += 1;
    const gen = maintenanceGen;
    maintenanceTimer = setTimeout(() => endMaintenance(gen), remain);
  }
  return true;
}

async function endMaintenance(gen) {
  if (gen !== maintenanceGen) return;
  maintenanceTimer = null;
  const s = await getState();
  if (!s.running || typeof s.windowId !== 'number' || !hoursClosedNow(s)) return;
  await enterClosed(s);
}

// Outside the hours, input brings the page back so the machine can be worked on. Switching stays off.
async function wakeForMaintenance(state) {
  if (hoursBusy) return;
  if (waking || (await hoursApplied()) === 'awake') return bumpMaintenance();
  waking = true;
  bumpMaintenance();
  try {
    const tabs = await chrome.tabs.query({ windowId: state.windowId }).catch(() => []);
    await Promise.all(tabs.filter(isShown).map((tab) => blackoutTab(tab.id, false, tab.active ? HOURS_FADE_IN_MS : 0)));
  } finally {
    waking = false;
  }
}

// Outside the hours: stop switching, fade the visible tab to black, keep the rest black.
async function enterClosed(state) {
  const { windowId } = state;
  cancelMaintenance();
  disarm();
  cancelPause();
  await chrome.alarms.create(WATCHDOG, { periodInMinutes: 0.5 });
  await chrome.action.setBadgeBackgroundColor({ color: '#616161' });
  await chrome.action.setBadgeText({ text: 'ZZZ' });
  const wasClosed = (await hoursApplied()) === 'closed';
  hoursBusy = true;
  try {
    const { web, activeId } = await coverTabs(windowId);
    await setHoursApplied('closed'); // pages that load from now on start black
    await Promise.all(web.map((tab) => blackoutTab(tab.id, true, !wasClosed && tab.id === activeId ? HOURS_FADE_OUT_MS : 0)));
    await restVideos(web);
  } finally {
    hoursBusy = false;
  }
}

// The hours begin: reload every tab while it is still black, fade up, then start the same way Start does.
// With reload=false the tabs are not reloaded: hours were turned off or changed, or Stop was pressed.
async function leaveClosed(state, reload) {
  const { windowId } = state;
  const webTabs = async () => (typeof windowId === 'number' ? await chrome.tabs.query({ windowId }).catch(() => []) : []).filter(isShown);
  const fade = state.running;
  hoursBusy = true;
  try {
    if (reload) {
      const tabs = await webTabs();
      await withTimeout(Promise.all(tabs.filter((tab) => !isVideoTab(tab)).map((tab) => reloadAndWait(tab.id))), HOURS_RELOAD_MS, null);
    }
    await setHoursApplied('open');
    const tabs = await webTabs();
    await Promise.all(tabs.map((tab) => blackoutTab(tab.id, false, fade && tab.active ? HOURS_FADE_IN_MS : 0)));
    if (fade) await sleep(HOURS_FADE_IN_MS + 150); // pictures must not be taken through the fade
  } finally {
    hoursBusy = false;
  }
  return begin();
}

// Arm a wake-up for the moment the schedule next opens or closes.
async function armHoursAlarm(state) {
  const at = state.running && state.hoursOn ? nextHoursChange(new Date(), state) : null;
  if (at) await chrome.alarms.create(HOURS_ALARM, { when: at.getTime() });
  else await chrome.alarms.clear(HOURS_ALARM);
}

// Should a page that has just started loading in this tab begin black?
async function blackoutWanted(tab) {
  const s = await getState();
  return s.running && tab.windowId === s.windowId && (await hoursApplied()) === 'closed';
}

// Reconcile timer, badge and watchdog with stored state. force=true restarts the timer.
async function sync(force = false) {
  const state = await getState();
  const { running, intervalSec, windowId } = state;
  if (!running || typeof windowId !== 'number') {
    await releaseZooms(state);
    if (hoursBusy) return;
    cancelPause();
    disarm();
    await chrome.alarms.clear(WATCHDOG);
    await chrome.alarms.clear(HOURS_ALARM);
    await chrome.action.setBadgeText({ text: '' });
    if (running) await chrome.storage.local.set({ running: false }); // invalid windowId
    await applyWake();
    await applyMute(state);
    cancelMaintenance();
    await chrome.storage.session.remove(FAILED_PAGES).catch(() => {});
    // Stopping while the screen is black lifts the cover. That call finishes the stop work again.
    if ((await hoursApplied()) === 'closed') return leaveClosed(state, false);
    if ((await hoursApplied()) === 'awake') await setHoursApplied('open');
    await syncCursor(windowId);
    return;
  }
  await applyWake();
  await applyMute(state);
  if (hoursBusy) return;
  await armHoursAlarm(state);
  if (!priming) {
    if (hoursClosedNow(state)) {
      if (await maintenanceAwake()) return; // someone is using the machine; leave the page up
      return enterClosed(state);
    }
    cancelMaintenance();
    if ((await hoursApplied()) === 'awake') await setHoursApplied('open'); // the hours opened while the page was up
    if ((await hoursApplied()) === 'closed') return leaveClosed(state, state.hoursOn);
  }
  await ensurePlaylist(state);
  await ensurePageScripts(windowId);
  await syncCursor(windowId);
  if (!priming) await applyZooms(state);
  await chrome.action.setBadgeBackgroundColor({ color: '#2e7d32' });
  await chrome.action.setBadgeText({ text: 'ON' });
  await chrome.alarms.create(WATCHDOG, { periodInMinutes: 0.5 });
  checkPages(true).catch((e) => console.error('tab-rotator page check failed', e));
  if (!priming && !switching) await stepOffGoneSlide(windowId);
  if (priming || await pauseIsHeld(windowId)) return;
  if (force || !timer || armedInterval !== intervalSec) {
    disarm();
    schedule(intervalSec, windowId, await delayFor(windowId, state));
  }
}

async function onActivity(tab, kind) {
  if (priming) return;
  if (kind !== 'key' && Date.now() < mouseQuietUntil) return;
  const s = await getState();
  if (!s.running || tab.windowId !== s.windowId) return;
  const closed = hoursClosedNow(s);
  // Once the page is up for maintenance, any further movement keeps it up, the same way a pause gets extended.
  const awake = closed && (await hoursApplied()) === 'awake';
  if (kind === 'mouse' && s.resistMouse && !awake && !(await pauseIsHeld(s.windowId))) {
    // A bump or a brush is one movement. Steady movement is several within the window, during the hours and outside them.
    const now = Date.now();
    mouseBurst = mouseBurst.filter((at) => now - at <= RESIST_WINDOW_MS);
    mouseBurst.push(now);
    if (mouseBurst.length < RESIST_EVENTS) return;
  }
  mouseBurst = [];
  if (closed) return wakeForMaintenance(s); // bring the page back; do not start switching
  // Pause is holding this page until Play. More movement does not start the 3 seconds again.
  if ((await pauseIsHeld(s.windowId)) && pausePinned) {
    await syncCursor(s.windowId);
    return;
  }
  holdPause(s.windowId);
  await syncCursor(s.windowId);
}

// The window Chrome opened. A kiosk has one. On a normal desktop, this is the window that has focus.
async function startupWindow() {
  const last = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  if (last && last.type === 'normal') return last;
  const all = await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => []);
  return all.find((win) => win.type === 'normal') || null;
}

const PRESET_KEYS = ['intervalSec', 'transition', 'transitionSec', 'keepAwake', 'fullscreenOnStart', 'reloadOnLeave', 'hideCursor', 'imageBg', 'imageBgCustom', 'muteAudio', 'resistMouse', 'randomPool', 'hoursOn', 'hoursStart', 'hoursEnd', 'hoursDays', 'hoursMode', 'hoursWeek', 'playlist', 'tabTimes', 'tabMuted', 'tabZoom', 'zoomPerPage', 'perTabTimes'];

// The preset last saved or loaded. Start on browser startup is left as the machine set it.
// A name that no longer matches a preset is cleared. No preset means the current settings stay.
async function applyActivePreset() {
  const stored = await chrome.storage.local.get({ activePreset: '', presets: {} });
  const name = typeof stored.activePreset === 'string' ? stored.activePreset.trim().slice(0, 40) : '';
  if (!name) return;
  const savedPresets = stored.presets && typeof stored.presets === 'object' ? stored.presets : {};
  const preset = savedPresets[name];
  if (!preset || typeof preset !== 'object' || Array.isArray(preset)) {
    await chrome.storage.local.set({ activePreset: '' });
    return;
  }
  const next = { hoursMode: 'advanced' };
  for (const key of PRESET_KEYS) if (Object.prototype.hasOwnProperty.call(preset, key)) next[key] = preset[key];
  if (!Object.prototype.hasOwnProperty.call(preset, 'zoomPerPage') && zoomSwitchOn(undefined, preset.tabZoom)) next.zoomPerPage = true;
  next.imageBg = imageBackdrop(preset.imageBg, preset.whiteImageBg);
  const custom = imageHex(preset.imageBgCustom);
  next.imageBgCustom = custom || (IMAGE_BG.some((color) => color.hex === next.imageBg) ? '' : next.imageBg);
  if (Array.isArray(next.playlist) && next.playlist.some((key) => typeof key === 'string' && !isLocalKey(key))) next.tabTimesConsent = true;
  await chrome.storage.local.set(next);
}

// Same path as the Start button: a new window id, then fullscreen and the first pictures when those options are on.
async function startOnBrowserStartup() {
  const s = await getState();
  if (!s.startOnStartup || !(await hasSiteAccess())) return safeSync(true);
  await applyActivePreset();
  const win = await startupWindow();
  if (!win) return safeSync(true);
  await chrome.storage.local.set({
    running: true,
    windowId: win.id,
    startRequest: Date.now(),
  });
}

const safeSync = (force) => sync(force).catch((e) => console.error('tab-rotator sync failed', e));

// Access to the pages it shows is asked for at runtime: Start asks Chrome for it until it is granted.
// With it, the page scripts are registered here (they are not in the manifest) and transitions can take pictures.
// Without it, switching does not start, and taking it away stops switching.
const ALL_SITES = { origins: ['<all_urls>'] };
const PAGE_MATCHES = ['http://*/*', 'https://*/*'];
const PAGE_SCRIPTS = [
  { id: 'itsa-blackout', matches: PAGE_MATCHES, js: ['blackout.js'], runAt: 'document_start', allFrames: false, persistAcrossSessions: true },
  { id: 'itsa-page', matches: PAGE_MATCHES, js: ['content.js'], runAt: 'document_idle', allFrames: true, persistAcrossSessions: true },
];
const PENDING_START = 'pendingStart';
const PENDING_MS = 5 * 60 * 1000;

const hasSiteAccess = () => chrome.permissions.contains(ALL_SITES).catch(() => false);

let pageScriptsBusy = Promise.resolve();
function syncPageScripts() {
  pageScriptsBusy = pageScriptsBusy.then(async () => {
    const granted = await hasSiteAccess();
    const ids = PAGE_SCRIPTS.map((script) => script.id);
    const have = await chrome.scripting.getRegisteredContentScripts({ ids }).catch(() => []);
    if (have.length) await chrome.scripting.unregisterContentScripts({ ids: have.map((script) => script.id) }).catch(() => {});
    if (granted) await chrome.scripting.registerContentScripts(PAGE_SCRIPTS);
  }).catch((e) => console.error('tab-rotator page scripts failed', e));
  return pageScriptsBusy;
}

// The popup saves its settings here before Chrome asks for access, because the popup can close while Chrome asks.
// Whichever comes first, the answer reaching the popup or Chrome reporting the grant, starts switching once.
// If Chrome's answer is no, the saved settings are dropped and nothing starts.
let pendingBusy = Promise.resolve();
function runPendingStart() {
  pendingBusy = pendingBusy.then(async () => {
    const saved = (await chrome.storage.session.get(PENDING_START).catch(() => ({})))[PENDING_START];
    if (!saved) return;
    await chrome.storage.session.remove(PENDING_START).catch(() => {});
    if (typeof saved.at !== 'number' || Date.now() - saved.at > PENDING_MS) return;
    if (!(await hasSiteAccess())) return;
    const { at, ...settings } = saved;
    await chrome.storage.local.set({ ...settings, running: true, startRequest: Date.now() });
  }).catch((e) => console.error('tab-rotator start failed', e));
  return pendingBusy;
}

chrome.permissions.onAdded.addListener(async () => {
  await syncPageScripts();
  if (await hasSiteAccess()) {
    const s = await getState().catch(() => null);
    if (s && s.running && typeof s.windowId === 'number') await ensurePageScripts(s.windowId).catch(() => {});
  }
  await runPendingStart();
});
chrome.permissions.onRemoved.addListener(async () => {
  await syncPageScripts();
  if (!(await hasSiteAccess())) await chrome.storage.local.set({ running: false }).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'start-pending' || sender.id !== chrome.runtime.id || !String(sender.url || '').startsWith(chrome.runtime.getURL(''))) return;
  runPendingStart().then(() => sendResponse(true), () => sendResponse(false));
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !sender.tab) return;
  if (msg.type === 'slide-gone') {
    stepOffGoneSlide(sender.tab.windowId).then(sendResponse, () => sendResponse(false));
    return true;
  }
  if (msg.type === 'blackout-query') {
    blackoutWanted(sender.tab).then(sendResponse, () => sendResponse(false));
    return true;
  }
  if (msg.type === 'transport') {
    onTransport(sender.tab, msg.action).then(() => sendResponse(true), () => sendResponse(false));
    return true;
  }
  if (msg.type !== 'activity') return;
  onActivity(sender.tab, msg.kind).catch((e) => console.error('tab-rotator activity failed', e));
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.startRequest) {
    getState()
      .then((s) => (s.running ? begin() : null))
      .catch((e) => console.error('tab-rotator start failed', e));
  } else if (changes.running || changes.intervalSec || changes.windowId) {
    safeSync(true);
  }
  if (changes.hoursOn || changes.hoursStart || changes.hoursEnd || changes.hoursDays || changes.hoursMode || changes.hoursWeek || changes.playlist) safeSync(false);
  if (changes.keepAwake) applyWake().catch((e) => console.error('tab-rotator wake failed', e));
  if (changes.muteAudio || changes.tabMuted) safeSync(false);
  if (changes.zoomPerPage) {
    getState()
      .then(async (s) => {
        if (!s.running || typeof s.windowId !== 'number') return;
        if (s.zoomPerPage) await applyZooms(s);
        else await releaseZooms(s);
      })
      .catch((e) => console.error('tab-rotator zoom failed', e));
  }
  if (changes.tabZoom) {
    getState()
      .then(async (s) => {
        if (!s.running || typeof s.windowId !== 'number') return;
        const before = cleanZoom(changes.tabZoom.oldValue);
        const tabs = await chrome.tabs.query({ windowId: s.windowId }).catch(() => []);
        for (const tab of tabs) {
          const key = listedKey(tab.url);
          if (!key) continue;
          if (s.tabZoom[key]) await applyTabZoom(tab, s);
          else if (before[key]) await clearTabZoom(tab);
        }
      })
      .catch((e) => console.error('tab-rotator zoom failed', e));
  }
  if (changes.hideCursor || changes.resistMouse) {
    getState().then((s) => syncCursor(s.windowId)).catch((e) => console.error('tab-rotator cursor failed', e));
  }
});

// Fullscreen on start finishes after the click, and the user can leave fullscreen at any time.
chrome.windows.onBoundsChanged.addListener((win) => {
  getState()
    .then((s) => (s.running && s.windowId === win.id ? syncCursor(win.id) : null))
    .catch(() => {});
});

// tab id to playlist key, so a close can name the page after the tab is gone. Session storage keeps it across a worker restart.
const TAB_KEYS = 'tabKeys';
const tabKeys = new Map();
const closedKeys = new Set(); // window id and key, set the moment a tab closes, until the list write settles
let dropsInFlight = 0;
let keyChain = Promise.resolve();

function enqueueKeys(fn) {
  const run = keyChain.then(fn);
  keyChain = run.catch((e) => console.error('tab-rotator tab key failed', e));
  return run;
}

async function waitForCloses() {
  while (dropsInFlight) await sleep(50);
}

function closedMark(windowId, key) {
  return `${windowId}\n${key}`;
}

function justClosed(windowId, key) {
  return closedKeys.has(closedMark(windowId, key));
}

function rememberTab(tab) {
  if (!tab || typeof tab.id !== 'number') return;
  const key = tabListKey(tab);
  const prev = tabKeys.get(tab.id);
  if (key) tabKeys.set(tab.id, key);
  else tabKeys.delete(tab.id);
  if (key === prev) return;
  enqueueKeys(() => writeTabKey(tab.id, key || ''));
}

function forgetTabId(tabId) {
  enqueueKeys(() => writeTabKey(tabId, ''));
}

async function writeTabKey(tabId, key) {
  const bag = (await chrome.storage.session.get(TAB_KEYS).catch(() => ({})))[TAB_KEYS] || {};
  const id = String(tabId);
  if (key) bag[id] = key;
  else delete bag[id];
  await chrome.storage.session.set({ [TAB_KEYS]: bag }).catch(() => {});
}

async function seedTabKeys() {
  const [tabs, stored] = await Promise.all([
    chrome.tabs.query({}).catch(() => []),
    chrome.storage.session.get(TAB_KEYS).catch(() => ({})),
  ]);
  const bag = { ...(stored[TAB_KEYS] || {}) };
  for (const tab of tabs) {
    const key = tabListKey(tab);
    if (!key) continue;
    tabKeys.set(tab.id, key);
    bag[String(tab.id)] = key;
  }
  await chrome.storage.session.set({ [TAB_KEYS]: bag }).catch(() => {});
}

// The window the saved list follows. Null when that window is gone, so the window where the tab closed counts.
async function playlistWindowId(state) {
  if (typeof state.windowId === 'number') {
    const win = await chrome.windows.get(state.windowId).catch(() => null);
    if (win) return state.windowId;
  }
  return null;
}

// Drop a picture or video copy once no list and no preset still names it. The original file is not touched.
async function pruneUnusedCopies(playlist) {
  const { presets } = await chrome.storage.local.get({ presets: {} });
  const keep = [];
  const add = (item) => {
    const key = playlistKey(item);
    if (isLocalKey(key)) keep.push(key);
  };
  for (const item of playlist) add(item);
  for (const preset of Object.values(presets || {})) {
    const list = preset && Array.isArray(preset.playlist) ? preset.playlist : [];
    for (const item of list) add(item);
  }
  await pruneMediaFiles(keep).catch((e) => console.error('tab-rotator prune failed', e));
}

// Closing the last tab for a saved page takes that page off the list. Another tab with the same address stays.
// Closing the window leaves the list, so the next start can open those pages again.
async function dropClosedTab(tabId, info, known) {
  const bag = (await chrome.storage.session.get(TAB_KEYS).catch(() => ({})))[TAB_KEYS] || {};
  const key = known || bag[String(tabId)] || '';
  delete bag[String(tabId)];
  await chrome.storage.session.set({ [TAB_KEYS]: bag }).catch(() => {});
  const mark = key ? closedMark(info.windowId, key) : '';
  if (mark && !info.isWindowClosing) closedKeys.add(mark);
  const release = () => {
    if (mark) closedKeys.delete(mark);
  };
  if (info.isWindowClosing || !key) {
    release();
    return;
  }
  const state = await getState();
  if (!Array.isArray(state.playlist) || !state.playlist.includes(key)) {
    release();
    return;
  }
  const pinned = await playlistWindowId(state);
  if (pinned !== null && pinned !== info.windowId) {
    release();
    return;
  }
  const still = await chrome.tabs.query({ windowId: info.windowId }).catch(() => null);
  if (!still || still.some((tab) => tabListKey(tab) === key)) {
    release();
    return;
  }
  const fresh = await getState();
  if (!Array.isArray(fresh.playlist) || !fresh.playlist.includes(key)) {
    release();
    return;
  }
  const playlist = fresh.playlist.filter((item) => item !== key);
  const saved = await chrome.storage.local.get({ tabTimes: {}, tabMuted: {}, tabZoom: {} });
  const tabTimes = saved.tabTimes && typeof saved.tabTimes === 'object' ? { ...saved.tabTimes } : {};
  const tabMuted = saved.tabMuted && typeof saved.tabMuted === 'object' ? { ...saved.tabMuted } : {};
  const tabZoom = saved.tabZoom && typeof saved.tabZoom === 'object' ? { ...saved.tabZoom } : {};
  delete tabTimes[key];
  delete tabMuted[key];
  delete tabZoom[key];
  await chrome.storage.local.set({ playlist, tabTimes, tabMuted, tabZoom });
  if (isLocalKey(key)) await pruneUnusedCopies(playlist);
  release();
}

chrome.tabs.onCreated.addListener((tab) => {
  rememberTab(tab);
  muteIfNeeded(tab).catch(() => {});
});

// Closing a tab removes that page from the saved list. Closing the window does not.
chrome.tabs.onRemoved.addListener((tabId, info) => {
  const known = tabKeys.get(tabId) || '';
  tabKeys.delete(tabId);
  if (!info.isWindowClosing && known) closedKeys.add(closedMark(info.windowId, known));
  dropsInFlight += 1;
  enqueueKeys(() => dropClosedTab(tabId, info, known)).finally(() => {
    dropsInFlight -= 1;
  });
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  rememberTab(tab);
  if (info.audible === true) muteIfNeeded(tab).catch(() => {});
});

if (chrome.tabs.onReplaced) {
  chrome.tabs.onReplaced.addListener((addedId, removedId) => {
    tabKeys.delete(removedId);
    forgetTabId(removedId);
    chrome.tabs.get(addedId).then(rememberTab).catch(() => {});
  });
}

// A page that fails to load is noticed at once, not at the next half-minute check. A navigation that was only
// cancelled (another one started, or a download) is not a failure.
if (chrome.webNavigation) {
  chrome.webNavigation.onErrorOccurred.addListener((details) => {
    if (details.frameId !== 0 || details.error === 'net::ERR_ABORTED') return;
    setTimeout(() => checkPages(false).catch((e) => console.error('tab-rotator page check failed', e)), 500);
  });
}

// When the network comes back, every page that failed is tried again, after a moment for the connection to settle.
self.addEventListener('online', () => {
  setTimeout(() => checkPages(true, true).catch((e) => console.error('tab-rotator page check failed', e)), 2000);
});

chrome.alarms.onAlarm.addListener((alarm) => {
  // The watchdog re-arms the timer if the worker lost it. The hours alarm wakes the worker when the schedule opens or closes.
  if (alarm.name === WATCHDOG || alarm.name === HOURS_ALARM) safeSync(false);
});

chrome.runtime.onStartup.addListener(() => {
  syncPageScripts();
  startOnBrowserStartup().catch((e) => console.error('tab-rotator startup failed', e));
});
chrome.runtime.onInstalled.addListener(async () => {
  const s = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const missing = Object.fromEntries(Object.entries(DEFAULTS).filter(([k]) => s[k] === undefined));
  if (Object.keys(missing).length) await chrome.storage.local.set(missing).catch(() => {});
  await migratePool().catch(() => {});
  await syncPageScripts();
  safeSync(true);
});

// Worker (re)started for any other reason (e.g. woken by alarm): restore state.
// Access taken away while Chrome was closed also stops switching.
syncPageScripts();
hasSiteAccess().then((granted) => (granted ? null : chrome.storage.local.set({ running: false }))).catch(() => {});
enqueueKeys(() => seedTabKeys());
safeSync(false);
