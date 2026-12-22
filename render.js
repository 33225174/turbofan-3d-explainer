#!/usr/bin/env node
/**
 * Step 6: Headless Chromium (Playwright) + FFmpeg stdin-piped 60fps GPU Renderer
 *
 * Usage:
 *   node render.js --smoke        # 10-frame benchmark & GPU/WebGL/Chinese-font verification
 *   node render.js                # Full 1080x1920 @ 60fps render -> final_3d_explainer.mp4
 *   node render.js --url http://127.0.0.1:5173
 */

import { chromium } from 'playwright';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 60;

const args = process.argv.slice(2);
const isSmoke = args.includes('--smoke');
const urlArgIdx = args.indexOf('--url');
const explicitUrl = urlArgIdx !== -1 ? args[urlArgIdx + 1] : null;

const timelinePath = path.join(__dirname, 'src', 'timeline.json');
const audioPath = path.join(__dirname, 'assets', 'voiceover.mp3');
const outputMp4 = path.join(__dirname, isSmoke ? 'smoke_test.mp4' : 'final_3d_explainer.mp4');

const timeline = JSON.parse(fs.readFileSync(timelinePath, 'utf-8'));
const totalVideoFrames = Math.ceil(timeline.duration * FPS);
const framesToRender = isSmoke ? 10 : totalVideoFrames;

function detectNvenc() {
  const probe = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel', 'error',
      '-f', 'lavfi',
      '-i', 'color=c=black:s=256x256:d=0.1',
      '-c:v', 'h264_nvenc',
      '-f', 'null',
      '-',
    ],
    { encoding: 'utf-8' }
  );
  return probe.status === 0;
}

async function waitForServer(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for Vite server at ${url}`);
}

function startViteServer(port = 5178) {
  const vite = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: __dirname,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  vite.stderr.on('data', (d) => {
    const msg = d.toString();
    if (msg.toLowerCase().includes('error')) process.stderr.write(`[vite] ${msg}`);
  });
  return { vite, url: `http://127.0.0.1:${port}` };
}

