// Each injection gets its own scope. A top-level const would throw when the script is injected a second time.
(() => {
// A copy left over from before the extension was reloaded steps aside when a new one arrives.
const RESET_EVENT = 'itsa-tab-switcher-reset';
document.dispatchEvent(new Event(RESET_EVENT));

// Second injection (manifest plus an explicit one) must not add another copy.
if (!globalThis.__itsaTabSwitcher) {
globalThis.__itsaTabSwitcher = true;
let dead = false;

function alive() {
  if (dead) return false;
  try {
    if (chrome.runtime && chrome.runtime.id) return true;
  } catch {
    // The extension was reloaded or removed; this copy is orphaned.
  }
  teardown();
  return false;
}

// The Preview in the Random help runs this same file inside a frame of the options page (preview.html).
// Pages on the web cannot have this protocol, so a site cannot turn this on.
const PREVIEW = location.protocol === 'chrome-extension:' && location.pathname.endsWith('/preview.html');

// Only the top frame plays transitions. Every frame can hide the pointer.
const TOP = window === window.top || PREVIEW;

let cursorStyle = null;
let notice = null;
let noticeLabel = null;
let deck = null;
let holdButton = null;

function controlLabel(key, english) {
  try {
    return chrome.i18n.getMessage(key) || english;
  } catch {
    return english;
  }
}

// White marks on a clear button. Same shapes as deck controls: previous, next, pause, play.
function controlIcon(kind) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const add = (name, attrs) => {
    const el = document.createElementNS(ns, name);
    for (const [attr, value] of Object.entries(attrs)) el.setAttribute(attr, value);
    svg.append(el);
  };
  if (kind === 'prev') {
    add('rect', { x: '4', y: '5', width: '2.6', height: '14' });
    add('path', { d: 'M19.5 5v14L8 12z' });
  } else if (kind === 'next') {
    add('path', { d: 'M4.5 5v14L16 12z' });
    add('rect', { x: '17.4', y: '5', width: '2.6', height: '14' });
  } else if (kind === 'hold') {
    add('rect', { x: '6', y: '5', width: '3.6', height: '14' });
    add('rect', { x: '14.4', y: '5', width: '3.6', height: '14' });
  } else {
    add('path', { d: 'M7 4.5v15L19.5 12z' });
  }
  return svg;
}

function onDeck(event) {
  if (!deck) return false;
  return event.target === deck || (typeof event.composedPath === 'function' && event.composedPath().includes(deck));
}

function showDeck(pinned) {
  if (!deck?.isConnected) {
    deck = document.createElement('div');
    deck.style.cssText = [
      'all: initial',
      'position: fixed',
      'right: 40px',
      'bottom: 24px',
      'z-index: 2147483647',
      'pointer-events: none',
    ].join('; ');
    const root = deck.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = [
      '.bar { display: flex; gap: 10px; padding: 8px; background: rgba(20, 20, 20, 0.78); border-radius: 999px; pointer-events: auto; }',
      'button { all: unset; box-sizing: border-box; width: 52px; height: 52px; border-radius: 50%; border: 2.5px solid #fff; display: grid; place-items: center; cursor: pointer; color: #fff; }',
      'button:hover, button:focus-visible { background: rgba(255, 255, 255, 0.18); }',
      'button:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }',
      'button.hold.is-held { background: #b71c1c; }',
      'button.hold.is-held:hover, button.hold.is-held:focus-visible { background: #8e1616; }',
      'svg { width: 22px; height: 22px; display: block; fill: currentColor; }',
    ].join('\n');
    const bar = document.createElement('div');
    bar.className = 'bar';
    const buttons = [
      ['prev', 'controlPrev', 'Previous page'],
      ['next', 'controlNext', 'Next page'],
      ['hold', 'controlHold', 'Pause'],
      ['play', 'controlPlay', 'Play'],
    ];
    for (const [action, key, english] of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = action;
      button.setAttribute('aria-label', controlLabel(key, english));
      if (action === 'hold') holdButton = button;
      button.append(controlIcon(action));
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!alive()) return;
        try {
          chrome.runtime.sendMessage({ type: 'transport', action }).catch(() => {});
        } catch {
          teardown();
        }
      });
      bar.append(button);
    }
    root.append(style, bar);
  }
  if (holdButton) {
    holdButton.classList.toggle('is-held', pinned === true);
    holdButton.setAttribute('aria-pressed', pinned === true ? 'true' : 'false');
  }
  // Last in the page, at the top layer, so a transition or a site overlay cannot cover the buttons.
  (document.documentElement || document.body).append(deck);
}

