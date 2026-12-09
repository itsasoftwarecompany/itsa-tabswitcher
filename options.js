const DEFAULT_INTERVAL = 10;
const MIN_INTERVAL = 1;
const MAX_INTERVAL = 3600;
const MAX_LIST = 60;
const DEFAULT_LENGTH = 2;
const TRANSITIONS = ['none', 'random', 'barn-doors', 'blinds', 'blur-fade', 'clock', 'cube', 'diamonds', 'dissolve', 'door', 'fade-black', 'fade-white', 'fall', 'flip', 'iris', 'pinch-whirl', 'push-left', 'push-right', 'push-up', 'shutters', 'slide-left', 'slide-right', 'slide-up', 'slow-zoom', 'split', 'squares', 'swipe-down', 'swipe-left', 'swipe-right', 'swipe-up', 'zoom-in', 'zoom-out'];
const POOL = ['barn-doors', 'blinds', 'blur-fade', 'clock', 'cube', 'diamonds', 'dissolve', 'door', 'fade-black', 'fade-white', 'fall', 'flip', 'iris', 'pinch-whirl', 'push-left', 'push-right', 'push-up', 'shutters', 'slide-left', 'slide-right', 'slide-up', 'slow-zoom', 'split', 'squares', 'swipe-down', 'swipe-left', 'swipe-right', 'swipe-up', 'zoom-in', 'zoom-out'];

function effectName(id) {
  return msg(`fx_${id.replaceAll('-', '_')}`) || id;
}

const $ = (id) => document.getElementById(id);
const seconds = $('seconds');
const secondsLabel = $('secondsLabel');
const transition = $('transition');
const length = $('length');
const lengthLabel = $('lengthLabel');
const reloadOnLeave = $('reloadOnLeave');
const reloadLabel = $('reloadLabel');
const reloadHint = $('reloadHint');
const randomSection = $('randomSection');
const poolGrid = $('poolGrid');
const consentNotice = $('consentNotice');
const tabNote = $('tabNote');
const tabStatus = $('tabStatus');
const tabHint = $('tabHint');
const tabList = $('tabList');
const zoomEach = $('zoomPerPage');
const TAB_PAGE = 15;
let tabPage = 0;
let tabPageBefore = null;
const addUrl = $('addUrl');
let tabRender = 0;
let failedTabs = {}; // tab ids the service worker found did not load; kept in session storage by the worker
let missingKeys = new Set(); // picture and video rows whose copy is not on this computer
const OPTIONS = { keepAwake: $('keepAwake'), fullscreenOnStart: $('fullscreenOnStart'), startOnStartup: $('startOnStartup'), hideCursor: $('hideCursor'), reloadOnLeave: $('reloadOnLeave'), hoursOn: $('hoursOn'), muteAudio: $('muteAudio'), resistMouse: $('resistMouse') };
const imageBgPick = mountImageBg($('imageBgPick'), (hex, custom) => {
  const update = { imageBg: hex };
  if (custom) update.imageBgCustom = custom;
  chrome.storage.local.set(update);
});
const hoursOn = $('hoursOn');
const hoursBlock = $('hoursBlock');
const weekList = $('weekList');
const DEFAULT_HOURS = { start: '08:00', end: '18:00', days: [1, 2, 3, 4, 5] };
const DAY_NAMES = [0, 1, 2, 3, 4, 5, 6].map((day) => new Intl.DateTimeFormat(chrome.i18n.getUILanguage(), { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day))));
let week = null; // seven {on, start, end}, Sunday first. Filled from storage before the rows are used.

let windowId = null;
let times = {};
let muted = {};
let zooms = {}; // percent per address. Missing means 100, which is Chrome's own zoom.
let playlist = null; // null until the user changes the list. An array is the only pages switching uses, in order.
let perTabOn = false;
let consented = false;
let pendingAction = null;
let presets = {};
let activePreset = '';
// A menu value, not a preset name. A saved name is at most 40 characters and cannot be this.
const NO_PRESET = '\u0000';
let reloadWanted = false;

function clampInterval(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_INTERVAL;
  return Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, n));
}

function clampLength(value) {
  const n = Math.round(Number(value) * 2) / 2;
  if (!Number.isFinite(n)) return DEFAULT_LENGTH;
  return Math.min(10, Math.max(1, n));
}

function chosenTransition() {
  return TRANSITIONS.includes(transition.value) ? transition.value : 'none';
}

// Same key as the service worker: the address without its query string, so one dashboard keeps one time.
function tabKey(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.origin + u.pathname;
  } catch {
    return null;
  }
}

function poolIds() {
  return [...poolGrid.querySelectorAll('input')].filter((box) => box.checked).map((box) => box.dataset.id);
}

function savePool() {
  const ids = poolIds();
  if (ids.length) chrome.storage.local.set({ randomPool: ids });
}

function setPool(ids) {
  const chosen = new Set(ids);
  for (const box of poolGrid.querySelectorAll('input')) box.checked = chosen.has(box.dataset.id);
}

function renderPool(ids) {
  const chosen = new Set(Array.isArray(ids) && ids.length ? ids : POOL);
  poolGrid.replaceChildren();
  for (const id of POOL) {
    const row = document.createElement('label');
    row.className = 'check';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.id = id;
    box.checked = chosen.has(id);
    box.addEventListener('change', () => {
      if (!poolIds().length) {
        box.checked = true;
        return;
      }
      savePool();
    });
    row.append(box, document.createTextNode(effectName(id)));
    poolGrid.append(row);
  }
}

function renderSeconds() {
  secondsLabel.textContent = playlist === null ? msg('secondsOnEach') : msg('defaultSeconds');
  const placeholder = String(clampInterval(seconds.value));
  for (const box of tabList.querySelectorAll('input[type="number"]')) box.placeholder = placeholder;
}

function renderSwitching() {
  const none = transition.value === 'none';
  randomSection.hidden = transition.value !== 'random';
  length.disabled = none;
  lengthLabel.classList.toggle('muted', none);
  reloadOnLeave.disabled = !none;
  reloadLabel.classList.toggle('muted', !none);
  reloadHint.textContent = none ? msg('reloadHintOn') : msg('reloadHintOff');
  reloadOnLeave.checked = none ? reloadWanted : true;
}

const HELP = {
  switching: {
    title: 'switching',
    intro: 'helpSwitchingIntro',
    cards: [
      ['secondsOnEach', 'helpSwitchingSeconds'],
      ['transition', 'helpSwitchingTransition'],
      ['transitionLength', 'helpSwitchingLength'],
      ['imageBg', 'helpDisplayWhite'],
      ['reloadLeave', 'helpSwitchingReload'],
    ],
  },
  transition: {
    preview: true,
    title: 'transition',
    intro: 'helpTransitionIntro',
    cards: [['fx_none', 'helpTransitionNone']],
  },
  resist: {
    title: 'resistMouse',
    intro: 'helpResistIntro',
    cards: [
      ['helpResistWhatTitle', 'helpResistWhat'],
      ['helpResistChangeTitle', 'helpResistChange'],
      ['helpResistCursorTitle', 'helpResistCursor'],
    ],
  },
  random: {
    preview: true,
    title: 'randomHeading',
    intro: 'helpRandomIntro',
    cards: [
      ['helpRandomHowTitle', 'helpRandomHow'],
      ['helpRandomOneTitle', 'helpRandomOne'],
    ],
  },
  display: {
    title: 'display',
    intro: 'helpDisplayIntro',
    cards: [
      ['keepAwake', 'helpDisplayAwake'],
      ['fullscreenOnStart', 'helpDisplayFull'],
      ['startOnStartup', 'helpDisplayStartup'],
      ['hideCursor', 'helpDisplayCursor'],
      ['muteWindow', 'helpDisplayMute'],
    ],
  },
  tabs: {
    title: 'tabs',
    intro: 'helpTabsIntro',
    cards: [
      ['helpTabsOrderTitle', 'helpTabsOrder'],
      ['helpTabsTimeTitle', 'helpTabsTime'],
      ['helpTabsZoomTitle', 'helpTabsZoom'],
      ['helpTabsAddTitle', 'helpTabsAdd'],
      ['helpTabsImageTitle', 'helpTabsImage'],
    ],
  },
  hours: {
    title: 'hoursTitle',
    intro: 'helpHoursIntro',
    cards: [
      ['helpHoursOutsideTitle', 'helpHoursOutside'],
      ['helpHoursDayTitle', 'helpHoursDay'],
      ['helpHoursMidnightTitle', 'helpHoursMidnight'],
      ['helpHoursWorkTitle', 'helpHoursWork'],
      ['helpHoursBeginTitle', 'helpHoursBegin'],
    ],
  },
  presets: {
    title: 'presets',
    intro: 'helpPresetsIntro',
    cards: [
      ['helpPresetsSavedTitle', 'helpPresetsSaved'],
      ['helpPresetsActionsTitle', 'helpPresetsActions'],
      ['helpPresetsFileTitle', 'helpPresetsFile'],
      ['helpPresetsWhereTitle', 'helpPresetsWhere'],
    ],
  },
};

const helpDialog = $('helpDialog');

// Help text may mark a UI name with *...*, shown in italics, as the About page does.
function renderMarked(el, text) {
  el.replaceChildren(...text.split(/(\*[^*]+\*)/).map((part) => {
    if (/^\*[^*]+\*$/.test(part)) {
      const em = document.createElement('em');
      em.textContent = part.slice(1, -1);
      return em;
    }
    return document.createTextNode(part);
  }));
}

function openHelp(key) {
  const help = HELP[key];
  if (!help) return;
  $('helpTitle').textContent = msg(help.title);
  $('helpIntro').textContent = msg(help.intro);
  const cards = help.cards.map(([title, text]) => {
    const card = document.createElement('div');
    card.className = 'help-card';
    const h = document.createElement('h3');
    h.textContent = msg(title);
    const p = document.createElement('p');
    renderMarked(p, msg(text));
    card.append(h, p);
    return card;
  });
  $('helpCards').replaceChildren(...cards);
  previewBox.hidden = !help.preview;
  if (help.preview) fillPreviewChoices();
  helpDialog.showModal();
  $('helpDone').focus();
}

// Preview: two plain pages and the real effect code (content.js) running in a frame of this page.
const previewBox = $('helpPreview');
const previewFrame = $('previewFrame');
const previewEffect = $('previewEffect');
const previewPlay = $('previewPlay');
const PREVIEW_PAGES = [
  { label: msg('page1') || 'Page 1', color: '#d9473b' },
  { label: msg('page2') || 'Page 2', color: '#2f6fdb' },
];
let previewShown = 0;
let previewRun = 0;
let previewReady = false;

