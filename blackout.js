// Outside the hours of operation every tab in the switching window is covered in black.
// This runs at document_start, so a page that reloads itself overnight is covered before it can paint.
(() => {
// A copy left over from before the extension was reloaded steps aside when a new one arrives.
const RESET_EVENT = 'itsa-blackout-reset';
document.dispatchEvent(new Event(RESET_EVENT));

if (window !== window.top || globalThis.__itsaBlackout) return;
globalThis.__itsaBlackout = true;

let cover = null;
let watch = null;
let hiding = false; // fading back up
let lastPoint = null;
let lastSent = 0;

function alive() {
  try {
    if (chrome.runtime && chrome.runtime.id) return true;
  } catch {
    // The extension was reloaded or removed; this copy is orphaned.
  }
  teardown();
  return false;
}

function mount(node) {
  const parent = document.documentElement;
  if (parent) {
    parent.append(node);
  } else {
    document.addEventListener('readystatechange', () => document.documentElement && document.documentElement.append(node), { once: true });
  }
}

function show(fadeMs) {
  if (cover) {
    // Already black, or fading to black: leave it be. Only a fade back up is undone.
    if (hiding) {
      cover.getAnimations().forEach((a) => a.cancel());
      cover.style.opacity = '1';
      cover.style.pointerEvents = 'auto';
      cover.style.cursor = 'none';
      hiding = false;
    }
    return;
  }
  cover = document.createElement('div');
  cover.style.cssText = 'all:initial;position:fixed;left:0;top:0;width:100vw;height:100vh;background:#000;z-index:2147483647;pointer-events:auto;cursor:none;opacity:1;';
  cover.addEventListener('mousemove', onCoverMouse);
  cover.addEventListener('pointerdown', onCoverPointer);
  mount(cover);
  // Keys go to the page, not the cover, so listen on the document while the screen is black.
  document.addEventListener('keydown', onCoverKey, true);
  if (fadeMs > 0) {
    const fade = cover.animate([{ opacity: 0 }, { opacity: 1 }], { duration: fadeMs, easing: 'ease-in-out' });
    fade.finished.catch(() => {});
  }
  // An extension that is turned off or removed while the screen is black must not leave it black.
  watch = setInterval(alive, 3000);
}

// A move, click, or key while the screen is black asks the service worker to bring the page back.
function reportCoverInput(kind) {
  const now = Date.now();
  if (now - lastSent < 300) return;
  lastSent = now;
  if (!alive()) return;
  chrome.runtime.sendMessage({ type: 'activity', kind }).catch(() => {});
}

function onCoverMouse(event) {
  if (!cover || !event.isTrusted) return;
  const dx = event.screenX - (lastPoint ? lastPoint.x : event.screenX);
  const dy = event.screenY - (lastPoint ? lastPoint.y : event.screenY);
  const point = { x: event.screenX, y: event.screenY };
  if (!lastPoint) {
    lastPoint = point;
    return;
  }
  lastPoint = point;
  if (dx * dx + dy * dy < 64) return;
  reportCoverInput('mouse');
}

function onCoverKey(event) {
  if (!cover || event.repeat || !event.isTrusted) return;
  reportCoverInput('key');
}

function onCoverPointer(event) {
  if (!cover || !event.isTrusted) return;
  reportCoverInput('mouse');
}

function removeCover() {
  clearInterval(watch);
  watch = null;
  hiding = false;
  lastPoint = null;
  document.removeEventListener('keydown', onCoverKey, true);
  if (cover) cover.remove();
  cover = null;
}

function hide(fadeMs) {
  if (!cover) return;
  const node = cover;
  // Stop blocking the page as soon as it is asked to come back, so a click is not lost in the fade.
  node.style.pointerEvents = 'none';
  node.style.cursor = 'auto';
  if (fadeMs <= 0) return removeCover();
  hiding = true;
  const fade = node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fadeMs, easing: 'ease-in-out', fill: 'forwards' });
  fade.finished.then(() => {
    if (cover === node) removeCover();
  }, () => {});
}

function onMessage(msg, sender, sendResponse) {
  if (!alive() || !msg || msg.type !== 'blackout') return;
  const fadeMs = Math.min(10000, Math.max(0, Number(msg.fadeMs) || 0));
  if (msg.on) show(fadeMs);
  else hide(fadeMs);
  sendResponse(true);
}

function teardown() {
  removeCover();
  document.removeEventListener(RESET_EVENT, teardown);
  try {
    chrome.runtime.onMessage.removeListener(onMessage);
  } catch {
    // Already gone with the extension.
  }
  delete globalThis.__itsaBlackout;
}

document.addEventListener(RESET_EVENT, teardown);
chrome.runtime.onMessage.addListener(onMessage);

// A page that loads while the hours are closed asks whether it should start black.
chrome.runtime.sendMessage({ type: 'blackout-query' }).then((on) => {
  if (on === true) show(0);
}, () => {});
})();
