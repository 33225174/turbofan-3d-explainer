import timeline from './timeline.json';
import { createStudioScene } from './scene.js';
import { buildTurbofanEngine } from './models.js';
import { updateCamera } from './camera.js';
import { updateAnimation } from './animation.js';
import { createOverlayController } from './captions.js';

const params = new URLSearchParams(window.location.search);
const isRenderMode = params.get('render') === '1';

if (isRenderMode) {
  document.body.classList.add('render-mode');
}

const stageFrame = document.getElementById('stage-frame');
const canvas = document.getElementById('webgl-canvas');
const audioEl = document.getElementById('voiceover-audio');

// In render mode, lock strictly to 1080x1920; in preview mode, render crisply to stage size
const initW = isRenderMode ? 1080 : Math.max(360, Math.round(stageFrame.clientWidth * Math.min(window.devicePixelRatio || 1, 2)));
const initH = isRenderMode ? 1920 : Math.max(640, Math.round(stageFrame.clientHeight * Math.min(window.devicePixelRatio || 1, 2)));

const studio = createStudioScene(canvas, initW, initH);
const engine = buildTurbofanEngine(studio.scene);
const overlay = createOverlayController(timeline);

let currentSeconds = 0;
let isPlaying = false;
let rafId = null;
let playStartWall = 0;
let playStartMedia = 0;

/**
 * Deterministic timeline driver (single source of truth for BOTH preview & Playwright 60fps capture).
 * Every rotor angle, cutaway position, shader phase, particle streak, camera pose, callout & subtitle
 * is computed purely from `seconds` with zero frame-to-frame drift.
 */
function seekTo(seconds) {
  const clamped = Math.max(0, Math.min(timeline.duration, Number(seconds) || 0));
  currentSeconds = clamped;

  updateCamera(studio.camera, clamped, timeline);
  studio.camera.updateMatrixWorld(true);
  updateAnimation(engine, studio, clamped, timeline);
  overlay.update(clamped, studio.camera);

  studio.composer.render();

  if (!isRenderMode) {
    updateHudReadout(clamped);
  }
  return clamped;
}

// Expose deterministic rendering & diagnostic API for Playwright render.js
window.seekTo = seekTo;
window.__TIMELINE__ = timeline;
window.__GET_WEBGL_INFO__ = () => {
  const gl = studio.renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    version: gl.getParameter(gl.VERSION),
    width: canvas.width,
    height: canvas.height,
  };
};
window.__ENGINE_READY__ = true;

// =========================================================================
// INTERACTIVE PREVIEW HUD (Hidden automatically in ?render=1 or via 'H' key)
// =========================================================================
const hudEl = document.getElementById('preview-hud');
const btnPlay = document.getElementById('btn-play');
const btnMute = document.getElementById('btn-mute');
const btnHideHud = document.getElementById('btn-hide-hud');
const scrubber = document.getElementById('timeline-scrubber');
const hudTime = document.getElementById('hud-time');
const hudFrame = document.getElementById('hud-frame');
const stageBtnsWrap = document.getElementById('hud-stage-buttons');

scrubber.max = String(timeline.duration);

const stageButtons = timeline.scenes.map((sc) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'hud-stage-btn';
  btn.textContent = `${sc.id}. ${sc.stage}`;
  btn.title = `${sc.title} (${sc.start.toFixed(1)}s)`;
  btn.addEventListener('click', () => {
    pausePlayback();
    if (audioEl) audioEl.currentTime = sc.start;
    seekTo(sc.start);
  });
  stageBtnsWrap.appendChild(btn);
  return { sc, btn };
});

function updateHudReadout(t) {
  const totalFrames = Math.ceil(timeline.duration * timeline.fps);
  const frame = Math.min(totalFrames, Math.round(t * timeline.fps));
  scrubber.value = String(t);
  hudTime.textContent = `${t.toFixed(2)}s / ${timeline.duration.toFixed(2)}s`;
  hudFrame.textContent = `Frame ${frame} / ${totalFrames}`;

  for (const item of stageButtons) {
    const active = t >= item.sc.start && t < item.sc.end;
    item.btn.classList.toggle('active', active);
  }
}

function pausePlayback() {
  isPlaying = false;
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (audioEl && !audioEl.paused) {
    audioEl.pause();
  }
  btnPlay.textContent = '▶ 播放';
}

function tickPlayback() {
  if (!isPlaying) return;
  let nextT;
  if (audioEl && !audioEl.paused && !audioEl.ended && Number.isFinite(audioEl.currentTime)) {
    nextT = audioEl.currentTime;
  } else {
    nextT = playStartMedia + (performance.now() - playStartWall) / 1000;
  }

  if (nextT >= timeline.duration) {
    seekTo(timeline.duration);
    pausePlayback();
    return;
  }

  seekTo(nextT);
  rafId = requestAnimationFrame(tickPlayback);
}

function startPlayback() {
  if (currentSeconds >= timeline.duration - 0.05) {
    currentSeconds = 0;
  }
  isPlaying = true;
  playStartWall = performance.now();
  playStartMedia = currentSeconds;
  btnPlay.textContent = '⏸ 暂停';

  if (audioEl) {
    audioEl.currentTime = currentSeconds;
    audioEl.play().catch(() => {
      // Fallback to wall-clock sync if browser autoplay policy blocks unmuted playback
    });
  }
  rafId = requestAnimationFrame(tickPlayback);
}

if (!isRenderMode) {
  btnPlay.addEventListener('click', () => {
    if (isPlaying) pausePlayback();
    else startPlayback();
  });

  btnMute.addEventListener('click', () => {
    if (!audioEl) return;
    audioEl.muted = !audioEl.muted;
    btnMute.textContent = audioEl.muted ? '🔇 已静音' : '🔊 原声';
  });

  btnHideHud.addEventListener('click', () => {
    hudEl.classList.toggle('hidden');
  });

  scrubber.addEventListener('input', () => {
    pausePlayback();
    const t = parseFloat(scrubber.value);
    if (audioEl) audioEl.currentTime = t;
    seekTo(t);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'h' || e.key === 'H') {
      hudEl.classList.toggle('hidden');
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (isPlaying) pausePlayback();
      else startPlayback();
    } else if (e.key === 'ArrowRight') {
      pausePlayback();
      seekTo(currentSeconds + 0.5);
    } else if (e.key === 'ArrowLeft') {
      pausePlayback();
      seekTo(currentSeconds - 0.5);
    }
  });

  window.addEventListener('resize', () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(360, Math.round(stageFrame.clientWidth * dpr));
    const h = Math.max(640, Math.round(stageFrame.clientHeight * dpr));
    studio.resize(w, h);
    seekTo(currentSeconds);
  });
}

// Render initial frame at t = 0 immediately
seekTo(0);
