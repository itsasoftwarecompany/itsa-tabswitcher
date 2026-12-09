const DEFAULT_INTERVAL = 10;
const MIN_INTERVAL = 1;
const MAX_INTERVAL = 3600;
const DEFAULT_LENGTH = 2;
const TRANSITIONS = ['none', 'random', 'barn-doors', 'blinds', 'blur-fade', 'clock', 'cube', 'diamonds', 'dissolve', 'door', 'fade-black', 'fade-white', 'fall', 'flip', 'iris', 'pinch-whirl', 'push-left', 'push-right', 'push-up', 'shutters', 'slide-left', 'slide-right', 'slide-up', 'slow-zoom', 'split', 'squares', 'swipe-down', 'swipe-left', 'swipe-right', 'swipe-up', 'zoom-in', 'zoom-out'];

const input = document.getElementById('seconds');
const transition = document.getElementById('transition');
const length = document.getElementById('length');
const lengthLabel = document.getElementById('lengthLabel');
const button = document.getElementById('toggle');
const OPTIONS = {
  keepAwake: document.getElementById('keepAwake'),
  fullscreenOnStart: document.getElementById('fullscreenOnStart'),
  hideCursor: document.getElementById('hideCursor'),
};
const imageBgPick = mountImageBg(document.getElementById('imageBgPick'), (hex, custom) => {
  const update = { imageBg: hex };
  if (custom) update.imageBgCustom = custom;
  chrome.storage.local.set(update);
});

let running = false;

function clampInterval(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_INTERVAL;
  return Math.min(MAX_INTERVAL, Math.max(MIN_INTERVAL, n));
}

function chosenTransition() {
  return TRANSITIONS.includes(transition.value) ? transition.value : 'none';
}

function clampLength(value) {
  const n = Math.round(Number(value) * 2) / 2;
  if (!Number.isFinite(n)) return DEFAULT_LENGTH;
  return Math.min(10, Math.max(1, n));
}

function renderLength() {
  const none = transition.value === 'none';
  length.disabled = none;
  lengthLabel.classList.toggle('muted', none);
}

function optionState() {
  return {
    keepAwake: OPTIONS.keepAwake.checked,
    fullscreenOnStart: OPTIONS.fullscreenOnStart.checked,
    hideCursor: OPTIONS.hideCursor.checked,
  };
}

function render() {
  button.textContent = running ? msg('stop') : msg('start');
  button.classList.toggle('running', running);
}

// Switching needs access to the pages it shows. Until Chrome has granted it, Start explains it and asks Chrome.
const ALL_SITES = { origins: ['<all_urls>'] };
let siteAccess = false;

async function refreshAccess() {
  siteAccess = await chrome.permissions.contains(ALL_SITES).catch(() => false);
}

// Before Chrome's own prompt, a short note says what the access is for. Continue asks Chrome; Not now closes the note.
const accessDialog = document.getElementById('accessDialog');

function showAccessDialog() {
  accessDialog.showModal();
  document.body.style.minHeight = `${Math.ceil(accessDialog.scrollHeight + 28)}px`;
  document.getElementById('accessContinue').focus();
}

function closeAccessDialog() {
  accessDialog.close();
  document.body.style.minHeight = '';
}

function start() {
  if (!siteAccess) {
    showAccessDialog();
    return Promise.resolve();
  }
  return begin(false);
}

async function begin(ask) {
  // Chrome only shows its prompt during a click, so the request goes out before anything else waits.
  const request = ask ? chrome.permissions.request(ALL_SITES).catch(() => false) : null;
  const intervalSec = clampInterval(input.value);
  input.value = intervalSec;
  const win = await chrome.windows.getCurrent();
  length.value = clampLength(length.value);
  const settings = {
    intervalSec,
    windowId: win.id,
    transition: chosenTransition(),
    transitionSec: clampLength(length.value),
    ...optionState(),
  };
  if (request) {
    // The popup can close while Chrome asks. The service worker starts switching from these settings once access is granted.
    await chrome.storage.session.set({ pendingStart: { ...settings, at: Date.now() } });
    await request;
    await chrome.runtime.sendMessage({ type: 'start-pending' }).catch(() => {});
    window.close();
    return;
  }
  await chrome.storage.local.set({ running: true, ...settings, startRequest: Date.now() });
  window.close();
}

async function stop() {
  await chrome.storage.local.set({ running: false });
}

async function openAdvanced() {
  await chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
  window.close();
}

async function openGuide() {
  await chrome.tabs.create({ url: chrome.runtime.getURL('about.html') });
  window.close();
}