function setStatus(text, controls, pinned) {
  if (!TOP) return;
  const label = typeof text === 'string' ? text.trim() : '';
  if (!label) {
    notice?.remove();
    notice = null;
    noticeLabel = null;
    deck?.remove();
    deck = null;
    holdButton = null;
    return;
  }
  if (!notice?.isConnected) {
    notice = document.createElement('div');
    notice.style.cssText = [
      'all: initial',
      'display: block',
      'position: fixed',
      'top: 16px',
      'right: 40px',
      'z-index: 2147483647',
      'pointer-events: none',
    ].join('; ');
    const root = notice.attachShadow({ mode: 'closed' });
    noticeLabel = document.createElement('div');
    noticeLabel.style.cssText = [
      'font: 600 18px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif',
      'color: #fff',
      'background: rgba(20, 20, 20, 0.78)',
      'padding: 8px 17px',
      'border-radius: 999px',
    ].join('; ');
    root.append(noticeLabel);
    (document.documentElement || document.body).append(notice);
  }
  noticeLabel.textContent = label;
  if (controls) showDeck(pinned === true);
  else {
    deck?.remove();
    deck = null;
    holdButton = null;
  }
}

function setCursorHidden(hidden) {
  if (!hidden) {
    cursorStyle?.remove();
    cursorStyle = null;
    return;
  }
  if (cursorStyle?.isConnected) return;
  cursorStyle = document.createElement('style');
  cursorStyle.textContent = 'html, html * { cursor: none !important; }';
  (document.head || document.documentElement).append(cursorStyle);
}

const MOVE_PX = 8;
let resistMouse = false;
let lastPoint = null;
let lastSent = 0;
// A tab becoming visible, and the transition pictures moving under a still cursor, both produce
// mousemove events. Ignore the pointer until the page has settled. A key still counts immediately.
let mouseReadyAt = document.visibilityState === 'visible' ? Date.now() + 500 : 0;

function quietMouse(ms) {
  mouseReadyAt = Math.max(mouseReadyAt, Date.now() + ms);
  lastPoint = null;
}

function movedEnough(event) {
  let point;
  try {
    point = { x: event.screenX, y: event.screenY };
  } catch {
    teardown();
    return false;
  }
  if (!lastPoint) {
    lastPoint = point;
    return false;
  }
  const dx = point.x - lastPoint.x;
  const dy = point.y - lastPoint.y;
  if (dx * dx + dy * dy < MOVE_PX * MOVE_PX) return false;
  lastPoint = point;
  return true;
}

function reportActivity(kind) {
  // Moving over the preview must not pause the real switching.
  if (PREVIEW) return;
  const now = Date.now();
  if (now - lastSent < 300) return;
  lastSent = now;
  if (!alive()) return;
  try {
    chrome.runtime.sendMessage({ type: 'activity', kind }).catch(() => {});
  } catch {
    teardown();
  }
}

document.addEventListener('mousemove', (event) => {
  if (!alive() || !event.isTrusted || document.visibilityState !== 'visible' || onDeck(event)) return;
  if (Date.now() < mouseReadyAt || stage) return;
  // A picture changing under a still cursor reports a move with no travel.
  if (!event.movementX && !event.movementY) return;
  // With Resist mouse input, a single bump leaves the pointer hidden. It comes back once the pause starts.
  if (!resistMouse) setCursorHidden(false);
  if (movedEnough(event)) reportActivity('mouse');
}, true);

document.addEventListener('keydown', (event) => {
  if (!alive() || event.repeat || !event.isTrusted || onDeck(event)) return;
  if (document.visibilityState !== 'visible') return;
  setCursorHidden(false);
  reportActivity('key');
}, true);

let stage = null;
let baseImage = null;
let onCovered = null;
let safetyTimer = null;
let ownShot = null;
let arrival = null;
const ARRIVAL_FADE_MS = 200;

function clearTransition() {
  clearTimeout(safetyTimer);
  safetyTimer = null;
  const pending = onCovered;
  onCovered = null;
  if (pending) pending(false);
  stage?.remove();
  stage = null;
  quietMouse(500);
}

function mount() {
  (document.documentElement || document.body).append(stage);
}

function covered(token) {
  if (stage !== token || !onCovered) return;
  const done = onCovered;
  onCovered = null;
  // The service worker clears this after switching. Never leave the incoming picture over a live page.
  safetyTimer = setTimeout(() => {
    if (stage === token) clearTransition();
  }, 4000);
  done(true);
}

function makeShot(image) {
  const root = newStage();
  const shot = document.createElement('div');
  shot.style.cssText = 'position: absolute; inset: 0; background-position: center; background-size: 100% 100%; background-repeat: no-repeat;';
  shot.style.backgroundImage = `url("${image}")`;
  root.append(shot);
  mount();
  return { shot, root };
}