function previewImage(page) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="${page.color}"/><text x="160" y="90" fill="#fff" font-family="system-ui, sans-serif" font-size="30" font-weight="600" text-anchor="middle" dominant-baseline="central">${page.label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function fillPreviewChoices() {
  if (!previewEffect.options.length) {
    for (const id of POOL) previewEffect.append(new Option(effectName(id), id));
  }
  const current = chosenTransition();
  previewEffect.value = POOL.includes(current) ? current : POOL[0];
}

function showPreviewPage(index) {
  previewShown = index;
  const doc = previewFrame.contentDocument;
  if (doc) doc.documentElement.style.backgroundImage = `url("${previewImage(PREVIEW_PAGES[index])}")`;
}

function playPreview() {
  if (!previewReady || !previewFrame.contentWindow) return;
  previewRun += 1;
  const from = previewShown;
  const to = 1 - from;
  const seconds = clampLength(length.value);
  previewFrame.contentWindow.postMessage({
    type: 'transition-run',
    id: previewRun,
    from: previewImage(PREVIEW_PAGES[from]),
    to: previewImage(PREVIEW_PAGES[to]),
    effect: previewEffect.value,
    duration: seconds * 1000,
  }, location.origin);
}

window.addEventListener('message', (event) => {
  if (event.source !== previewFrame.contentWindow || event.origin !== location.origin) return;
  const data = event.data;
  if (!data || data.type !== 'preview-done' || data.id !== previewRun || data.ok !== true) return;
  // Put the page underneath first, so lifting the transition shows no jump.
  showPreviewPage(1 - previewShown);
  previewFrame.contentWindow.postMessage({ type: 'transition-clear' }, location.origin);
});

previewFrame.addEventListener('load', () => {
  if (previewFrame.getAttribute('src') !== 'preview.html') return;
  previewReady = true;
  showPreviewPage(0);
  setTimeout(playPreview, 500);
});

previewBox.addEventListener('toggle', () => {
  if (previewBox.open) {
    if (previewFrame.getAttribute('src') !== 'preview.html') previewFrame.src = 'preview.html';
    return;
  }
  stopPreview();
});

// Closed, the frame is emptied so nothing keeps running behind the dialog.
function stopPreview() {
  previewReady = false;
  previewRun += 1;
  previewShown = 0;
  if (previewFrame.getAttribute('src') === 'preview.html') previewFrame.src = 'about:blank';
}

previewPlay.addEventListener('click', playPreview);
previewEffect.addEventListener('change', playPreview);
helpDialog.addEventListener('close', () => {
  previewBox.open = false;
  stopPreview();
});

for (const button of document.querySelectorAll('.help')) {
  button.addEventListener('click', () => openHelp(button.dataset.help));
}
$('helpDone').addEventListener('click', () => helpDialog.close());
// A click on the dimmed area outside the panel closes it.
helpDialog.addEventListener('click', (event) => {
  if (event.target === helpDialog) helpDialog.close();
});

const validClock = (value, fallback) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback);

// Same cleaning as the service worker: anything missing takes the default day, and one day stays on.
function cleanWeek(value, start, end, days) {
  const seed = (d) => ({ on: days.includes(d), start, end });
  if (!Array.isArray(value)) return Array.from({ length: 7 }, (_, d) => seed(d));
  const out = Array.from({ length: 7 }, (_, d) => {
    const item = value[d];
    if (!item || typeof item !== 'object') return seed(d);
    return { on: item.on === true, start: validClock(item.start, start), end: validClock(item.end, end) };
  });
  return out.some((day) => day.on) ? out : Array.from({ length: 7 }, (_, d) => seed(d));
}

const viewWeek = () => week || cleanWeek(null, DEFAULT_HOURS.start, DEFAULT_HOURS.end, DEFAULT_HOURS.days);

// 12:00 AM as an end is midnight at the end of that day. Any other end before the start is refused.
const windowOk = (start, end) => end === '00:00' || start < end;
const weekReject = Array(7).fill('');

function weekNote(day, d) {
  if (weekReject[d]) return weekReject[d];
  if (!day.on) return '';
  if (day.start === '00:00' && day.end === '00:00') return msg('allDay');
  if (!windowOk(day.start, day.end)) return msg('endLater');
  if (day.end === '00:00') return msg('untilMidnight');
  return '';
}

const weekRows = [];

function timeField(id, label) {
  const field = document.createElement('div');
  field.className = 'timefield';
  const input = document.createElement('input');
  input.id = id;
  input.type = 'time';
  input.setAttribute('aria-label', label);
  const spin = document.createElement('span');
  spin.className = 'spin';
  const up = document.createElement('button');
  up.type = 'button';
  up.className = 'spin-up';
  up.dataset.for = id;
  up.dataset.min = '15';
  up.setAttribute('aria-label', msg('minutesLater', [label]));
  up.innerHTML = '<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 5.2 5 1.2 9 5.2"/></svg>';
  const down = document.createElement('button');
  down.type = 'button';
  down.className = 'spin-down';
  down.dataset.for = id;
  down.dataset.min = '-15';
  down.setAttribute('aria-label', msg('minutesEarlier', [label]));
  down.innerHTML = '<svg viewBox="0 0 10 6" aria-hidden="true"><path d="M1 .8 5 4.8 9 .8"/></svg>';
  spin.append(up, down);
  field.append(input, spin);
  return field;
}

function commitWeek(next) {
  week = next;
  syncWeek();
  chrome.storage.local.set({ hoursMode: 'advanced', hoursWeek: week });
}

function buildWeek() {
  DAY_NAMES.forEach((name, d) => {
    const row = document.createElement('div');
    row.className = 'weekrow';
    const label = document.createElement('label');
    label.className = 'day';
    const box = document.createElement('input');
    box.type = 'checkbox';
    label.append(box, ` ${name}`);
    const to = document.createElement('span');
    to.className = 'to';
    to.textContent = msg('hoursTo');
    const note = document.createElement('span');
    note.className = 'daynote';
    note.hidden = true;
    const startField = timeField(`hw${d}Start`, msg('dayFrom', [name]));
    const endField = timeField(`hw${d}End`, msg('dayTo', [name]));
    row.append(label, startField, to, endField, note);
    weekList.append(row);
    const start = startField.querySelector('input');
    const end = endField.querySelector('input');
    start.dataset.day = String(d);
    start.dataset.edge = 'start';
    end.dataset.day = String(d);
    end.dataset.edge = 'end';
    for (const button of row.querySelectorAll('.spin button')) wireSpin(button);
    box.addEventListener('change', () => {
      const next = viewWeek().map((day) => ({ ...day }));
      next[d].on = box.checked;
      if (!next.some((day) => day.on)) {
        box.checked = true;
        return;
      }
      commitWeek(next);
    });
    for (const input of [start, end]) {
      input.addEventListener('change', () => {
        const next = viewWeek().map((day) => ({ ...day }));
        input.value = validClock(input.value, next[d][input.dataset.edge]);
        next[d][input.dataset.edge] = input.value;
        if (!windowOk(next[d].start, next[d].end)) {
          input.value = viewWeek()[d][input.dataset.edge];
          weekReject[d] = msg('hoursOrder');
          syncWeek();
          return;
        }
        weekReject[d] = '';
        commitWeek(next);
      });
    }
    weekRows.push({ row, box, start, end, note });
  });
}

function syncWeek() {
  const current = viewWeek();
  weekRows.forEach(({ row, box, start, end, note }, d) => {
    const day = current[d];
    box.checked = day.on;
    if (document.activeElement !== start) start.value = day.start;
    if (document.activeElement !== end) end.value = day.end;
    start.disabled = !day.on;
    end.disabled = !day.on;
    row.classList.toggle('off', !day.on);
    note.textContent = weekNote(day, d);
    note.hidden = !note.textContent;
  });
}

function renderHours() {
  hoursBlock.hidden = !hoursOn.checked;
  syncWeek();
}

// Steps by 15 minutes from whatever is showing, so 7:53 becomes 8:08. A typed time is left as entered.
function shiftClock(value, deltaMin) {
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return value;
  const next = (Number(m[1]) * 60 + Number(m[2]) + deltaMin + 1440) % 1440;
  return `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}`;
}

function stepTime(input, deltaMin) {
  const fallback = input.dataset.day !== undefined
    ? viewWeek()[Number(input.dataset.day)][input.dataset.edge]
    : DEFAULT_HOURS.start;
  input.value = shiftClock(validClock(input.value, fallback), deltaMin);
  input.dispatchEvent(new Event('change'));
}

function stepControl(input, delta) {
  if (!input || input.disabled) return;
  if (input.type === 'time') {
    stepTime(input, delta);
    return;
  }
  const step = Number(input.step) || 1;
  const current = Number(input.value);
  const base = Number.isFinite(current) ? current : Number(input.min) || 0;
  input.value = String(base + Math.sign(delta) * step);
  input.dispatchEvent(new Event('change'));
}

function wireSpin(button) {
  const input = $(button.dataset.for);
  const delta = Number(button.dataset.min);
  let fromMouse = false;
  let delay = null;
  let repeat = null;
  const stop = () => {
    clearTimeout(delay);
    clearInterval(repeat);
    delay = null;
    repeat = null;
    setTimeout(() => {
      fromMouse = false;
    }, 0);
  };
  button.addEventListener('mousedown', (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    fromMouse = true;
    stepControl(input, delta);
    delay = setTimeout(() => {
      repeat = setInterval(() => stepControl(input, delta), 80);
    }, 400);
  });
  button.addEventListener('mouseup', stop);
  button.addEventListener('mouseleave', stop);
  button.addEventListener('click', () => {
    if (fromMouse) {
      fromMouse = false;
      return;
    }
    stepControl(input, delta);
  });
}

for (const button of document.querySelectorAll('.spin button')) wireSpin(button);
buildWeek();

hoursOn.addEventListener('change', renderHours);
zoomEach.addEventListener('change', () => {
  showZoomColumn();
  chrome.storage.local.set({ zoomPerPage: zoomEach.checked }).catch((e) => console.error('tab-rotator zoom failed', e));
});

function showTabStatus(text) {
  tabStatus.textContent = text || '';
  tabStatus.hidden = !text;
}

function showNote(text) {
  tabNote.textContent = text;
  tabNote.hidden = !text;
}

function listNote(key, english) {
  return msg(key, [String(MAX_LIST)]) || english;
}

const FAV_COLORS = ['#f46800', '#4b6bdc', '#3aa356', '#d9473b', '#8b5cf6', '#0e8a8a'];

function favColor(host) {
  let n = 0;
  for (const ch of host) n = (n + ch.charCodeAt(0)) % FAV_COLORS.length;
  return FAV_COLORS[n];
}

function letterBadge(host) {
  const badge = document.createElement('span');
  badge.className = 'fav';
  badge.textContent = (host[0] || '?').toUpperCase();
  badge.style.background = favColor(host);
  badge.setAttribute('aria-hidden', 'true');
  return badge;
}