button.addEventListener('click', () => (running ? stop() : start()));

document.getElementById('accessContinue').addEventListener('click', () => {
  closeAccessDialog();
  begin(true);
});
// Not now backs out: nothing starts and nothing is saved, so the next Start explains again.
document.getElementById('accessLater').addEventListener('click', closeAccessDialog);
accessDialog.addEventListener('cancel', () => {
  document.body.style.minHeight = '';
});
chrome.permissions.onAdded.addListener(refreshAccess);
chrome.permissions.onRemoved.addListener(refreshAccess);
refreshAccess();

document.getElementById('advanced').addEventListener('click', () => {
  openAdvanced().catch((e) => console.error('tab-rotator options failed', e));
});

document.getElementById('help').addEventListener('click', (e) => {
  e.preventDefault();
  openGuide().catch((err) => console.error('tab-rotator guide failed', err));
});

input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    start();
  }
});

function stepNumber(input, dir) {
  if (input.disabled) return;
  const step = Number(input.step) || 1;
  const current = Number(input.value);
  const base = Number.isFinite(current) ? current : Number(input.min) || 0;
  input.value = String(base + dir * step);
  input.dispatchEvent(new Event('change'));
}

for (const button of document.querySelectorAll('.spin button')) {
  const field = document.getElementById(button.dataset.for);
  const dir = Number(button.dataset.min);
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
    stepNumber(field, dir);
    delay = setTimeout(() => {
      repeat = setInterval(() => stepNumber(field, dir), 80);
    }, 400);
  });
  button.addEventListener('mouseup', stop);
  button.addEventListener('mouseleave', stop);
  button.addEventListener('click', () => {
    if (fromMouse) {
      fromMouse = false;
      return;
    }
    stepNumber(field, dir);
  });
}

input.addEventListener('change', () => {
  const intervalSec = clampInterval(input.value);
  input.value = intervalSec;
  chrome.storage.local.set({ intervalSec });
});

transition.addEventListener('change', () => {
  chrome.storage.local.set({ transition: chosenTransition() });
  renderLength();
});

length.addEventListener('change', () => {
  length.value = clampLength(length.value);
  chrome.storage.local.set({ transitionSec: clampLength(length.value) });
});

for (const [key, box] of Object.entries(OPTIONS)) {
  box.addEventListener('change', () => chrome.storage.local.set({ [key]: box.checked }));
}

const POOL = TRANSITIONS.filter((id) => id !== 'none' && id !== 'random');
const helpDialog = document.getElementById('helpDialog');
const previewBox = document.getElementById('helpPreview');
const previewFrame = document.getElementById('previewFrame');
const previewEffect = document.getElementById('previewEffect');
const previewPlay = document.getElementById('previewPlay');
const PREVIEW_PAGES = [
  { label: msg('page1') || 'Page 1', color: '#d9473b' },
  { label: msg('page2') || 'Page 2', color: '#2f6fdb' },
];
let previewShown = 0;
let previewRun = 0;
let previewReady = false;

function effectName(id) {
  return msg(`fx_${id.replaceAll('-', '_')}`) || id;
}

function fitHelp() {
  if (!helpDialog.open) {
    document.body.style.minHeight = '';
    return;
  }
  document.body.style.minHeight = `${Math.ceil(helpDialog.scrollHeight + 28)}px`;
}

function openTransitionHelp() {
  document.getElementById('helpTitle').textContent = msg('transition');
  const intro = document.getElementById('helpIntro');
  intro.hidden = false;
  intro.textContent = msg('helpTransitionIntro');
  const card = document.createElement('div');
  card.className = 'help-card';
  const heading = document.createElement('h3');
  heading.textContent = msg('fx_none');
  const copy = document.createElement('p');
  copy.textContent = msg('helpPopupNone') || 'An instant cut, with no animation.';
  card.append(heading, copy);
  document.getElementById('helpCards').replaceChildren(card);
  previewBox.hidden = false;
  if (previewFrame.getAttribute('src') !== 'preview.html') previewFrame.src = 'preview.html';
  if (!previewEffect.options.length) {
    for (const id of POOL) previewEffect.append(new Option(effectName(id), id));
  }
  const current = chosenTransition();
  previewEffect.value = POOL.includes(current) ? current : POOL[0];
  helpDialog.showModal();
  document.getElementById('helpDone').focus();
  fitHelp();
}