// The incoming picture sits at the bottom. Effects animate the outgoing picture away above it.
// 100vw and 100vh include the scrollbar, like the screenshot does, so the picture is never squeezed.
function newStage() {
  stage?.remove();
  stage = document.createElement('div');
  stage.style.cssText = [
    'all: initial',
    'display: block',
    'position: fixed',
    'left: 0',
    'top: 0',
    'width: 100vw',
    'height: 100vh',
    // The maximum, like the anchor ads some sites pin to the bottom. On a tie the later element wins,
    // and this one is added last. Below it, the ad would show through and stay in Chrome's last frame.
    'z-index: 2147483647',
    'pointer-events: none',
    'overflow: hidden',
    'will-change: transform',
    'contain: strict',
  ].join('; ');
  // Closed, because the layers hold pictures of other tabs. The page's own scripts must not be able to read them.
  const root = stage.attachShadow({ mode: 'closed' });
  if (baseImage) {
    const base = document.createElement('div');
    base.style.cssText = 'position: absolute; inset: 0; background-size: 100% 100%; background-repeat: no-repeat;';
    base.style.backgroundImage = `url("${baseImage}")`;
    root.append(base);
  }
  return root;
}

function pictureLayer(image) {
  const el = document.createElement('div');
  el.style.cssText = 'position: absolute; inset: 0; background-size: 100% 100%; background-repeat: no-repeat;';
  el.style.backgroundImage = `url("${image}")`;
  return el;
}

// Push moves both pictures together. Slide covers the still outgoing picture with the incoming one.
// Left brings the next page in from the right. Right brings it in from the left. Up brings it in from the bottom.
function playPush(from, duration, direction) {
  const vertical = direction === 'up';
  const incomingFrom = direction === 'left' || direction === 'up' ? '100%' : '-100%';
  const outgoingTo = direction === 'left' || direction === 'up' ? '-100%' : '100%';
  const move = vertical ? 'translateY' : 'translateX';
  const root = newStage();
  const incoming = root.firstElementChild;
  const outgoing = pictureLayer(from);
  incoming.style.transform = `${move}(${incomingFrom})`;
  root.append(outgoing);
  mount();
  const token = stage;
  const opts = { duration, easing: 'ease-in-out', fill: 'forwards' };
  incoming.animate([{ transform: `${move}(${incomingFrom})` }, { transform: `${move}(0)` }], opts);
  finish(outgoing.animate([{ transform: `${move}(0)` }, { transform: `${move}(${outgoingTo})` }], opts), token);
  setTimeout(() => covered(token), duration + 200);
}

function playSlide(from, duration, direction) {
  const vertical = direction === 'up' || direction === 'down';
  const incomingFrom = direction === 'left' || direction === 'up' ? '100%' : '-100%';
  const move = vertical ? 'translateY' : 'translateX';
  const root = newStage();
  const incoming = root.firstElementChild;
  incoming.style.transform = `${move}(${incomingFrom})`;
  root.insertBefore(pictureLayer(from), incoming);
  mount();
  const token = stage;
  finish(incoming.animate(
    [{ transform: `${move}(${incomingFrom})` }, { transform: `${move}(0)` }],
    { duration, easing: 'ease-in-out', fill: 'forwards' },
  ), token);
  setTimeout(() => covered(token), duration + 200);
}

// Zoom in grows the next page from the middle until it covers the current page, which stays still.
function playZoomIn(from, duration) {
  const root = newStage();
  const incoming = root.firstElementChild;
  root.insertBefore(pictureLayer(from), incoming);
  incoming.style.transformOrigin = '50% 50%';
  incoming.style.transform = 'scale(0.12)';
  mount();
  const token = stage;
  finish(incoming.animate(
    [{ transform: 'scale(0.12)' }, { transform: 'scale(1)' }],
    { duration, easing: 'ease-out', fill: 'forwards' },
  ), token);
  setTimeout(() => covered(token), duration + 200);
}

// Flip and Cube turn the pictures in 3D, so the screen behind them shows while they turn. Background color fills it,
// on a web page, a picture, a video, and the Preview alike. Black is the default. Only the top frame plays
// transitions, so only the top frame reads the color.
// Six hex digits, as imageBackdrop() in images.js reads them. A web page does not load that file.
function backdropColor(value, whiteImageBg) {
  const hex = typeof value === 'string' ? value.trim().toLowerCase().replace(/^(?=[0-9a-f]{6}$)/, '#') : '';
  if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
  return whiteImageBg === true ? '#ffffff' : '#000000';
}
let transitionBackdrop = '#000000';
if (TOP) {
  const readBackdrop = () => chrome.storage.local.get({ imageBg: '', whiteImageBg: false })
    .then((s) => { transitionBackdrop = backdropColor(s.imageBg, s.whiteImageBg); })
    .catch(() => {});
  readBackdrop();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.imageBg || changes.whiteImageBg)) readBackdrop();
  });
}