const PICTURE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="M4.2 16.8 9 12.2l3.2 3 2.4-2.1 5.2 4.5"/></svg>';
const FILM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.2 7.2 8.4 4.8h4.4l1.2 2.4"/><rect x="3" y="7.2" width="12.2" height="10.2" rx="2"/><path d="M15.2 11.2 20.2 8.5v7l-5-2.7"/></svg>';
const BROKEN_PICTURE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5.2 6.4h5.4"/><path d="M14.6 6.4h3.6a1.6 1.6 0 0 1 1.6 1.6v3.8"/><path d="M19.8 14.4v2.6a1.6 1.6 0 0 1-1.6 1.6H6.8a1.6 1.6 0 0 1-1.6-1.6V12"/><path d="M5.2 9.4v.1"/><circle cx="8.4" cy="10.2" r="1.15"/><path d="M6.4 16.4 9.4 13.2l1.5 1.3"/><path d="M10.6 6.4 13.2 9.8 11.1 13 14.4 18.2"/></svg>';
const BROKEN_FILM_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7.2 7.2 8.4 4.8h4.4l1.2 2.4"/><rect x="3" y="7.2" width="12.2" height="10.2" rx="2"/><path d="M15.2 11.2 20.2 8.5v7l-5-2.7"/><path d="M6.2 8.8 8.8 11.6 6.6 13.8 9.4 16.6"/></svg>';
const BROKEN_LINK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.4 14.8 7.6 16.6a3.1 3.1 0 0 1-4.4-4.4l2.4-2.4"/><path d="M14.6 9.2 16.4 7.4a3.1 3.1 0 0 1 4.4 4.4l-2.4 2.4"/><path d="M8.2 11.2h1.6"/><path d="M14.2 12.8h1.6"/></svg>';

function mediaMark(kind, broken) {
  const mark = document.createElement('span');
  mark.className = broken ? 'fav media broken' : 'fav media';
  mark.setAttribute('aria-hidden', 'true');
  if (broken) mark.innerHTML = kind === 'video' ? BROKEN_FILM_ICON : BROKEN_PICTURE_ICON;
  else mark.innerHTML = kind === 'video' ? FILM_ICON : PICTURE_ICON;
  return mark;
}

function brokenLinkMark() {
  const mark = document.createElement('span');
  mark.className = 'fav media broken';
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = BROKEN_LINK_ICON;
  return mark;
}

// The site icon and the broken-link icon share one cell, so a failure does not shift the row.
function pageMark(tab, host) {
  const slot = document.createElement('span');
  slot.className = 'mark';
  const live = tab ? favMark(tab, host) : letterBadge(host);
  live.classList.add('live');
  const broken = brokenLinkMark();
  broken.hidden = true;
  slot.append(live, broken);
  return slot;
}

function favMark(tab, host) {
  const url = tab.favIconUrl;
  if (!url || !/^https?:/.test(url)) return letterBadge(host);
  const img = document.createElement('img');
  img.className = 'fav';
  img.alt = '';
  img.src = url;
  img.addEventListener('error', () => img.replaceWith(letterBadge(host)));
  return img;
}

function pageHost(key) {
  try {
    return new URL(key).host;
  } catch {
    return key;
  }
}

function currentKeys() {
  return [...tabList.querySelectorAll('.tabrow')].map((row) => row.dataset.key);
}

function pageRows() {
  return [...tabList.querySelectorAll('.tabrow:not(.offpage)')];
}

// Show the page that holds this place in the list. A cancelled save puts the old page back.
function aimPage(index) {
  if (tabPageBefore === null) tabPageBefore = tabPage;
  tabPage = Math.floor(Math.max(0, index) / TAB_PAGE);
}

function showTabPage() {
  const rows = [...tabList.querySelectorAll('.tabrow')];
  const pages = Math.ceil(rows.length / TAB_PAGE);
  const pager = $('tabPager');
  if (pages <= 1) {
    tabPage = 0;
    pager.hidden = true;
    for (const row of rows) row.classList.remove('offpage');
    return;
  }
  if (tabPage > pages - 1) tabPage = pages - 1;
  if (tabPage < 0) tabPage = 0;
  const start = tabPage * TAB_PAGE;
  rows.forEach((row, index) => row.classList.toggle('offpage', index < start || index >= start + TAB_PAGE));
  pager.hidden = false;
  const label = msg('tabPageOf', [String(tabPage + 1), String(pages)]);
  $('tabPageLabel').textContent = label || `${tabPage + 1} of ${pages}`;
  $('tabPrev').disabled = tabPage === 0;
  $('tabNext').disabled = tabPage === pages - 1;
}

let dragKey = null; // the address being dragged; the list is not redrawn from outside events until the drop
let dragGhost = null;

function soundIcon(silent) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const add = (d) => {
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  };
  add('M4 9.5h3.5L12 5v14l-4.5-4.5H4z');
  if (silent) add('M16 10l5 5M21 10l-5 5');
  else {
    add('M16 9.2a3.8 3.8 0 0 1 0 5.6');
    add('M18.2 7a6.5 6.5 0 0 1 0 10');
  }
  return svg;
}

function rowIsSilent(key) {
  return OPTIONS.muteAudio.checked || muted[key] === true;
}

function paintSound(button, key, title) {
  const silent = rowIsSilent(key);
  button.classList.toggle('is-muted', silent);
  button.setAttribute('aria-pressed', silent ? 'true' : 'false');
  button.setAttribute('aria-label', msg(silent ? 'unmuteName' : 'muteName', [title]));
  button.replaceChildren(soundIcon(silent));
}

function paintSounds() {
  for (const row of tabList.querySelectorAll('.tabrow')) {
    const button = row.querySelector('.sound');
    if (button) paintSound(button, row.dataset.key, row.querySelector('.name').textContent);
  }
}

function gripIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 8 14');
  svg.setAttribute('aria-hidden', 'true');
  for (const y of [2, 7, 12]) {
    for (const x of [2, 6]) {
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(x));
      dot.setAttribute('cy', String(y));
      dot.setAttribute('r', '1.1');
      svg.append(dot);
    }
  }
  return svg;
}

function clearDrop() {
  for (const row of tabList.querySelectorAll('.drop-before, .drop-after')) row.classList.remove('drop-before', 'drop-after');
}

// Where a dragged row would land: the index of the first row whose middle is below the pointer.
function dropIndex(clientY) {
  const rows = pageRows();
  const at = rows.findIndex((row) => {
    const box = row.getBoundingClientRect();
    return clientY < box.top + box.height / 2;
  });
  return at < 0 ? rows.length : at;
}

function markDrop(clientY) {
  clearDrop();
  const rows = pageRows();
  const at = dropIndex(clientY);
  if (!rows.length) return;
  if (at >= rows.length) rows[rows.length - 1].classList.add('drop-after');
  else rows[at].classList.add('drop-before');
}

// Move one address to a new position in the list and save it. The row only moves once the list is saved.
async function moveKey(key, to, focusSel) {
  const keys = (playlist === null ? currentKeys() : playlist).slice();
  const from = keys.indexOf(key);
  if (from < 0) return;
  const target = Math.max(0, Math.min(keys.length - 1, to));
  if (target === from) return;
  aimPage(target);
  keys.splice(from, 1);
  keys.splice(target, 0, key);
  await commitList(keys);
  const moved = [...tabList.querySelectorAll('.tabrow')].find((row) => row.dataset.key === key);
  const focus = moved && consented ? moved.querySelector(focusSel || '.grip') : null;
  if (focus) focus.focus();
}

// Double-click the place number, or select it and press Enter, to type a new place. 1 is the top.
function editOrder(num, key, index) {
  if (num.querySelector('input')) return;
  const label = num.getAttribute('aria-label') || '';
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = String(index + 1);
  input.setAttribute('aria-label', label);
  let closed = false;
  const restore = () => {
    num.textContent = String(index + 1);
    num.tabIndex = 0;
    num.setAttribute('role', 'button');
    if (label) num.title = label;
    num.focus();
  };
  const close = (commit) => {
    if (closed) return;
    closed = true;
    const typed = input.value.trim();
    const total = (playlist === null ? currentKeys() : playlist).length;
    const n = Number(typed);
    if (!commit || !/^\d+$/.test(typed) || n < 1) {
      restore();
      return;
    }
    const place = Math.max(0, Math.min(total - 1, n - 1));
    if (place === index) {
      restore();
      return;
    }
    moveKey(key, place, '.num').then(() => {
      // Consent can hold the move. Put the number back so the field does not stay open under that notice.
      if (num.isConnected && num.querySelector('input')) {
        num.textContent = String(index + 1);
        num.tabIndex = 0;
        num.setAttribute('role', 'button');
        if (label) num.title = label;
      }
    }).catch((e) => {
      console.error('tab-rotator tabs failed', e);
      if (num.isConnected) restore();
    });
  };
  num.tabIndex = -1;
  num.removeAttribute('role');
  num.removeAttribute('title');
  num.textContent = '';
  num.append(input);
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(false);
    }
  });
  input.addEventListener('blur', () => close(true));
  input.focus();
  input.select();
}

// Double-click the address, or select it and press Enter, to type a new one. A picture or video has no address.
function editAddress(addr, key) {
  if (addr.querySelector('input') || isLocalKey(key)) return;
  const shown = key.replace(/^https?:\/\//, '');
  const label = addr.getAttribute('aria-label') || '';
  const input = document.createElement('input');
  input.type = 'text';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.value = shown;
  input.setAttribute('aria-label', label || msg('pageAddress') || 'Page address');
  let closed = false;
  const restore = (focus) => {
    addr.textContent = shown;
    addr.tabIndex = 0;
    addr.setAttribute('role', 'button');
    if (label) addr.title = label;
    if (focus) addr.focus();
  };
  const close = (commit) => {
    if (closed) return;
    const typed = input.value.trim();
    const scheme = key.startsWith('http://') ? 'http://' : 'https://';
    const next = tabKey(typed.includes('://') ? typed : `${scheme}${typed}`);
    const same = !typed || typed === shown || next === key;
    if (!commit || same || !next) {
      closed = true;
      if (commit && typed && typed !== shown && !next) showNote(msg('enterAddress'));
      restore(!commit);
      return;
    }
    const keys = playlist === null ? currentKeys() : playlist;
    if (keys.includes(next)) {
      closed = true;
      showNote(msg('addressOnList') || 'That address is already on the list.');
      restore(false);
      return;
    }
    closed = true;
    showNote('');
    restore(false);
    renameAddress(key, next).catch((e) => {
      console.error('tab-rotator tabs failed', e);
      if (addr.isConnected) restore(true);
    });
  };
  addr.tabIndex = -1;
  addr.removeAttribute('role');
  addr.removeAttribute('title');
  addr.textContent = '';
  addr.append(input);
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close(false);
    }
  });
  input.addEventListener('blur', () => close(true));
  input.focus();
  input.select();
}

// The row keeps its place, its seconds, its mute, and its zoom. The open tab goes to the new address.
async function renameAddress(from, to) {
  const keys = (playlist === null ? currentKeys() : playlist).slice();
  const at = keys.indexOf(from);
  if (at < 0 || from === to) return;
  if (keys.includes(to)) {
    showNote(msg('addressOnList') || 'That address is already on the list.');
    return;
  }
  if (times[from] !== undefined) times[to] = times[from];
  delete times[from];
  if (muted[from]) muted[to] = true;
  delete muted[from];
  if (zooms[from] !== undefined) zooms[to] = zooms[from];
  delete zooms[from];
  keys[at] = to;
  await commitList(keys, { navigate: { from, to } });
}