function openImageBgHelp() {
  document.getElementById('helpTitle').textContent = msg('imageBg') || 'Background color';
  const intro = document.getElementById('helpIntro');
  intro.textContent = '';
  intro.hidden = true;
  const card = document.createElement('div');
  card.className = 'help-card';
  const copy = document.createElement('p');
  copy.textContent = msg('helpPopupImageBg') || 'The color behind a picture or video, and the gaps in Flip and Cube transitions.';
  card.append(copy);
  document.getElementById('helpCards').replaceChildren(card);
  previewBox.hidden = true;
  stopPreview();
  helpDialog.showModal();
  document.getElementById('helpDone').focus();
  fitHelp();
}

function previewImage(page) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="${page.color}"/><text x="160" y="90" fill="#fff" font-family="system-ui, sans-serif" font-size="30" font-weight="600" text-anchor="middle" dominant-baseline="central">${page.label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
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
  previewFrame.contentWindow.postMessage({
    type: 'transition-run',
    id: previewRun,
    from: previewImage(PREVIEW_PAGES[from]),
    to: previewImage(PREVIEW_PAGES[to]),
    effect: previewEffect.value,
    duration: clampLength(length.value) * 1000,
  }, location.origin);
}

function stopPreview() {
  previewReady = false;
  previewRun += 1;
  previewShown = 0;
  if (previewFrame.getAttribute('src') === 'preview.html') previewFrame.src = 'about:blank';
}

document.getElementById('transitionHelp').addEventListener('click', openTransitionHelp);
document.getElementById('imageBgHelp').addEventListener('click', () => {
  const menu = document.querySelector('#imageBgPick .bgpick-menu');
  const opener = document.querySelector('#imageBgPick .bgpick-btn');
  if (menu) menu.hidden = true;
  if (opener) opener.setAttribute('aria-expanded', 'false');
  openImageBgHelp();
});
document.getElementById('helpDone').addEventListener('click', () => helpDialog.close());
helpDialog.addEventListener('click', (event) => {
  if (event.target === helpDialog) helpDialog.close();
});
helpDialog.addEventListener('close', () => {
  stopPreview();
  fitHelp();
});
previewFrame.addEventListener('load', () => {
  if (previewFrame.getAttribute('src') !== 'preview.html') return;
  previewReady = true;
  showPreviewPage(0);
  setTimeout(playPreview, 500);
});
previewPlay.addEventListener('click', playPreview);
previewEffect.addEventListener('change', playPreview);
window.addEventListener('message', (event) => {
  if (event.source !== previewFrame.contentWindow || event.origin !== location.origin) return;
  const data = event.data;
  if (!data || data.type !== 'preview-done' || data.id !== previewRun || data.ok !== true) return;
  showPreviewPage(1 - previewShown);
  previewFrame.contentWindow.postMessage({ type: 'transition-clear' }, location.origin);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.running) {
    running = changes.running.newValue === true;
    render();
  }
  if (changes.intervalSec && document.activeElement !== input) {
    input.value = clampInterval(changes.intervalSec.newValue);
  }
  if (changes.transition && document.activeElement !== transition && TRANSITIONS.includes(changes.transition.newValue)) {
    transition.value = changes.transition.newValue;
  }
  if (changes.transitionSec && document.activeElement !== length) {
    length.value = clampLength(changes.transitionSec.newValue);
  }
  for (const [key, box] of Object.entries(OPTIONS)) {
    if (changes[key]) box.checked = changes[key].newValue === true;
  }
  if (changes.imageBg || changes.whiteImageBg || changes.imageBgCustom) {
    imageBgPick.set(
      changes.imageBg ? changes.imageBg.newValue : imageBgPick.get(),
      changes.whiteImageBg && changes.whiteImageBg.newValue,
      changes.imageBgCustom ? changes.imageBgCustom.newValue : undefined,
    );
  }
  if (changes.transition || changes.transitionSec) renderLength();
});

chrome.storage.local.get({
  running: false,
  intervalSec: DEFAULT_INTERVAL,
  transition: 'none',
  transitionSec: DEFAULT_LENGTH,
  keepAwake: false,
  fullscreenOnStart: false,
  hideCursor: false,
  imageBg: '',
  imageBgCustom: '',
  whiteImageBg: false,
}).then((state) => {
  running = state.running === true;
  input.value = clampInterval(state.intervalSec);
  if (TRANSITIONS.includes(state.transition)) transition.value = state.transition;
  length.value = clampLength(state.transitionSec);
  for (const [key, box] of Object.entries(OPTIONS)) box.checked = state[key] === true;
  imageBgPick.set(state.imageBg, state.whiteImageBg, state.imageBgCustom);
  render();
  renderLength();
});