function newStage3d(from) {
  const root = newStage();
  const incoming = root.firstElementChild;
  const scene = document.createElement('div');
  scene.style.cssText = `position: absolute; inset: 0; background: ${transitionBackdrop}; perspective: 200vw; overflow: hidden;`;
  const outgoing = pictureLayer(from);
  for (const layer of [incoming, outgoing]) layer.style.backfaceVisibility = 'hidden';
  scene.append(incoming, outgoing);
  root.append(scene);
  return { scene, incoming, outgoing };
}

// Flip turns the outgoing page away like a card, edge on at the halfway point, then turns the incoming page into view.
function playFlip(from, duration) {
  const { incoming, outgoing } = newStage3d(from);
  const hidden = 'rotateY(-90deg) scale(0.86)';
  incoming.style.transform = hidden;
  mount();
  const token = stage;
  outgoing.animate(
    [
      { transform: 'rotateY(0deg) scale(1)', offset: 0, easing: 'ease-in' },
      { transform: 'rotateY(90deg) scale(0.86)', offset: 0.5 },
      { transform: 'rotateY(90deg) scale(0.86)', offset: 1 },
    ],
    { duration, fill: 'forwards' },
  );
  finish(incoming.animate(
    [
      { transform: hidden, offset: 0 },
      { transform: hidden, offset: 0.5, easing: 'ease-out' },
      { transform: 'rotateY(0deg) scale(1)', offset: 1 },
    ],
    { duration, fill: 'forwards' },
  ), token);
  setTimeout(() => covered(token), duration + 200);
}

// Cube puts both pages on faces of a cube turning around its center, half a screen behind the glass.
// The outgoing face turns away to the left as the incoming face turns in from the right.
// The cube draws back a little at the halfway point, so its near corner stays on screen.
function playCube(from, duration) {
  const { scene, incoming, outgoing } = newStage3d(from);
  for (const face of [incoming, outgoing]) face.style.transformOrigin = '50% 50% -50vw';
  incoming.style.transform = 'rotateY(90deg)';
  mount();
  const token = stage;
  const opts = { duration, easing: 'ease-in-out', fill: 'forwards' };
  scene.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(0.8)', offset: 0.5 }, { transform: 'scale(1)' }],
    opts,
  );
  outgoing.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-90deg)' }], opts);
  finish(incoming.animate([{ transform: 'rotateY(90deg)' }, { transform: 'rotateY(0deg)' }], opts), token);
  setTimeout(() => covered(token), duration + 200);
}

// Door hinges the current page on its left edge and swings that edge's opposite side away.
// The next page stays flat behind it. Flip turns around the middle. This stays attached to the side.
function playDoor(from, duration) {
  const { incoming, outgoing } = newStage3d(from);
  outgoing.style.transformOrigin = '0% 50%';
  incoming.style.transform = 'none';
  mount();
  const token = stage;
  finish(outgoing.animate(
    [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(90deg)' }],
    { duration, easing: 'ease-in-out', fill: 'forwards' },
  ), token);
  setTimeout(() => covered(token), duration + 200);
}

function finish(animation, token) {
  const end = () => covered(token);
  animation.onfinish = end;
  animation.oncancel = end;
}

function softWipe(shot, axis, duration) {
  const feather = 'transparent 0%, transparent 46%, rgba(0,0,0,0.55) 50%, #000 54%, #000 100%';
  const horizontal = axis === 'left' || axis === 'right';
  const specs = {
    right: { gradient: `linear-gradient(to right, ${feather})`, from: '100% 0', to: '0 0' },
    left: { gradient: `linear-gradient(to left, ${feather})`, from: '0 0', to: '100% 0' },
    down: { gradient: `linear-gradient(to bottom, ${feather})`, from: '0 100%', to: '0 0' },
    up: { gradient: `linear-gradient(to top, ${feather})`, from: '0 0', to: '0 100%' },
  };
  const { gradient, from, to } = specs[axis];
  const size = horizontal ? '300% 100%' : '100% 300%';
  shot.style.maskImage = gradient;
  shot.style.webkitMaskImage = gradient;
  shot.style.maskSize = size;
  shot.style.webkitMaskSize = size;
  shot.style.maskRepeat = 'no-repeat';
  shot.style.webkitMaskRepeat = 'no-repeat';
  finish(shot.animate(
    [{ maskPosition: from, webkitMaskPosition: from }, { maskPosition: to, webkitMaskPosition: to }],
    { duration, easing: 'ease-in-out', fill: 'forwards' },
  ), stage);
}

function playSlats(image, effect, duration) {
  const vertical = effect === 'shutters';
  const count = vertical ? 12 : 8;
  const slatDuration = Math.round(duration * 0.72);
  const stagger = Math.round((duration - slatDuration) / (count - 1));
  const root = newStage();
  const scene = document.createElement('div');
  scene.style.cssText = 'position: absolute; inset: 0; perspective: 1200px;';
  root.append(scene);
  const token = stage;
  const slats = [];
  for (let i = 0; i < count; i += 1) {
    const slat = document.createElement('div');
    const slice = count === 1 ? '0%' : `${(i / (count - 1)) * 100}%`;
    slat.style.cssText = vertical
      ? `position:absolute;top:0;bottom:0;left:${(i / count) * 100}%;width:${100 / count}%;`
      : `position:absolute;left:0;right:0;top:${(i / count) * 100}%;height:${100 / count}%;`;
    slat.style.backgroundImage = `url("${image}")`;
    slat.style.backgroundRepeat = 'no-repeat';
    slat.style.backgroundSize = vertical ? `${count * 100}% 100%` : `100% ${count * 100}%`;
    slat.style.backgroundPosition = vertical ? `${slice} 0` : `0 ${slice}`;
    slat.style.transformOrigin = 'center center';
    slat.style.backfaceVisibility = 'hidden';
    scene.append(slat);
    slats.push(slat);
  }
  mount();
  const open = vertical ? 'rotateY(90deg)' : 'rotateX(90deg)';
  const closed = vertical ? 'rotateY(0deg)' : 'rotateX(0deg)';
  let last = null;
  slats.forEach((slat, i) => {
    last = slat.animate(
      [{ transform: closed, opacity: 1 }, { transform: open, opacity: 0 }],
      { duration: slatDuration, delay: i * stagger, easing: 'ease-in', fill: 'forwards' },
    );
  });
  finish(last, token);
  setTimeout(() => covered(token), duration + 200);
}

// Squares and Diamonds: the outgoing picture is cut into tiles that shrink away, revealing the incoming picture beneath.
// Every tile shows its own slice of the picture at full-screen scale, so the tiles line up with no shift.
// Diamonds are rhombus tiles on a lattice that covers the screen with no gaps at the start.
function squareCells(W, H) {
  const cols = 8;
  const rows = 5;
  const cw = W / cols;
  const ch = H / rows;
  const cells = [];
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      // Sweep diagonally from the top left corner.
      const t = (i / (cols - 1) + j / (rows - 1)) / 2;
      cells.push({ x: i * cw, y: j * ch, w: cw, h: ch, t });
    }
  }
  return cells;
}