async function navigateListed(from, to) {
  const query = await listedWindowQuery();
  const tabs = await chrome.tabs.query(query).catch(() => []);
  const matches = tabs.filter((tab) => listedKey(tab.url || tab.pendingUrl) === from);
  if (!matches.length) {
    await openListed(to);
    return;
  }
  let moved = false;
  for (const tab of matches) {
    const updated = await chrome.tabs.update(tab.id, { url: to }).catch(() => null);
    if (updated) moved = true;
  }
  if (!moved) await openListed(to);
}

function removeIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3.5 3.5 10.5 10.5M10.5 3.5 3.5 10.5');
  svg.append(path);
  return svg;
}

function zoomIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '8.5');
  circle.setAttribute('cy', '8.5');
  circle.setAttribute('r', '5.2');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M12.4 12.4 17 17');
  svg.append(circle, path);
  return svg;
}

function paintZoom(button, key, title) {
  const percent = zooms[key] || 100;
  button.classList.toggle('set', percent !== 100);
  const label = button.querySelector('span');
  if (label) label.textContent = percent + '%';
  button.setAttribute('aria-label', msg('zoomFor', [title, percent + '%']) || `Zoom for ${title}, ${percent}%`);
}

function showZoomColumn() {
  const on = zoomEach.checked === true;
  tabList.classList.toggle('no-zoom', !on);
  if (!on) closeZoomMenu();
}

function paintZooms() {
  for (const row of tabList.querySelectorAll('.tabrow')) {
    const button = row.querySelector('.zoom');
    if (button) paintZoom(button, row.dataset.key, row.querySelector('.name').textContent);
  }
}

let zoomMenu = null;
let zoomMenuKey = null;

function closeZoomMenu() {
  if (!zoomMenu) return;
  zoomMenu.hidden = true;
  zoomMenuKey = null;
  const open = document.querySelector('.zoom[aria-expanded="true"]');
  if (open) open.setAttribute('aria-expanded', 'false');
}

function placeZoomMenu(button) {
  const box = button.getBoundingClientRect();
  const width = zoomMenu.offsetWidth;
  const height = zoomMenu.offsetHeight;
  let left = box.right - width;
  if (left < 8) left = 8;
  if (left + width > window.innerWidth - 8) left = Math.max(8, window.innerWidth - width - 8);
  let top = box.bottom + 4;
  if (top + height > window.innerHeight - 8 && box.top > height + 8) top = box.top - height - 4;
  zoomMenu.style.left = left + 'px';
  zoomMenu.style.top = top + 'px';
}

function onZoomKey(event) {
  const items = [...zoomMenu.querySelectorAll('button')];
  const i = items.indexOf(document.activeElement);
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    const back = document.querySelector('.zoom[aria-expanded="true"]');
    closeZoomMenu();
    if (back) back.focus();
    return;
  }
  if (i < 0) return;
  let next = i;
  if (event.key === 'ArrowDown') next = i === 0 ? 1 : Math.min(items.length - 1, i + 4);
  else if (event.key === 'ArrowUp') next = i <= 4 ? 0 : i - 4;
  else if (event.key === 'ArrowRight' && i > 0) next = Math.min(items.length - 1, i + 1);
  else if (event.key === 'ArrowLeft' && i > 1) next = i - 1;
  else return;
  event.preventDefault();
  items[next].focus();
}

function buildZoomMenu() {
  if (zoomMenu) return zoomMenu;
  zoomMenu = document.createElement('div');
  zoomMenu.className = 'zoommenu';
  zoomMenu.hidden = true;
  zoomMenu.addEventListener('keydown', onZoomKey);
  zoomMenu.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || !zoomMenuKey) return;
    chooseZoom(zoomMenuKey, Number(button.dataset.zoom));
  });
  document.body.append(zoomMenu);
  document.addEventListener('pointerdown', (event) => {
    if (!zoomMenu || zoomMenu.hidden) return;
    if (zoomMenu.contains(event.target) || (event.target.closest && event.target.closest('.zoom'))) return;
    closeZoomMenu();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && zoomMenu && !zoomMenu.hidden) {
      event.preventDefault();
      const back = document.querySelector('.zoom[aria-expanded="true"]');
      closeZoomMenu();
      if (back) back.focus();
    }
  });
  return zoomMenu;
}

function openZoomMenu(button, key) {
  const menu = buildZoomMenu();
  const current = zooms[key] || 100;
  menu.replaceChildren();
  const fallback = document.createElement('button');
  fallback.type = 'button';
  fallback.className = 'zoomdefault';
  fallback.dataset.zoom = '100';
  fallback.textContent = msg('zoomDefault') || 'Use default';
  menu.append(fallback);
  const grid = document.createElement('div');
  grid.className = 'zoomgrid';
  for (const step of ZOOM_STEPS) {
    if (step === 100) continue;
    const item = document.createElement('button');
    item.type = 'button';
    item.dataset.zoom = String(step);
    item.textContent = step + '%';
    grid.append(item);
  }
  menu.append(grid);
  const note = document.createElement('p');
  note.className = 'zoomnote';
  note.textContent = msg('zoomNote') || "Applies only while this window is switching. Chrome's own zoom for the site is not changed.";
  menu.append(note);
  for (const item of menu.querySelectorAll('button')) item.classList.toggle('is-on', Number(item.dataset.zoom) === current);
  const previous = document.querySelector('.zoom[aria-expanded="true"]');
  if (previous && previous !== button) previous.setAttribute('aria-expanded', 'false');
  zoomMenuKey = key;
  menu.hidden = false;
  button.setAttribute('aria-expanded', 'true');
  placeZoomMenu(button);
  (menu.querySelector('.is-on') || fallback).focus();
}

function toggleZoomMenu(button, key) {
  if (zoomMenu && !zoomMenu.hidden && zoomMenuKey === key) {
    closeZoomMenu();
    return;
  }
  openZoomMenu(button, key);
}

function chooseZoom(key, percent) {
  closeZoomMenu();
  if (percent === 100) delete zooms[key];
  else if (ZOOM_FACTORS[percent]) zooms[key] = percent;
  const keys = playlist === null ? currentKeys() : playlist.slice();
  commitList(keys).catch((e) => console.error('tab-rotator tabs failed', e));
}

function tabRow(tab, key, index) {
  const row = document.createElement('div');
  row.className = 'tabrow';
  row.dataset.key = key;
  const image = isImageKey(key);
  const clip = image ? null : videoName(key);
  const video = clip !== null;
  if (image || video) row.classList.add('media');
  if (video) row.classList.add('video');
  const host = image ? key.slice(IMAGE_PREFIX.length) : video ? clip : pageHost(key);
  const info = document.createElement('div');
  info.className = 'info';
  const name = document.createElement('div');
  name.className = 'name';
  const title = image || video ? host : ((tab && tab.title) || host);
  name.textContent = title;
  const addr = document.createElement('div');
  addr.className = 'addr';
  addr.textContent = image ? msg('image') : video ? (msg('video') || 'Video') : key.replace(/^https?:\/\//, '');
  if (!image && !video) {
    addr.classList.add('can-edit');
    addr.tabIndex = 0;
    addr.setAttribute('role', 'button');
    const editLabel = msg('editAddress') || 'Double-click to change this address.';
    addr.setAttribute('aria-label', editLabel);
    addr.title = editLabel;
    addr.addEventListener('dblclick', (event) => {
      event.preventDefault();
      editAddress(addr, key);
    });
    addr.addEventListener('keydown', (event) => {
      if (addr.querySelector('input')) return;
      if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'F2') return;
      event.preventDefault();
      editAddress(addr, key);
    });
  }
  const flag = document.createElement('div');
  flag.className = 'flag';
  flag.textContent = msg('tabFailed');
  if (tab && typeof tab.id === 'number') row.dataset.tab = String(tab.id);
  const gone = missingKeys.has(key);
  // The note takes the Image or Video line, so a missing file stays the same height as the other rows.
  if (gone) {
    row.classList.add('missing');
    addr.hidden = true;
    const note = msg('tabFileMissing') || 'Missing. Skipped until you add it again.';
    flag.textContent = note;
    flag.title = note;
  }
  flag.hidden = !gone;
  info.append(name, addr, flag);
  const field = document.createElement('input');
  field.type = 'number';
  field.min = String(MIN_INTERVAL);
  field.max = String(MAX_INTERVAL);
  field.step = '1';
  field.placeholder = String(clampInterval(seconds.value));
  field.value = times[key] !== undefined ? String(times[key]) : '';
  field.setAttribute('aria-label', msg('secondsOnTitle', [title]));
  const secs = document.createElement('label');
  secs.className = 'secs';
  const unit = document.createElement('span');
  unit.className = 'unit';
  unit.setAttribute('aria-hidden', 'true');
  unit.textContent = msg('secUnit') || 's';
  secs.append(field, unit);
  // A video row can be set lower than the clip, never higher. The clip length was saved on this computer when the file was chosen.
  if (video) {
    loadVideoLength(key)
      .then((cap) => {
        if (!cap) return;
        field.dataset.cap = String(cap);
        field.max = String(cap);
      })
      .catch(() => {});
  }
  field.addEventListener('change', () => {
    const text = field.value.trim();
    const cap = Number(field.dataset.cap) || 0;
    if (text === '') {
      // A video has no ten-second default. Blank puts back the whole clip.
      if (video && cap) times[key] = cap;
      else delete times[key];
    } else {
      times[key] = clampInterval(text);
      if (cap && times[key] > cap) times[key] = cap;
    }
    if (times[key] !== undefined) field.value = String(times[key]);
    const keys = playlist === null ? currentKeys() : playlist.slice();
    commitList(keys).catch((e) => console.error('tab-rotator tabs failed', e));
  });
  let sound = null;
  if (!image) {
    sound = document.createElement('button');
    sound.type = 'button';
    sound.className = 'sound';
    paintSound(sound, key, title);
    sound.addEventListener('click', () => {
      const keys = playlist === null ? currentKeys() : playlist.slice();
      const silent = rowIsSilent(key);
      let clearWindow = false;
      if (silent && OPTIONS.muteAudio.checked) {
        for (const other of keys) {
          if (other === key) delete muted[other];
          else muted[other] = true;
        }
        OPTIONS.muteAudio.checked = false;
        clearWindow = true;
      } else if (silent) delete muted[key];
      else muted[key] = true;
      paintSounds();
      commitList(keys, clearWindow ? { muteAudio: false } : undefined).catch((e) => console.error('tab-rotator tabs failed', e));
    });
  }
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'remove';
  remove.append(removeIcon());
  const removeLabel = msg('removeName', [addr.textContent]) || `Remove ${addr.textContent}`;
  remove.setAttribute('aria-label', removeLabel);
  remove.title = removeLabel;
  remove.addEventListener('click', () => {
    delete times[key];
    delete muted[key];
    delete zooms[key];
    const keys = (playlist === null ? currentKeys() : playlist).filter((item) => item !== key);
    commitList(keys, { close: key }).catch((e) => console.error('tab-rotator tabs failed', e));
  });
  const grip = document.createElement('button');
  grip.type = 'button';
  grip.className = 'grip';
  grip.setAttribute('aria-label', msg('moveTitle', [title]));
  grip.append(gripIcon());
  grip.addEventListener('mousedown', () => {
    row.draggable = true;
  });
  grip.addEventListener('mouseup', () => {
    row.draggable = false;
  });
  grip.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const at = currentKeys().indexOf(key);
    moveKey(key, at + (event.key === 'ArrowUp' ? -1 : 1)).catch((e) => console.error('tab-rotator tabs failed', e));
  });
  row.addEventListener('dragstart', (event) => {
    if (!row.draggable) return;
    dragKey = key;
    // The preview is taken from a copy at 70% transparency. Fading the row first and
    // then photographing it made the moving row look about 90% gone.
    dragGhost?.remove();
    const ghost = row.cloneNode(true);
    const bounds = row.getBoundingClientRect();
    ghost.style.opacity = '0.3';
    ghost.style.position = 'fixed';
    ghost.style.left = '-10000px';
    ghost.style.top = '0';
    ghost.style.width = `${bounds.width}px`;
    ghost.style.background = 'var(--surface)';
    ghost.style.pointerEvents = 'none';
    document.body.append(ghost);
    dragGhost = ghost;
    event.dataTransfer.setDragImage(ghost, event.clientX - bounds.left, event.clientY - bounds.top);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', key);
    row.classList.add('dragging');
  });
  row.addEventListener('dragend', () => {
    dragKey = null;
    row.draggable = false;
    row.classList.remove('dragging');
    dragGhost?.remove();
    dragGhost = null;
    clearDrop();
  });
  const num = document.createElement('span');
  num.className = 'num';
  num.tabIndex = 0;
  num.setAttribute('role', 'button');
  num.textContent = String(index + 1);
  const orderLabel = msg('orderPlace', [title]) || `Position of ${title}. Double-click to type a new place.`;
  num.setAttribute('aria-label', orderLabel);
  num.title = orderLabel;
  num.addEventListener('dblclick', (event) => {
    event.preventDefault();
    editOrder(num, key, index);
  });
  num.addEventListener('keydown', (event) => {
    if (num.querySelector('input')) return;
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'F2') return;
    event.preventDefault();
    editOrder(num, key, index);
  });
  const mark = image ? mediaMark('image', gone) : video ? mediaMark('video', gone) : pageMark(tab, host);
  const parts = [grip, num, mark, info, secs];
  // A picture or a video is sized to the screen, so that row has no zoom.
  if (!image && !video) {
    const zoom = document.createElement('button');
    zoom.type = 'button';
    zoom.className = 'zoom';
    zoom.setAttribute('aria-expanded', 'false');
    zoom.setAttribute('aria-haspopup', 'menu');
    const zoomText = document.createElement('span');
    zoom.append(zoomIcon(), zoomText);
    paintZoom(zoom, key, title);
    zoom.addEventListener('click', () => toggleZoomMenu(zoom, key));
    parts.push(zoom);
  }
  if (sound) parts.push(sound);
  if (image || video) parts.push(replaceButton(key, host));
  parts.push(remove);
  row.append(...parts);
  applyFailed(row);
  return row;
}