async function main() {
  console.log('=================================================================');
  console.log(isSmoke ? '[render.js] MODE: 10-FRAME GPU SMOKE BENCHMARK' : '[render.js] MODE: FULL 60FPS PRODUCTION RENDER');
  console.log(`[render.js] Resolution: ${WIDTH}x${HEIGHT} @ ${FPS}fps`);
  console.log(`[render.js] Audio duration: ${timeline.duration}s (${totalVideoFrames} total frames)`);
  console.log(`[render.js] Frames this run: ${framesToRender}`);
  console.log('=================================================================');

  let viteProc = null;
  let baseUrl = explicitUrl;
  if (!baseUrl) {
    const started = startViteServer(5178);
    viteProc = started.vite;
    baseUrl = started.url;
    await waitForServer(baseUrl);
    console.log(`[render.js] Local Vite ready at ${baseUrl}`);
  }

  let browser = null;
  let ffmpeg = null;

  try {
    browser = await chromium.launch({
      headless: true,
      channel: 'chromium',
      env: { ...process.env, LD_LIBRARY_PATH: `/usr/lib64-nvidia:${process.env.LD_LIBRARY_PATH || ''}` },
      args: [
        '--headless=new',
        '--use-gl=angle',
        '--use-angle=gl-egl',
        '--enable-webgl',
        '--enable-gpu',
        '--ignore-gpu-blocklist',
        '--no-sandbox',
        '--disable-dev-shm-usage',
        `--window-size=${WIDTH},${HEIGHT}`,
      ],
    });

    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => {
      console.error('[browser pageerror]', err);
    });

    const targetUrl = `${baseUrl}/?render=1`;
    await page.goto(targetUrl, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__ENGINE_READY__ === true, { timeout: 30000 });
    await page.evaluate(() => document.fonts.ready);

    // 1. Verify WebGL GPU hardware acceleration (confirm NVIDIA L4 / EGL, not CPU SwiftShader)
    const glInfo = await page.evaluate(() => window.__GET_WEBGL_INFO__());
    console.log('[render.js] WebGL Vendor  :', glInfo.vendor);
    console.log('[render.js] WebGL Renderer:', glInfo.renderer);
    console.log('[render.js] Canvas Size   :', `${glInfo.width}x${glInfo.height}`);

    const isSoftware = /swiftshader|llvmpipe|software/i.test(glInfo.renderer || '');
    if (isSoftware) {
      console.warn('[render.js] WARNING: Detected software WebGL renderer! Check EGL/GPU flags on Colab L4.');
    } else {
      console.log('[render.js] OK: Hardware GPU WebGL acceleration confirmed!');
    }

    // Verify Noto CJK font presence
    const fontCheck = await page.evaluate(() => {
      const box = document.getElementById('caption-box');
      return box ? getComputedStyle(box).fontFamily : 'unknown';
    });
    console.log('[render.js] Subtitle fontFamily:', fontCheck);

    // 2. Configure FFmpeg (prefer h264_nvenc on Colab L4, auto-fallback to libx264)
    const hasNvenc = detectNvenc();
    console.log(`[render.js] FFmpeg encoder: ${hasNvenc ? 'h264_nvenc (NVIDIA L4 Hardware)' : 'libx264 (CPU Fallback)'}`);

    const ffmpegArgs = [
      '-y',
      '-f', 'image2pipe',
      '-vcodec', 'png',
      '-framerate', String(FPS),
      '-i', 'pipe:0',
    ];

    if (!isSmoke) {
      ffmpegArgs.push('-i', audioPath);
    }

    if (hasNvenc) {
      ffmpegArgs.push(
        '-c:v', 'h264_nvenc',
        '-preset', 'p5',
        '-cq', '18',
        '-pix_fmt', 'yuv420p'
      );
    } else {
      ffmpegArgs.push(
        '-c:v', 'libx264',
        '-crf', '16',
        '-preset', 'medium',
        '-pix_fmt', 'yuv420p'
      );
    }

    if (!isSmoke) {
      ffmpegArgs.push(
        '-c:a', 'aac',
        '-b:a', '192k',
        '-movflags', '+faststart'
      );
    }

    ffmpegArgs.push(outputMp4);

    ffmpeg = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'inherit', 'pipe'] });
    let ffmpegErr = '';
    ffmpeg.stderr.on('data', (chunk) => {
      ffmpegErr += chunk.toString();
    });

    const tStart = performance.now();

    for (let f = 0; f < framesToRender; f++) {
      const sec = f / FPS;
      await page.evaluate((t) => window.seekTo(t), sec);

      const pngBuffer = await page.screenshot({
        type: 'png',
        animations: 'allow',
      });

      if (isSmoke && f === 0) {
        fs.writeFileSync(path.join(__dirname, 'smoke_frame_0.png'), pngBuffer);
      }

      if (!ffmpeg.stdin.write(pngBuffer)) {
        await new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
      }

      if ((f + 1) % 60 === 0 || f + 1 === framesToRender) {
        const elapsedSec = (performance.now() - tStart) / 1000;
        const avgMs = ((performance.now() - tStart) / (f + 1)).toFixed(1);
        const pct = (((f + 1) / framesToRender) * 100).toFixed(1);
        console.log(`[render.js] Frame ${f + 1}/${framesToRender} (${pct}%) | avg ${avgMs} ms/frame | elapsed ${elapsedSec.toFixed(1)}s`);
      }
    }

    // In smoke mode, also dump 5 representative stage stills to verify zero black screen & Chinese fonts
    if (isSmoke) {
      for (const sc of timeline.scenes) {
        const sampleT = Math.min(timeline.duration - 0.2, sc.start + (sc.end - sc.start) * 0.45);
        await page.evaluate((t) => window.seekTo(t), sampleT);
        const shot = await page.screenshot({ type: 'png' });
        const shotPath = path.join(__dirname, `smoke_stage_${sc.id}.png`);
        fs.writeFileSync(shotPath, shot);
        console.log(`[render.js] Saved stage verification still: ${shotPath} (t=${sampleT.toFixed(2)}s)`);
      }
    }

    ffmpeg.stdin.end();
    const exitCode = await new Promise((resolve) => ffmpeg.on('close', resolve));
    if (exitCode !== 0) {
      throw new Error(`FFmpeg exited with code ${exitCode}:\n${ffmpegErr.slice(-1200)}`);
    }

    const totalElapsed = (performance.now() - tStart) / 1000;
    const avgFrameMs = (totalElapsed * 1000) / framesToRender;
    const estFullMin = ((avgFrameMs * totalVideoFrames) / 1000 / 60).toFixed(2);

    console.log('=================================================================');
    console.log(`[render.js] DONE! Output: ${outputMp4}`);
    console.log(`[render.js] Average frame time : ${avgFrameMs.toFixed(1)} ms/frame`);
    if (isSmoke) {
      console.log(`[render.js] Estimated full render (${totalVideoFrames} frames): ~${estFullMin} minutes`);
    } else {
      const sizeMb = (fs.statSync(outputMp4).size / (1024 * 1024)).toFixed(2);
      console.log(`[render.js] Total render time  : ${(totalElapsed / 60).toFixed(2)} minutes | Size: ${sizeMb} MB`);
    }
    console.log('=================================================================');
  } finally {
    if (browser) await browser.close();
    if (viteProc) viteProc.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error('[render.js] FATAL:', err);
  process.exit(1);
});