function diamondCells(W, H) {
  const cw = W / 8;
  const ch = H / 5;
  const cells = [];
  const maxDist = Math.hypot(W / 2, H / 2);
  // Rhombus centers sit at (m * cw / 2, k * ch / 2) with m and k of the same parity.
  for (let k = -2; k * ch / 2 < H; k += 1) {
    for (let m = -4; m * cw / 2 < W; m += 1) {
      if ((m - k) % 2 !== 0) continue;
      const x = m * cw / 2;
      const y = k * ch / 2;
      const d = Math.hypot(x + cw / 2 - W / 2, y + ch / 2 - H / 2) / maxDist;
      cells.push({ x, y, w: cw, h: ch, t: Math.min(1, d) });
    }
  }
  return cells;
}

// Tiles shrink from scale 1 to 0 over the same share of the length as the slats, with the last one ending at duration.
function playTiles(image, effect, duration) {
  const W = window.innerWidth;
  const H = window.innerHeight;
  const diamond = effect === 'diamonds';
  const cells = diamond ? diamondCells(W, H) : squareCells(W, H);
  const tileDuration = Math.round(duration * 0.72);
  const spread = duration - tileDuration;
  const root = newStage();
  const token = stage;
  const pieces = cells.map((cell) => {
    const el = document.createElement('div');
    el.style.cssText = [
      'position: absolute',
      `left: ${cell.x}px`,
      `top: ${cell.y}px`,
      `width: ${cell.w}px`,
      `height: ${cell.h}px`,
      `background-image: url("${image}")`,
      'background-repeat: no-repeat',
      `background-size: ${W}px ${H}px`,
      `background-position: ${-cell.x}px ${-cell.y}px`,
      diamond ? 'clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%)' : '',
    ].filter(Boolean).join('; ');
    root.append(el);
    return { el, delay: Math.round(cell.t * spread) };
  });
  mount();
  let last = null;
  let lastDelay = -1;
  for (const piece of pieces) {
    const anim = piece.el.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(0)' }],
      { duration: tileDuration, delay: piece.delay, easing: 'ease-in', fill: 'forwards' },
    );
    if (piece.delay >= lastDelay) {
      last = anim;
      lastDelay = piece.delay;
    }
  }
  finish(last, token);
  setTimeout(() => covered(token), duration + 200);
}