tabList.addEventListener('dragover', (event) => {
  if (!dragKey) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  markDrop(event.clientY);
});

tabList.addEventListener('drop', (event) => {
  if (!dragKey) return;
  event.preventDefault();
  const key = dragKey;
  const at = tabPage * TAB_PAGE + dropIndex(event.clientY);
  dragKey = null;
  clearDrop();
  const from = currentKeys().indexOf(key);
  moveKey(key, from < at ? at - 1 : at).catch((e) => console.error('tab-rotator tabs failed', e));
});

// Updates the other rows that share this address in place, so the field being typed in keeps focus.
function keptMuted(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, on] of Object.entries(raw)) if (key && on === true) out[key] = true;
  return out;
}

function keptTimes(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, sec] of Object.entries(raw)) {
    const n = Math.round(Number(sec));
    if (key && Number.isFinite(n) && n >= MIN_INTERVAL && n <= MAX_INTERVAL) out[key] = n;
  }
  return out;
}

function playlistKey(item) {
  if (item && typeof item === 'object' && typeof item.image === 'string') return imageKey(item.image);
  if (item && typeof item === 'object' && typeof item.video === 'string') return videoKey(item.video);
  if (typeof item === 'string' && item.startsWith(IMAGE_PREFIX)) return imageKey(item);
  if (typeof item === 'string' && item.startsWith(VIDEO_PREFIX)) return videoKey(item);
  return tabKey(item);
}

function cleanPlaylist(value) {
  if (!Array.isArray(value)) return null;
  const out = [];
  for (const item of value) {
    const key = playlistKey(item);
    if (out.length >= MAX_LIST) break;
    if (key && !out.includes(key)) out.push(key);
  }
  return out;
}

function cleanConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.intervalSec === undefined) return null;
  const days = Array.isArray(raw.hoursDays) ? [...new Set(raw.hoursDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))] : [];
  const pool = Array.isArray(raw.randomPool) ? [...new Set(raw.randomPool.filter((id) => POOL.includes(id)))] : POOL.slice();
  return {
    intervalSec: clampInterval(raw.intervalSec),
    transition: TRANSITIONS.includes(raw.transition) ? raw.transition : 'none',
    transitionSec: clampLength(raw.transitionSec),
    keepAwake: raw.keepAwake === true,
    fullscreenOnStart: raw.fullscreenOnStart === true,
    startOnStartup: raw.startOnStartup === true,
    reloadOnLeave: raw.reloadOnLeave === true,
    hideCursor: raw.hideCursor === true,
    imageBg: imageBackdrop(raw.imageBg, raw.whiteImageBg),
    imageBgCustom: imageHex(raw.imageBgCustom) || (IMAGE_BG.some((color) => color.hex === imageBackdrop(raw.imageBg, raw.whiteImageBg)) ? '' : imageBackdrop(raw.imageBg, raw.whiteImageBg)),
    muteAudio: raw.muteAudio === true,
    resistMouse: raw.resistMouse === true,
    randomPool: pool.length ? pool : POOL.slice(),
    hoursOn: raw.hoursOn === true,
    hoursStart: validClock(raw.hoursStart, DEFAULT_HOURS.start),
    hoursEnd: validClock(raw.hoursEnd, DEFAULT_HOURS.end),
    hoursDays: days.length ? days : DEFAULT_HOURS.days.slice(),
    hoursMode: 'advanced',
    hoursWeek: raw.hoursMode === 'advanced' && Array.isArray(raw.hoursWeek)
      ? cleanWeek(raw.hoursWeek, validClock(raw.hoursStart, DEFAULT_HOURS.start), validClock(raw.hoursEnd, DEFAULT_HOURS.end), days.length ? days : DEFAULT_HOURS.days)
      : cleanWeek(null, validClock(raw.hoursStart, DEFAULT_HOURS.start), validClock(raw.hoursEnd, DEFAULT_HOURS.end), days.length ? days : DEFAULT_HOURS.days),
    playlist: cleanPlaylist(raw.playlist),
    tabTimes: keptTimes(raw.tabTimes),
    tabMuted: keptMuted(raw.tabMuted),
    tabZoom: cleanZoom(raw.tabZoom),
    zoomPerPage: zoomSwitchOn(raw.zoomPerPage, raw.tabZoom),
    perTabTimes: raw.perTabTimes === true,
  };
}

function cleanPresets(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [name, preset] of Object.entries(value)) {
    const label = String(name).trim().slice(0, 40);
    const config = cleanConfig(preset);
    if (label && config) out[label] = config;
  }
  return out;
}

function currentConfig() {
  return cleanConfig({
    intervalSec: seconds.value,
    transition: chosenTransition(),
    transitionSec: length.value,
    keepAwake: OPTIONS.keepAwake.checked,
    fullscreenOnStart: OPTIONS.fullscreenOnStart.checked,
    startOnStartup: OPTIONS.startOnStartup.checked,
    reloadOnLeave: reloadWanted,
    hideCursor: OPTIONS.hideCursor.checked,
    imageBg: imageBgPick.get(),
    imageBgCustom: imageBgPick.custom(),
    muteAudio: OPTIONS.muteAudio.checked,
    resistMouse: OPTIONS.resistMouse.checked,
    randomPool: poolIds(),
    hoursOn: hoursOn.checked,
    hoursStart: (week.find((day) => day.on) || week[0]).start,
    hoursEnd: (week.find((day) => day.on) || week[0]).end,
    hoursDays: week.map((day, index) => (day.on ? index : -1)).filter((day) => day >= 0),
    hoursMode: 'advanced',
    hoursWeek: week,
    playlist,
    tabTimes: times,
    tabMuted: muted,
    tabZoom: zooms,
    zoomPerPage: zoomEach.checked,
    perTabTimes: perTabOn,
  });
}

function configHasAddresses(config) {
  const pages = (config.playlist || []).some((key) => !isLocalKey(key));
  const times = Object.keys(config.tabTimes).some((key) => !isLocalKey(key));
  const silenced = Object.keys(config.tabMuted || {}).some((key) => !isLocalKey(key));
  const zoomed = Object.keys(config.tabZoom || {}).some((key) => !isLocalKey(key));
  return pages || times || silenced || zoomed;
}

function renderPresets(selected) {
  const pick = $('presetPick');
  const names = Object.keys(presets).sort((a, b) => a.localeCompare(b));
  // No argument keeps whatever the menu is showing. An empty choice, when presets exist, is None.
  const chosen = arguments.length ? selected : pick.value;
  const current = chosen || (names.length && arguments.length ? NO_PRESET : chosen);
  pick.replaceChildren();
  const empty = document.createElement('option');
  empty.value = '';
  empty.textContent = names.length ? msg('savedPresets') : msg('noPresets');
  pick.append(empty);
  if (names.length) {
    const none = document.createElement('option');
    none.value = NO_PRESET;
    none.textContent = msg('fx_none') || 'None';
    pick.append(none);
  }
  for (const name of names) {
    const option = document.createElement('option');
    option.value = name;
    option.textContent = name;
    pick.append(option);
  }
  const known = names.includes(current) || (current === NO_PRESET && names.length);
  pick.value = known ? current : '';
  const named = names.includes(pick.value);
  $('loadPreset').disabled = !named && pick.value !== NO_PRESET;
  $('deletePreset').disabled = !named;
}

const presetFoot = $('presetFoot');

