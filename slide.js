// Draw the picture or video named in the hash, from the copy made when it was chosen in Advanced options.
// A picture is scaled to this window, fullscreen or not. A video rests on its first frame until its visit begins.
(async () => {
  const note = document.getElementById('note');
  const stage = document.getElementById('stage');
  let key = null;
  try {
    key = localKey(decodeURIComponent(location.hash.slice(1)));
  } catch {
    key = null;
  }
  const fail = (text) => {
    note.textContent = text;
  };
  // While switching, a missing file is left before this sentence is drawn. The sentence stays for a tab opened while switching is off.
  const failOrLeave = async (text) => {
    let running = false;
    try {
      running = (await chrome.storage.local.get('running')).running === true;
    } catch {
      running = false;
    }
    if (running && !document.hidden) {
      let left = false;
      try {
        left = (await chrome.runtime.sendMessage({ type: 'slide-gone' })) === true;
      } catch {
        left = false;
      }
      if (left) return;
    }
    fail(text);
  };
  const say = (key, english) => {
    try {
      return chrome.i18n.getMessage(key) || english;
    } catch {
      return english;
    }
  };
  if (!key) return fail(say('slideMissing', 'This slide has no image.'));
  const video = isVideoKey(key);
  document.title = key.slice((video ? VIDEO_PREFIX : IMAGE_PREFIX).length);
  let file = null;
  try {
    file = await loadMediaFile(key);
  } catch {
    file = null;
  }
  if (!file) return failOrLeave(say('slideAgain', 'Add this file again in Advanced options.'));
  const problem = video ? videoProblem(file) : imageProblem(file);
  if (problem) return fail(problem);
  // The bars around a picture or a video are the page behind it. A window and fullscreen use the same color.
  const backdrop = (color) => {
    document.documentElement.style.background = color;
    document.body.style.background = color;
  };
  const readBackdrop = () => chrome.storage.local.get({ imageBg: '', whiteImageBg: false })
    .then((s) => backdrop(imageBackdrop(s.imageBg, s.whiteImageBg)));
  await readBackdrop();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.imageBg || changes.whiteImageBg)) readBackdrop();
  });
  if (video) {
    const clip = document.createElement('video');
    clip.preload = 'auto';
    clip.playsInline = true;
    clip.loop = false;
    clip.src = URL.createObjectURL(file);
    note.remove();
    stage.append(clip);
    // Resting is the first frame, paused. It is how the page loads, how a picture of it is taken, and how it is left.
    const rest = () => {
      clip.pause();
      if (clip.currentTime !== 0) clip.currentTime = 0;
    };
    // The service worker says when the visit begins. A clip already going, or one that has ended, is left alone.
    // The sound is left to the row button and Mute the window, which mute the tab. If Chrome refuses sound
    // before anyone has touched the page, the clip plays without it rather than not at all.
    const play = async () => {
      if (document.hidden || !clip.paused || clip.ended) return;
      clip.muted = false;
      try {
        await clip.play();
      } catch (e) {
        if (!e || e.name !== 'NotAllowedError' || document.hidden) return;
        clip.muted = true;
        await clip.play().catch(() => {});
      }
    };
    // Whatever takes the tab off screen, the next visit starts from the first frame.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) rest();
    });
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || (msg.type !== 'video-play' && msg.type !== 'video-rest')) return;
      if (msg.type === 'video-play') play();
      else rest();
      sendResponse(true);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.running && changes.running.newValue !== true) rest();
    });
    return;
  }
  const img = document.createElement('img');
  img.alt = '';
  img.src = URL.createObjectURL(file);
  note.remove();
  stage.append(img);
})();