function playBarnDoors(image, duration) {
  const root = newStage();
  const token = stage;
  const panels = [
    { edge: 'left:0', mask: 'linear-gradient(to left, transparent, #000 22%)', position: 'left center', to: 'translateX(-110%)' },
    { edge: 'right:0', mask: 'linear-gradient(to right, transparent, #000 22%)', position: 'right center', to: 'translateX(110%)' },
  ];
  const pieces = panels.map((panel) => {
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;top:0;bottom:0;width:58%;${panel.edge};`;
    el.style.backgroundImage = `url("${image}")`;
    el.style.backgroundRepeat = 'no-repeat';
    el.style.backgroundSize = '172.4% 100%';
    el.style.backgroundPosition = panel.position;
    el.style.maskImage = panel.mask;
    el.style.webkitMaskImage = panel.mask;
    root.append(el);
    return { el, to: panel.to };
  });
  mount();
  let last = null;
  pieces.forEach((piece) => {
    last = piece.el.animate(
      [{ transform: 'translateX(0)' }, { transform: piece.to }],
      { duration, easing: 'ease-in-out', fill: 'forwards' },
    );
  });
  finish(last, token);
  setTimeout(() => covered(token), duration + 200);
}

function playSplit(image, duration) {
  const root = newStage();
  const token = stage;
  const panels = [
    { edge: 'top:0', mask: 'linear-gradient(to top, transparent, #000 22%)', position: 'center top', to: 'translateY(-110%)' },
    { edge: 'bottom:0', mask: 'linear-gradient(to bottom, transparent, #000 22%)', position: 'center bottom', to: 'translateY(110%)' },
  ];
  const pieces = panels.map((panel) => {
    const el = document.createElement('div');
    el.style.cssText = `position:absolute;left:0;right:0;height:58%;${panel.edge};`;
    el.style.backgroundImage = `url("${image}")`;
    el.style.backgroundRepeat = 'no-repeat';
    el.style.backgroundSize = '100% 172.4%';
    el.style.backgroundPosition = panel.position;
    el.style.maskImage = panel.mask;
    el.style.webkitMaskImage = panel.mask;
    root.append(el);
    return { el, to: panel.to };
  });
  mount();
  let last = null;
  pieces.forEach((piece) => {
    last = piece.el.animate(
      [{ transform: 'translateY(0)' }, { transform: piece.to }],
      { duration, easing: 'ease-in-out', fill: 'forwards' },
    );
  });
  finish(last, token);
  setTimeout(() => covered(token), duration + 200);
}

function ensureIrisProperty() {
  if (document.getElementById('itsa-iris-prop')) return;
  const style = document.createElement('style');
  style.id = 'itsa-iris-prop';
  style.textContent = '@property --iris { syntax: "<length>"; inherits: true; initial-value: 0px; }';
  (document.head || document.documentElement).append(style);
}

function ensureClockProperty() {
  if (document.getElementById('itsa-clock-prop')) return;
  const style = document.createElement('style');
  style.id = 'itsa-clock-prop';
  style.textContent = '@property --clock { syntax: "<angle>"; inherits: true; initial-value: 0deg; }';
  (document.head || document.documentElement).append(style);
}

function playClock(shot, token, duration) {
  ensureClockProperty();
  const mask = 'conic-gradient(from 0deg at center, transparent var(--clock), #000 var(--clock))';
  shot.style.maskImage = mask;
  shot.style.webkitMaskImage = mask;
  shot.style.setProperty('--clock', '0deg');
  finish(shot.animate(
    [{ '--clock': '0deg' }, { '--clock': '360deg' }],
    { duration, easing: 'ease-in-out', fill: 'forwards' },
  ), token);
}

function playIris(shot, token, duration) {
  ensureIrisProperty();
  const radius = `${Math.ceil(Math.hypot(window.innerWidth, window.innerHeight))}px`;
  const mask = 'radial-gradient(circle at center, transparent var(--iris), rgba(0,0,0,0.4) calc(var(--iris) + 56px), #000 calc(var(--iris) + 110px))';
  shot.style.maskImage = mask;
  shot.style.webkitMaskImage = mask;
  shot.style.setProperty('--iris', '0px');
  finish(shot.animate(
    [{ '--iris': '0px' }, { '--iris': radius }],
    { duration, easing: 'ease-in-out', fill: 'forwards' },
  ), token);
}

function clampDuration(value) {
  const n = Math.round(Number(value) / 500) * 500;
  if (!Number.isFinite(n)) return 1000;
  return Math.min(10000, Math.max(1000, n));
}

function clearArrival() {
  arrival?.remove();
  arrival = null;
}

// Cover this tab with its saved picture while it is still in the background, so the switch shows that picture.
async function holdArrival() {
  if (!TOP || !ownShot) return false;
  // Sync decoding makes the first visible frame wait for the picture. Chrome may otherwise put off
  // decoding a large image, most of all in a hidden tab, and show the live page underneath first.
  const picture = new Image();
  picture.decoding = 'sync';
  picture.src = ownShot;
  try {
    await Promise.race([picture.decode(), new Promise((resolve) => setTimeout(resolve, 400))]);
  } catch {
    // Sync decoding still applies when it paints.
  }
  clearArrival();
  const cover = document.createElement('div');
  cover.style.cssText = [
    'all: initial',
    'display: block',
    'position: fixed',
    'left: 0',
    'top: 0',
    'width: 100vw',
    'height: 100vh',
    'z-index: 2147483647',
    'pointer-events: none',
  ].join('; ');
  picture.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%; display: block; object-fit: fill;';
  picture.alt = '';
  // The picture can include cross-origin frames, so it sits in a closed shadow root the page cannot read.
  cover.attachShadow({ mode: 'closed' }).append(picture);
  (document.documentElement || document.body).append(cover);
  arrival = cover;
  return true;
}

function fadeArrival() {
  const cover = arrival;
  if (!cover) return;
  arrival = null;
  const anim = cover.animate(
    [{ opacity: 1 }, { opacity: 0 }],
    { duration: ARRIVAL_FADE_MS, easing: 'ease-out', fill: 'forwards' },
  );
  const done = () => cover.remove();
  anim.onfinish = done;
  anim.oncancel = done;
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  quietMouse(500);
  fadeArrival();
});

async function decoded(src, limitMs = 1500) {
  const img = new Image();
  img.src = src;
  try {
    await Promise.race([img.decode(), new Promise((resolve) => setTimeout(resolve, limitMs))]);
  } catch {
    // The layer still uses the data URL if decode is unavailable.
  }
}

// Plays on the tab being left, while it is still on screen. Resolves once the incoming picture fills it.
async function runTransition(from, to, effect, duration) {
  if (!TOP || !from || !to) return false;
  await Promise.all([decoded(from), decoded(to)]);
  clearTransition();
  const ms = clampDuration(duration);
  quietMouse(ms + 500);
  const result = new Promise((resolve) => {
    onCovered = resolve;
  });
  baseImage = to;
  try {
    if (effect === 'shutters' || effect === 'blinds') playSlats(from, effect, ms);
    else if (effect === 'barn-doors') playBarnDoors(from, ms);
    else if (effect === 'split') playSplit(from, ms);
    else if (effect === 'squares' || effect === 'diamonds') playTiles(from, effect, ms);
    else if (effect === 'push-left' || effect === 'push-right' || effect === 'push-up') {
      const direction = effect === 'push-left' ? 'left' : effect === 'push-right' ? 'right' : 'up';
      playPush(from, ms, direction);
    }
    else if (effect === 'zoom-in') playZoomIn(from, ms);
    else if (effect === 'slide-left' || effect === 'slide-right' || effect === 'slide-up') {
      const direction = effect === 'slide-left' ? 'left' : effect === 'slide-right' ? 'right' : 'up';
      playSlide(from, ms, direction);
    }
    else if (effect === 'flip') playFlip(from, ms);
    else if (effect === 'cube') playCube(from, ms);
    else if (effect === 'door') playDoor(from, ms);
    else {
      const { shot, root } = makeShot(from);
      runShot(shot, root, effect, ms);
    }
  } finally {
    baseImage = null;
  }
  return result;
}

function runShot(shot, root, effect, duration) {
  const token = stage;
  setTimeout(() => covered(token), duration + 200);
  if (effect === 'swipe-right') softWipe(shot, 'right', duration);
  else if (effect === 'swipe-left') softWipe(shot, 'left', duration);
  else if (effect === 'swipe-up') softWipe(shot, 'up', duration);
  else if (effect === 'swipe-down') softWipe(shot, 'down', duration);
  else if (effect === 'fall') {
    // The whole current page drops off the bottom. The next page is already behind it.
    shot.style.transformOrigin = '50% 0';
    finish(shot.animate(
      [
        { transform: 'translateY(0) rotate(0deg)' },
        { transform: 'translateY(14%) rotate(1.2deg)', offset: 0.3 },
        { transform: 'translateY(112%) rotate(3.5deg)' },
      ],
      { duration, easing: 'cubic-bezier(0.55, 0.06, 0.9, 0.45)', fill: 'forwards' },
    ), token);
  } else if (effect === 'dissolve') {
    finish(shot.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration, easing: 'ease-in-out', fill: 'forwards' },
    ), token);
  } else if (effect === 'clock') playClock(shot, token, duration);
  else if (effect === 'iris') playIris(shot, token, duration);
  else if (effect === 'fade-black' || effect === 'fade-white') {
    const veil = document.createElement('div');
    veil.style.cssText = `position: absolute; inset: 0; background: ${effect === 'fade-white' ? '#fff' : '#000'};`;
    root.append(veil);
    // The outgoing picture is removed while the veil is solid. A keyframe that stops before
    // offset 1 would fade that picture back in as the veil lifts.
    shot.animate(
      [
        { opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.4 },
        { opacity: 0, offset: 0.5 },
        { opacity: 0, offset: 1 },
      ],
      { duration, fill: 'forwards' },
    );
    finish(veil.animate(
      [
        { opacity: 0, offset: 0, easing: 'ease-in' },
        { opacity: 1, offset: 0.4, easing: 'linear' },
        { opacity: 1, offset: 0.6, easing: 'ease-out' },
        { opacity: 0, offset: 1 },
      ],
      { duration, fill: 'forwards' },
    ), token);
  } else if (effect === 'blur-fade') {
    finish(shot.animate(
      [{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(28px)' }],
      { duration, easing: 'ease-in', fill: 'forwards' },
    ), token);
  } else if (effect === 'slow-zoom') {
    finish(shot.animate(
      [
        { opacity: 1, transform: 'scale(1)', offset: 0 },
        { opacity: 1, transform: 'scale(1.06)', offset: 0.65 },
        { opacity: 0, transform: 'scale(1.1)', offset: 1 },
      ],
      { duration, easing: 'ease-out', fill: 'forwards' },
    ), token);
  } else if (effect === 'pinch-whirl') {
    // The current page shrinks to the middle and turns a quarter turn. The next page is already behind it.
    shot.style.transformOrigin = '50% 50%';
    finish(shot.animate(
      [
        { transform: 'scale(1) rotate(0deg)', offset: 0 },
        { transform: 'scale(0.62) rotate(34deg)', offset: 0.55 },
        { transform: 'scale(0) rotate(90deg)', offset: 1 },
      ],
      { duration, easing: 'ease-in', fill: 'forwards' },
    ), token);
  } else if (effect === 'zoom-out') {
    finish(shot.animate(
      [
        { opacity: 1, transform: 'scale(1)', offset: 0 },
        { opacity: 1, transform: 'scale(0.9)', offset: 0.55 },
        { opacity: 0, transform: 'scale(0.72)', offset: 1 },
      ],
      { duration, easing: 'ease-in', fill: 'forwards' },
    ), token);
  } else {
    covered(token);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'ping') {
    sendResponse(true);
    return;
  }
  if (msg && msg.type === 'cursor') {
    resistMouse = msg.resist === true;
    setCursorHidden(msg.hidden === true);
  }
  if (!TOP || !msg) return;
  if (msg.type === 'transition-run') {
    runTransition(msg.from, msg.to, msg.effect, msg.duration).then((ok) => sendResponse(ok === true));
    return true;
  }
  if (msg.type === 'status') {
    setStatus(msg.text, msg.controls === true, msg.pinned === true);
    // Answer after paint, so a capture taken next does not include the message.
    requestAnimationFrame(() => requestAnimationFrame(() => sendResponse(true)));
    return true;
  }
  if (msg.type === 'transition-clear') {
    clearTransition();
    // Answer after paint. A slide is hidden only once this returns, so the remembered frame is the picture.
    requestAnimationFrame(() => requestAnimationFrame(() => sendResponse(true)));
    return true;
  }
  if (msg.type === 'arrival-hold') {
    holdArrival().then((ok) => sendResponse(ok === true));
    return true;
  }
  if (msg.type === 'arrival-clear') clearArrival();
  if (msg.type === 'shot-store') {
    // A picture taken before a redirect to another site belongs to the old site.
    const sameSite = typeof msg.origin === 'string' && msg.origin === location.origin;
    ownShot = sameSite && typeof msg.image === 'string' ? msg.image : null;
    sendResponse(sameSite);
    return;
  }
  if (msg.type === 'shot-get') {
    sendResponse(ownShot);
    return;
  }
});

// The options page drives the preview with its own two pictures. Nothing here touches a tab. The only storage it reads is Background color.
if (PREVIEW) {
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'transition-clear') clearTransition();
    if (msg.type !== 'transition-run') return;
    runTransition(msg.from, msg.to, msg.effect, msg.duration).then((ok) => {
      window.parent.postMessage({ type: 'preview-done', id: msg.id, ok: ok === true }, location.origin);
    });
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.running && changes.running.newValue !== true) setCursorHidden(false);
  if (!TOP) return;
  if (changes.running && changes.running.newValue !== true) {
    clearTransition();
    clearArrival();
    setStatus('');
    ownShot = null;
  }
});

function teardown() {
  if (dead) return;
  dead = true;
  document.removeEventListener(RESET_EVENT, teardown);
  clearTransition();
  clearArrival();
  setStatus('');
  setCursorHidden(false);
  ownShot = null;
  delete globalThis.__itsaTabSwitcher;
}

document.addEventListener(RESET_EVENT, teardown);
}
})();