async function savePreset() {
  const name = $('presetName').value.trim().slice(0, 40);
  if (!name) {
    presetFoot.textContent = msg('namePreset');
    return;
  }
  const config = currentConfig();
  const existed = Object.prototype.hasOwnProperty.call(presets, name);
  const run = async () => {
    presets[name] = config;
    activePreset = name;
    const saved = { presets, activePreset: name };
    if (configHasAddresses(config)) {
      consented = true;
      saved.tabTimesConsent = true;
    }
    await chrome.storage.local.set(saved);
    $('presetName').value = '';
    presetFoot.textContent = existed ? msg('updatedName', [name]) : msg('savedName', [name]);
    renderPresets(name);
  };
  if (configHasAddresses(config) && !consented) {
    pendingAction = run;
    consentNotice.hidden = false;
    consentNotice.scrollIntoView({ block: 'nearest' });
    $('consentAllow').focus();
    return;
  }
  await run();
}

// Writes the settings to storage. With a name, the same write also keeps them as that preset,
// so a power cut right after a load still leaves the preset in the list.
async function applyConfig(config, name) {
  const saved = { ...config, hoursMode: 'advanced' };
  if (name) {
    presets[name] = config;
    saved.presets = presets;
  }
  if (configHasAddresses(saved)) {
    consented = true;
    saved.tabTimesConsent = true;
  }
  perTabOn = saved.perTabTimes === true;
  playlist = saved.playlist;
  times = keptTimes(saved.tabTimes);
  muted = keptMuted(saved.tabMuted);
  zooms = cleanZoom(saved.tabZoom);
  reloadWanted = saved.reloadOnLeave === true;
  if (Array.isArray(saved.hoursWeek)) week = saved.hoursWeek;
  await chrome.storage.local.set(saved);
  if (saved.playlist) {
    await openMissing(saved.playlist);
    await arrangeTabs(saved.playlist);
  }
}

function askConsent(run) {
  pendingAction = run;
  consentNotice.hidden = false;
  consentNotice.scrollIntoView({ block: 'nearest' });
  $('consentAllow').focus();
}

// A picture or video whose copy is gone. Continue loads the preset anyway. Anything else leaves it unapplied.
function askMissing(names) {
  const list = $('missingList');
  list.replaceChildren();
  for (const name of names) {
    const item = document.createElement('li');
    item.textContent = name;
    list.append(item);
  }
  const dialog = $('missingDialog');
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'proceed'), { once: true });
    dialog.showModal();
    $('missingProceed').focus();
  });
}

async function confirmMissing(config) {
  let missing = [];
  try {
    missing = await missingMediaKeys(config && config.playlist);
  } catch {
    missing = [];
  }
  if (!missing.length) return true;
  const names = missing.map((key) => imageName(key) || videoName(key) || key);
  if (!(await askMissing(names))) return false;
  missingKeys = new Set(missing);
  return true;
}

$('missingDialog').addEventListener('click', (event) => {
  if (event.target === $('missingDialog')) $('missingDialog').close();
});

async function loadPreset() {
  const name = $('presetPick').value;
  if (name === NO_PRESET) {
    activePreset = '';
    await chrome.storage.local.set({ activePreset: '' });
    presetFoot.textContent = msg('loadedNone') || 'Startup will use the settings already on this computer.';
    renderPresets(NO_PRESET);
    return;
  }
  const config = presets[name];
  if (!config) return;
  const run = async () => {
    activePreset = name;
    await applyConfig(config);
    await chrome.storage.local.set({ activePreset: name });
    presetFoot.textContent = msg('loadedName', [name]);
    renderPresets(name);
  };
  if (!(await confirmMissing(config))) return;
  if (configHasAddresses(config) && !consented) {
    askConsent(run);
    return;
  }
  await run();
}

const fileSlug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'preset';

function downloadConfig(config, name) {
  const filename = `${fileSlug(name)}.yaml`;
  const blob = new Blob([emitConfigYaml(config, name)], { type: 'application/yaml' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  presetFoot.textContent = msg('savedFile', [filename]);
}

// The name in the file is the typed preset name, or the preset chosen in the list.
function saveConfigFile() {
  const picked = $('presetPick').value;
  const name = ($('presetName').value.trim() || (picked === NO_PRESET ? '' : picked)).slice(0, 40);
  if (!name) {
    presetFoot.textContent = msg('nameBeforeFile');
    $('presetName').focus();
    return;
  }
  const config = currentConfig();
  const run = () => downloadConfig(config, name);
  if (configHasAddresses(config) && !consented) {
    askConsent(run);
    return;
  }
  run();
}

function loadConfigFile(file) {
  $('configFile').value = '';
  if (!file) return;
  if (file.size > 256 * 1024) {
    presetFoot.textContent = msg('fileTooLarge');
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    let config = null;
    let name = '';
    try {
      const raw = parseConfigYaml(String(reader.result));
      config = cleanConfig(raw);
      if (typeof raw.name === 'string') name = raw.name.trim().slice(0, 40);
    } catch (e) {
      console.error('tab-rotator file failed', e);
    }
    if (!config) {
      presetFoot.textContent = msg('fileNotConfig');
      return;
    }
    // A file with no name takes its file name, so it still lands in the list.
    if (!name) name = file.name.replace(/\.(ya?ml)$/i, '').trim().slice(0, 40) || msg('imported');
    const existed = Object.prototype.hasOwnProperty.call(presets, name);
    const run = async () => {
      activePreset = name;
      await applyConfig(config, name);
      await chrome.storage.local.set({ activePreset: name });
      presetFoot.textContent = existed ? msg('loadedReplaced', [name]) : msg('loadedListed', [name]);
      renderPresets(name);
    };
    const go = async () => {
      if (!(await confirmMissing(config))) return;
      if (configHasAddresses(config) && !consented) {
        askConsent(run);
        return;
      }
      await run();
    };
    go().catch((e) => console.error('tab-rotator file failed', e));
  };
  reader.readAsText(file);
}

async function deletePreset() {
  const name = $('presetPick').value;
  if (!name || !presets[name]) return;
  delete presets[name];
  const saved = { presets };
  if (activePreset === name) {
    activePreset = '';
    saved.activePreset = '';
  }
  await chrome.storage.local.set(saved);
  presetFoot.textContent = msg('deletedName', [name]);
  renderPresets(activePreset);
  await pruneCopies();
}

async function openMissing(keys) {
  const { running } = await chrome.storage.local.get({ running: false });
  if (running) return;
  for (const key of keys) await openListed(key);
}

// Nothing is written until the user has chosen Allow. keys is the list switching will use from then on.
async function commitList(keys, extra) {
  const unique = [];
  for (const key of keys) if (key && !unique.includes(key)) unique.push(key);
  const needsConsent = unique.some((key) => !isLocalKey(key));
  if (needsConsent && !consented) {
    pendingAction = () => commitList(unique, extra);
    consentNotice.hidden = false;
    $('consentAllow').focus();
    return;
  }
  for (const key of Object.keys(times)) if (!unique.includes(key)) delete times[key];
  for (const key of Object.keys(muted)) if (!unique.includes(key)) delete muted[key];
  for (const key of Object.keys(zooms)) if (!unique.includes(key)) delete zooms[key];
  playlist = unique;
  perTabOn = false;
  pendingAction = null;
  consentNotice.hidden = true;
  showTabStatus('');
  const saved = { playlist: unique, tabTimes: times, tabMuted: muted, tabZoom: zooms, perTabTimes: false };
  if (extra && extra.muteAudio === false) saved.muteAudio = false;
  if (consented) saved.tabTimesConsent = true;
  await chrome.storage.local.set(saved);
  if (extra && extra.navigate) await navigateListed(extra.navigate.from, extra.navigate.to);
  if (extra && extra.close) await closeListed(extra.close, unique);
  if (extra && extra.open) {
    const opening = Array.isArray(extra.open) ? extra.open : [extra.open];
    if (opening.some((key) => !isLocalKey(key))) addUrl.value = '';
    for (const key of opening) await openListed(key);
  }
  await arrangeTabs(unique);
  renderSeconds();
  await renderTabs();
  tabPageBefore = null;
  await pruneCopies();
}

async function allowList() {
  consented = true;
  const run = pendingAction;
  pendingAction = null;
  consentNotice.hidden = true;
  if (run) await run();
}

async function cancelList() {
  pendingAction = null;
  consentNotice.hidden = true;
  const s = await chrome.storage.local.get({ tabTimes: {}, tabMuted: {}, tabZoom: {}, playlist: null, muteAudio: false });
  times = keptTimes(s.tabTimes);
  muted = keptMuted(s.tabMuted);
  zooms = cleanZoom(s.tabZoom);
  OPTIONS.muteAudio.checked = s.muteAudio === true;
  playlist = cleanPlaylist(s.playlist);
  if (tabPageBefore !== null) tabPage = tabPageBefore;
  tabPageBefore = null;
  addUrl.focus();
  await renderTabs();
}

async function resetList() {
  pendingAction = null;
  consentNotice.hidden = true;
  playlist = null;
  tabPage = 0;
  tabPageBefore = null;
  perTabOn = false;
  times = {};
  muted = {};
  zooms = {};
  if (consented) await chrome.storage.local.set({ playlist: null, tabTimes: {}, tabMuted: {}, tabZoom: {}, perTabTimes: false });
  showTabStatus(msg('usingEvery') || 'Using every open tab. Nothing is saved.');
  renderSeconds();
  await renderTabs();
  await pruneCopies();
}

async function listedWindowQuery() {
  if (typeof windowId === 'number') {
    try {
      await chrome.windows.get(windowId);
      return { windowId };
    } catch {
      // That window is gone. Use this one.
    }
  }
  return { currentWindow: true };
}

// Put the listed tabs in the window into list order. They swap among the places they already hold,
// so a tab that is not on the list keeps its position.
async function arrangeTabs(keys) {
  const query = await listedWindowQuery();
  const tabs = (await chrome.tabs.query(query).catch(() => [])).sort((a, b) => a.index - b.index);
  const used = new Set();
  const listed = [];
  for (const key of keys) {
    const tab = tabs.find((item) => !used.has(item.id) && listedKey(item.url || item.pendingUrl) === key);
    if (!tab) continue;
    used.add(tab.id);
    listed.push(tab);
  }
  if (listed.length < 2) return;
  const desired = tabs.slice();
  tabs.map((tab, i) => (used.has(tab.id) ? i : -1))
    .filter((i) => i >= 0)
    .forEach((slot, i) => {
      desired[slot] = listed[i];
    });
  const order = tabs.map((tab) => tab.id);
  for (let i = 0; i < desired.length; i += 1) {
    if (order[i] === desired[i].id) continue;
    await chrome.tabs.move(desired[i].id, { index: i }).catch(() => {});
    order.splice(order.indexOf(desired[i].id), 1);
    order.splice(i, 0, desired[i].id);
  }
}

async function closeListed(key, remaining) {
  const query = await listedWindowQuery();
  const tabs = await chrome.tabs.query(query).catch(() => []);
  const matches = tabs.filter((tab) => listedKey(tab.url) === key);
  if (!matches.length) return;
  if (matches.some((tab) => tab.active) && remaining.length) {
    const next = tabs.find((tab) => listedKey(tab.url) === remaining[0]);
    if (next) await chrome.tabs.update(next.id, { active: true }).catch(() => {});
  }
  await chrome.tabs.remove(matches.map((tab) => tab.id)).catch(() => {});
}

// While switching is on, the service worker opens a missing page in the switching window.
async function openListed(key) {
  const { running } = await chrome.storage.local.get({ running: false });
  if (running) return;
  const query = await listedWindowQuery();
  const tabs = await chrome.tabs.query(query).catch(() => []);
  if (tabs.some((tab) => listedKey(tab.url) === key)) return;
  const created = { url: isLocalKey(key) ? slideUrl(key) : key, active: false };
  if (query.windowId) created.windowId = query.windowId;
  await chrome.tabs.create(created).catch(() => {});
}

// The window being switched when that window is still open. Otherwise the window this page is in, so the list is there before Start.
async function tabsForTimes() {
  if (typeof windowId === 'number') {
    try {
      await chrome.windows.get(windowId);
      return { tabs: await chrome.tabs.query({ windowId }), switching: true };
    } catch {
      // That window is gone. Fall through to this one.
    }
  }
  return { tabs: await chrome.tabs.query({ currentWindow: true }), switching: false };
}

async function renderTabs() {
  closeZoomMenu();
  showZoomColumn();
  const token = ++tabRender;
  let found;
  try {
    found = await tabsForTimes();
  } catch {
    showNote(msg('tabsListFailed'));
    return;
  }
  if (token !== tabRender) return;
  const byKey = new Map();
  found.tabs.sort((a, b) => a.index - b.index);
  for (const tab of found.tabs) {
    const key = listedKey(tab.url);
    if (key && !byKey.has(key)) byKey.set(key, tab);
  }
  const allKeys = playlist === null ? [...byKey.keys()] : playlist;
  const keys = allKeys.slice(0, MAX_LIST);
  try {
    missingKeys = new Set(await missingMediaKeys(keys));
  } catch {
    missingKeys = new Set();
  }
  if (token !== tabRender) return;
  tabHint.textContent = playlist === null ? msg('tabHintOpen') : msg('tabHintSaved');
  tabList.replaceChildren();
  if (!keys.length) {
    showNote(playlist === null ? msg('noPagesOpen') : msg('noPagesListed'));
    showTabPage();
    return;
  }
  showNote(allKeys.length > MAX_LIST ? listNote('listShows', `The list shows the first ${MAX_LIST} pages.`) : '');
  keys.forEach((key, index) => tabList.append(tabRow(byKey.get(key) || null, key, index)));
  showTabPage();
}

seconds.addEventListener('change', () => {
  seconds.value = clampInterval(seconds.value);
  chrome.storage.local.set({ intervalSec: Number(seconds.value) });
  renderSeconds();
});

transition.addEventListener('change', () => {
  chrome.storage.local.set({ transition: chosenTransition() });
  renderSwitching();
});

length.addEventListener('change', () => {
  length.value = clampLength(length.value);
  chrome.storage.local.set({ transitionSec: clampLength(length.value) });
});

$('poolAll').addEventListener('click', () => {
  setPool(POOL.slice());
  savePool();
});

$('poolNone').addEventListener('click', () => {
  const ids = poolIds();
  if (ids.length === 1) return;
  setPool([POOL[0]]);
  savePool();
});

for (const [key, box] of Object.entries(OPTIONS)) {
  box.addEventListener('change', () => {
    chrome.storage.local.set({ [key]: box.checked });
    if (key === 'muteAudio') paintSounds();
  });
}

// Copy a picked file into the extension's storage. False, with a note added, when Chrome could not.
function replaceButton(key, name) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'replace';
  button.innerHTML = PICTURE_ICON;
  const label = msg('replaceFile', [name]) || `Replace ${name}`;
  button.setAttribute('aria-label', label);
  button.title = label;
  button.addEventListener('click', () => {
    replaceBroken(key).catch((e) => console.error('tab-rotator replace failed', e));
  });
  return button;
}

// The chosen file takes this row's place, whatever its name is. The same name overwrites the copy.
async function replaceBroken(oldKey) {
  if (typeof showOpenFilePicker !== 'function') {
    showNote(msg('pickerFailed'));
    return;
  }
  let handles = [];
  try {
    handles = await chooseMedia(false);
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    console.error('tab-rotator replace failed', e);
    showNote(msg('pickerFailed'));
    return;
  }
  const handle = handles[0];
  if (!handle) return;
  let file = null;
  try {
    file = await handle.getFile();
  } catch {
    showNote(msg('fileUnreadable', [handle.name || msg('thatFile')]));
    return;
  }
  const picture = imageKey(file.name);
  const clip = picture ? null : videoKey(file.name);
  const key = picture || clip;
  let problem = '';
  let length = 0;
  if (picture) problem = imageProblem(file);
  else if (clip) {
    problem = videoProblem(file);
    if (!problem) {
      const read = await readVideo(file);
      problem = read.problem || '';
      length = read.seconds || 0;
    }
  } else problem = msg('mediaType') || 'Use a JPEG, PNG, GIF, or WebP image, or an MP4, MOV, or WebM video.';
  if (problem || !key) {
    showNote(msg('imageRejected', [file.name, problem || msg('mediaType')]));
    return;
  }
  const problems = [];
  if (!(await copyMedia(key, file, problems))) {
    showNote(problems[0] || msg('imagesFailed'));
    return;
  }
  if (length) await saveVideoLength(key, length).catch(() => {});
  if (key === oldKey) {
    if (length) times[key] = times[key] === undefined ? length : Math.min(times[key], length);
    if (length) await chrome.storage.local.set({ tabTimes: times });
    await reloadListed(key);
    showNote('');
    await renderTabs();
    return;
  }
  const keys = (playlist === null ? currentKeys() : playlist).slice();
  const at = keys.indexOf(oldKey);
  if (at < 0) return;
  const already = keys.includes(key);
  if (already) {
    delete times[oldKey];
    delete muted[oldKey];
    delete zooms[oldKey];
    keys.splice(at, 1);
  } else {
    if (times[oldKey] !== undefined) times[key] = length ? Math.min(times[oldKey], length) : times[oldKey];
    else if (length) times[key] = length;
    delete times[oldKey];
    if (muted[oldKey]) muted[key] = true;
    delete muted[oldKey];
    if (zooms[oldKey] !== undefined && zooms[key] === undefined) zooms[key] = zooms[oldKey];
    delete zooms[oldKey];
    keys[at] = key;
  }
  await retargetPresets(oldKey, key);
  await commitList(keys, { close: oldKey, open: already ? undefined : key });
  if (already) await reloadListed(key);
  showNote('');
}

// Saved presets name the old file. Point them at the file that took its place.
async function retargetPresets(from, to) {
  let changed = false;
  const next = {};
  for (const [name, preset] of Object.entries(presets)) {
    const copy = preset && typeof preset === 'object' ? { ...preset } : preset;
    if (copy && Array.isArray(copy.playlist) && copy.playlist.includes(from)) {
      const list = [];
      for (const item of copy.playlist) {
        const key = item === from ? to : item;
        if (key && !list.includes(key)) list.push(key);
      }
      copy.playlist = list;
      changed = true;
    }
    for (const field of ['tabTimes', 'tabMuted', 'tabZoom']) {
      if (!copy || !copy[field] || !Object.prototype.hasOwnProperty.call(copy[field], from)) continue;
      const moved = { ...copy[field] };
      if (moved[to] === undefined) moved[to] = moved[from];
      delete moved[from];
      copy[field] = moved;
      changed = true;
    }
    next[name] = copy;
  }
  if (!changed) return;
  presets = cleanPresets(next);
  await chrome.storage.local.set({ presets });
}

async function copyMedia(key, file, problems) {
  try {
    await saveMediaFile(key, file);
    return true;
  } catch (e) {
    console.error('tab-rotator copy failed', e);
    problems.push(msg('imageRejected', [file.name, msg('copyFailed') || 'Chrome could not keep a copy of it.']));
    return false;
  }
}

// Copies that no list and no preset names any more are deleted. The originals are not touched.
async function pruneCopies() {
  const keep = new Set((playlist || []).filter(isLocalKey));
  for (const preset of Object.values(presets)) {
    for (const key of (preset && Array.isArray(preset.playlist)) ? preset.playlist : []) {
      if (isLocalKey(key)) keep.add(key);
    }
  }
  await pruneMediaFiles([...keep]).catch((e) => console.error('tab-rotator prune failed', e));
}

async function reloadListed(key) {
  const query = await listedWindowQuery();
  const tabs = await chrome.tabs.query(query).catch(() => []);
  const matches = tabs.filter((tab) => listedKey(tab.url) === key);
  await Promise.all(matches.map((tab) => chrome.tabs.reload(tab.id)));
}

$('addImage').addEventListener('click', () => {
  if (typeof showOpenFilePicker !== 'function') {
    showNote(msg('pickerFailed'));
    return;
  }
  chooseMedia()
    .then(async (handles) => {
      const keys = playlist === null ? currentKeys() : playlist.slice();
      const problems = [];
      const fresh = new Map();
      const replaced = [];
      for (const handle of handles) {
        let file = null;
        try {
          file = await handle.getFile();
        } catch {
          problems.push(msg('fileUnreadable', [handle.name || msg('thatFile')]));
          continue;
        }
        // Every check runs before the row is added. A video also has its length, shape, and playability read here.
        const picture = imageKey(file.name);
        const clip = picture ? null : videoKey(file.name);
        const key = picture || clip;
        let problem = '';
        let length = 0;
        if (picture) problem = imageProblem(file);
        else if (clip) {
          problem = videoProblem(file);
          if (!problem) {
            const read = await readVideo(file);
            problem = read.problem || '';
            length = read.seconds || 0;
          }
        } else problem = msg('mediaType') || 'Use a JPEG, PNG, GIF, or WebP image, or an MP4, MOV, or WebM video.';
        if (problem || !key) {
          problems.push(msg('imageRejected', [file.name, problem || msg('imageType')]));
          continue;
        }
        if (keys.includes(key)) replaced.push({ file, key, length });
        else fresh.set(key, { file, length });
      }
      if (keys.length + fresh.size > MAX_LIST) {
        problems.unshift(listNote('listAddDenied', `That would go past ${MAX_LIST} pages, so it was not added.`));
      } else {
        if (fresh.size || replaced.length) showNote(msg('working'));
        for (const [key, item] of fresh) {
          // The copy is what the slide shows. A row is not added without one.
          if (!(await copyMedia(key, item.file, problems))) continue;
          // The seconds start at the clip length. The row can be lowered from there.
          if (item.length) {
            await saveVideoLength(key, item.length);
            times[key] = item.length;
          }
          keys.push(key);
        }
        const added = keys.filter((key) => fresh.has(key));
        if (added.length) {
          aimPage(keys.length - 1);
          await commitList(keys, { open: added });
        }
      }
      let retimed = false;
      for (const item of replaced) {
        if (!(await copyMedia(item.key, item.file, problems))) continue;
        if (item.length) {
          // The file changed. Keep a lower time the user chose, but never more than the new clip.
          await saveVideoLength(item.key, item.length);
          times[item.key] = times[item.key] === undefined ? item.length : Math.min(times[item.key], item.length);
          retimed = true;
        }
        await reloadListed(item.key);
      }
      if (retimed) {
        await chrome.storage.local.set({ tabTimes: times });
        await renderTabs();
      }
      if (!problems.length) showNote('');
      else if (problems.length === 1) showNote(problems[0]);
      else showNote(`${problems[0]} ${problems.length - 1 === 1 ? msg('skippedOne') : msg('skippedMany', [String(problems.length - 1)])}`);
    })
    .catch((e) => {
      if (e && e.name === 'AbortError') return;
      console.error('tab-rotator tabs failed', e);
      showNote(msg('imagesFailed'));
    });
});

$('addTab').addEventListener('submit', (event) => {
  event.preventDefault();
  const raw = addUrl.value.trim();
  const key = tabKey(raw.includes('://') ? raw : `https://${raw}`);
  if (!key) {
    showTabStatus(msg('enterAddress') || 'Enter a web address, such as example.com.');
    return;
  }
  const keys = playlist === null ? currentKeys() : playlist.slice();
  if (!keys.includes(key)) {
    if (keys.length >= MAX_LIST) {
      showNote(listNote('listAddDenied', `That would go past ${MAX_LIST} pages, so it was not added.`));
      return;
    }
    keys.push(key);
    aimPage(keys.length - 1);
  }
  showNote('');
  commitList(keys, { open: key })
    .then(() => {
      if (consented) addUrl.value = '';
    })
    .catch((e) => console.error('tab-rotator tabs failed', e));
});

$('consentAllow').addEventListener('click', () => {
  allowList().catch((e) => console.error('tab-rotator tabs failed', e));
});

$('consentCancel').addEventListener('click', () => {
  cancelList().catch((e) => console.error('tab-rotator tabs failed', e));
});

$('tabPrev').addEventListener('click', () => {
  if (tabPage <= 0) return;
  tabPage -= 1;
  showTabPage();
});

$('tabNext').addEventListener('click', () => {
  const pages = Math.ceil(tabList.querySelectorAll('.tabrow').length / TAB_PAGE);
  if (tabPage >= pages - 1) return;
  tabPage += 1;
  showTabPage();
});

$('resetTabs').addEventListener('click', () => {
  resetList().catch((e) => console.error('tab-rotator tabs failed', e));
});

$('savePresetForm').addEventListener('submit', (event) => {
  event.preventDefault();
  savePreset().catch((e) => console.error('tab-rotator tabs failed', e));
});

$('presetPick').addEventListener('change', () => renderPresets());

$('loadPreset').addEventListener('click', () => {
  loadPreset().catch((e) => console.error('tab-rotator tabs failed', e));
});

$('deletePreset').addEventListener('click', () => {
  deletePreset().catch((e) => console.error('tab-rotator tabs failed', e));
});
$('saveFile').addEventListener('click', saveConfigFile);
$('loadFile').addEventListener('click', () => $('configFile').click());
$('configFile').addEventListener('change', () => loadConfigFile($('configFile').files[0]));

function keptFailed(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function failedNote() {
  return msg('tabFailed') || 'Broken page. Trying again on the next pass.';
}

// A page that did not load keeps the same height: grey title, broken link, one line where the address was.
function applyFailed(row) {
  if (row.classList.contains('missing') || !row.querySelector('.mark')) return;
  const down = !!failedTabs[row.dataset.tab];
  row.classList.toggle('failed', down);
  const addr = row.querySelector('.addr');
  const flag = row.querySelector('.flag');
  if (addr) addr.hidden = down;
  if (flag) {
    flag.hidden = !down;
    if (down) {
      const note = failedNote();
      flag.textContent = note;
      flag.title = note;
    } else flag.removeAttribute('title');
  }
  const live = row.querySelector('.mark .live');
  const broken = row.querySelector('.mark .broken');
  if (live) live.hidden = down;
  if (broken) broken.hidden = !down;
}

function paintFailed() {
  for (const row of tabList.querySelectorAll('.tabrow')) applyFailed(row);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.failedPages) {
    failedTabs = keptFailed(changes.failedPages.newValue);
    paintFailed();
    return;
  }
  if (area !== 'local') return;
  if (changes.tabTimesConsent) consented = changes.tabTimesConsent.newValue === true;
  if (changes.perTabTimes) perTabOn = changes.perTabTimes.newValue === true;
  if (changes.playlist && !pendingAction) playlist = cleanPlaylist(changes.playlist.newValue);
  if (changes.presets) {
    presets = cleanPresets(changes.presets.newValue);
    if (document.activeElement !== $('presetName')) renderPresets();
  }
  if (changes.activePreset) {
    activePreset = typeof changes.activePreset.newValue === 'string' ? changes.activePreset.newValue : '';
  }
  if (changes.tabMuted) muted = keptMuted(changes.tabMuted.newValue);
  if (changes.tabTimes) {
    times = keptTimes(changes.tabTimes.newValue);
    for (const row of tabList.querySelectorAll('.tabrow')) {
      const box = row.querySelector('input[type="number"]');
      if (box && document.activeElement !== box) box.value = times[row.dataset.key] !== undefined ? String(times[row.dataset.key]) : '';
    }
  }
  if (changes.windowId) windowId = changes.windowId.newValue;
  if (changes.intervalSec && document.activeElement !== seconds) {
    seconds.value = clampInterval(changes.intervalSec.newValue);
  }
  if (changes.transition && document.activeElement !== transition && TRANSITIONS.includes(changes.transition.newValue)) {
    transition.value = changes.transition.newValue;
  }
  if (changes.transitionSec && document.activeElement !== length) {
    length.value = clampLength(changes.transitionSec.newValue);
  }
  if (changes.randomPool && Array.isArray(changes.randomPool.newValue)) renderPool(changes.randomPool.newValue);
  for (const [key, box] of Object.entries(OPTIONS)) {
    if (changes[key]) box.checked = changes[key].newValue === true;
  }
  if (changes.reloadOnLeave) reloadWanted = changes.reloadOnLeave.newValue === true;
  if (changes.imageBg || changes.whiteImageBg || changes.imageBgCustom) {
    imageBgPick.set(
      changes.imageBg ? changes.imageBg.newValue : imageBgPick.get(),
      changes.whiteImageBg && changes.whiteImageBg.newValue,
      changes.imageBgCustom ? changes.imageBgCustom.newValue : undefined,
    );
  }
  if (changes.hoursWeek && Array.isArray(changes.hoursWeek.newValue)) {
    week = cleanWeek(changes.hoursWeek.newValue, DEFAULT_HOURS.start, DEFAULT_HOURS.end, DEFAULT_HOURS.days);
  }
  renderHours();
  if (changes.tabTimesConsent && consented) consentNotice.hidden = true;
  renderSeconds();
  renderSwitching();
  if (changes.muteAudio || changes.tabMuted) paintSounds();
  if (changes.tabZoom) {
    zooms = cleanZoom(changes.tabZoom.newValue);
    paintZooms();
  }
  if (changes.zoomPerPage) {
    zoomEach.checked = zoomSwitchOn(changes.zoomPerPage.newValue, zooms);
    showZoomColumn();
  }
  if (!pendingAction && !dragKey && (changes.windowId || changes.playlist) && !(document.activeElement && tabList.contains(document.activeElement))) renderTabs();
});

function refreshOpenTabs() {
  if (pendingAction || dragKey) return;
  if (document.activeElement && tabList.contains(document.activeElement)) return;
  renderTabs();
}

chrome.tabs.onCreated.addListener(refreshOpenTabs);
chrome.tabs.onRemoved.addListener(refreshOpenTabs);
chrome.tabs.onUpdated.addListener((id, info) => {
  if (info.title || info.url || info.favIconUrl) refreshOpenTabs();
});

async function init() {
  const s = await chrome.storage.local.get({
    intervalSec: DEFAULT_INTERVAL,
    transition: 'none',
    transitionSec: DEFAULT_LENGTH,
    randomPool: null,
    keepAwake: false,
    fullscreenOnStart: false,
    startOnStartup: false,
    reloadOnLeave: false,
    hideCursor: false,
    imageBg: '',
    imageBgCustom: '',
    whiteImageBg: false,
    perTabTimes: false,
    tabTimes: {},
    tabMuted: {},
    tabZoom: {},
    tabTimesConsent: false,
    playlist: null,
    presets: {},
    activePreset: '',
    windowId: null,
    hoursOn: false,
    hoursStart: DEFAULT_HOURS.start,
    hoursEnd: DEFAULT_HOURS.end,
    hoursDays: DEFAULT_HOURS.days,
    hoursMode: 'basic',
    hoursWeek: null,
    muteAudio: false,
    resistMouse: false,
  });
  windowId = typeof s.windowId === 'number' ? s.windowId : null;
  seconds.value = clampInterval(s.intervalSec);
  if (TRANSITIONS.includes(s.transition)) transition.value = s.transition;
  length.value = clampLength(s.transitionSec);
  for (const [key, box] of Object.entries(OPTIONS)) box.checked = s[key] === true;
  imageBgPick.set(s.imageBg, s.whiteImageBg, s.imageBgCustom);
  reloadWanted = s.reloadOnLeave === true;
  hoursOn.checked = s.hoursOn === true;
  const start = validClock(s.hoursStart, DEFAULT_HOURS.start);
  const end = validClock(s.hoursEnd, DEFAULT_HOURS.end);
  const days = Array.isArray(s.hoursDays) && s.hoursDays.length ? s.hoursDays : DEFAULT_HOURS.days;
  const keepWeek = s.hoursMode === 'advanced' && Array.isArray(s.hoursWeek);
  week = keepWeek ? cleanWeek(s.hoursWeek, start, end, days) : cleanWeek(null, start, end, days);
  if (!keepWeek) chrome.storage.local.set({ hoursMode: 'advanced', hoursWeek: week });
  renderHours();
  consented = s.tabTimesConsent === true;
  perTabOn = s.perTabTimes === true;
  times = keptTimes(s.tabTimes);
  muted = keptMuted(s.tabMuted);
  zooms = cleanZoom(s.tabZoom);
  const zoomFlag = await chrome.storage.local.get('zoomPerPage');
  zoomEach.checked = zoomSwitchOn('zoomPerPage' in zoomFlag ? zoomFlag.zoomPerPage : undefined, zooms);
  if (zoomEach.checked && !('zoomPerPage' in zoomFlag)) chrome.storage.local.set({ zoomPerPage: true });
  showZoomColumn();
  playlist = cleanPlaylist(s.playlist);
  presets = cleanPresets(s.presets);
  activePreset = typeof s.activePreset === 'string' ? s.activePreset : '';
  renderPresets(activePreset);
  renderPool(s.randomPool);
  renderSeconds();
  renderSwitching();
  try {
    failedTabs = keptFailed((await chrome.storage.session.get('failedPages')).failedPages);
  } catch {
    failedTabs = {};
  }
  await renderTabs();
  // Ask Chrome to keep the copies out of storage clean-up. It decides; the answer does not matter here.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await pruneCopies();
}

init();
