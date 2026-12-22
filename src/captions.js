import * as THREE from 'three';

const COLD_KEYWORDS = ['冷空气', '外涵道', '冷气流', '大风扇', '风扇', '八成'];
const HOT_KEYWORDS = ['喷火', '压气机', '压缩', '温度', '燃烧室', '燃烧', '高能', '燃气', '炽热', '热能', '热尾流', '上千度'];

function classifyKeyword(word) {
  for (const kw of COLD_KEYWORDS) {
    if (word.includes(kw)) return 'cold-kw';
  }
  for (const kw of HOT_KEYWORDS) {
    if (word.includes(kw)) return 'hot-kw';
  }
  return '';
}

/**
 * Group word tokens into crisp 2–3 word chunks (max ~10 Hanzi per subtitle group)
 * so dynamic captions sit cleanly in 1–2 punchy lines inside the bottom 22% safe zone.
 */
export function buildCaptionChunks(words, scenes) {
  const chunks = [];
  let current = [];
  let charCount = 0;

  const sceneBreaks = new Set(scenes.slice(1).map((s) => s.start));

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const prev = current.length > 0 ? current[current.length - 1] : null;
    const gap = prev ? w.start - prev.end : 0;

    // Break chunk on stage boundary, natural pause (>0.24s), >=3 words, or >9 chars
    let hitSceneBreak = false;
    for (const sb of sceneBreaks) {
      if (Math.abs(w.start - sb) < 0.05 && current.length > 0) {
        hitSceneBreak = true;
        break;
      }
    }

    if (
      current.length > 0 &&
      (hitSceneBreak || gap > 0.24 || current.length >= 3 || charCount + w.word.length > 10)
    ) {
      chunks.push({
        start: current[0].start,
        end: current[current.length - 1].end,
        words: current,
      });
      current = [];
      charCount = 0;
    }

    current.push(w);
    charCount += w.word.length;
  }

  if (current.length > 0) {
    chunks.push({
      start: current[0].start,
      end: current[current.length - 1].end,
      words: current,
    });
  }

  // Smoothly extend each chunk's display window up to the next chunk (max +0.25s bridge)
  for (let i = 0; i < chunks.length; i++) {
    const next = chunks[i + 1];
    chunks[i].displayEnd = next
      ? Math.min(next.start, chunks[i].end + 0.28)
      : chunks[i].end + 0.8;
  }

  return chunks;
}

/**
 * Technical callouts anchored to true 3D coordinates on the turbofan engine,
 * connected via thin white leader lines to uncluttered screen coordinates.
 */
function buildCalloutSpecs(scenes) {
  const [s1, s2, s3, s4, s5] = scenes;
  return [
    // Stage 1
    {
      id: 'c1-hero',
      title: '高涵道比涡扇发动机',
      sub: '≈80% 推力来自冷气流',
      theme: 'cold',
      anchor: new THREE.Vector3(-2.0, 1.35, 0.9),
      labelNorm: [0.56, 0.18],
      start: s1.start + 0.6,
      end: s1.end - 0.3,
    },
    // Stage 2
    {
      id: 'c2-fan',
      title: '钛合金大风扇',
      sub: '吸入海量冷空气',
      theme: 'cold',
      anchor: new THREE.Vector3(-2.05, 1.15, 0.85),
      labelNorm: [0.27, 0.17],
      start: s2.start + 0.5,
      end: s2.end - 0.4,
    },
    {
      id: 'c2-bypass',
      title: '外涵道（≈80% 气流）',
      sub: '冷空气直接向后加速',
      theme: 'cold',
      anchor: new THREE.Vector3(0.45, 1.35, 0.55),
      labelNorm: [0.73, 0.19],
      start: s2.start + 3.6,
      end: s2.end - 0.3,
    },
    {
      id: 'c2-core',
      title: '中央核心机（≈20%）',
      sub: '进入压缩燃烧循环',
      theme: 'neutral',
      anchor: new THREE.Vector3(-0.7, -0.42, 0.62),
      labelNorm: [0.68, 0.67],
      start: s2.start + 7.2,
      end: s2.end - 0.2,
    },
    // Stage 3
    {
      id: 'c3-comp',
      title: '多级轴流压气机',
      sub: '数十倍增压 · 温度飙升',
      theme: 'gold',
      anchor: new THREE.Vector3(-0.52, 0.66, 0.32),
      labelNorm: [0.28, 0.18],
      start: s3.start + 0.6,
      end: s3.end - 0.5,
    },
    {
      id: 'c3-comb',
      title: '环形燃烧室',
      sub: '航油雾化持续燃烧 · >1500°C',
      theme: 'hot',
      anchor: new THREE.Vector3(0.65, 0.64, 0.34),
      labelNorm: [0.70, 0.21],
      start: s3.start + 5.2,
      end: s3.end - 0.2,
    },
    // Stage 4
    {
      id: 'c4-turb',
      title: '高 / 低压多级涡轮',
      sub: '热能 → 强劲旋转扭矩',
      theme: 'hot',
      anchor: new THREE.Vector3(1.95, 0.78, 0.42),
      labelNorm: [0.74, 0.19],
      start: s4.start + 0.5,
      end: s4.end - 0.4,
    },
    {
      id: 'c4-shaft',
      title: '同轴双转子主轴',
      sub: '高压轴带压气机 · 低压轴驱大风扇',
      theme: 'gold',
      anchor: new THREE.Vector3(0.15, 0.18, 0.28),
      labelNorm: [0.46, 0.68],
      start: s4.start + 4.4,
      end: s4.end - 0.2,
    },
    // Stage 5
    {
      id: 'c5-cold-sheath',
      title: '外圈巨量冷气流',
      sub: '主力推力 · 高效低噪',
      theme: 'cold',
      anchor: new THREE.Vector3(1.9, 1.38, 0.45),
      labelNorm: [0.30, 0.18],
      start: s5.start + 0.5,
      end: s5.end - 0.4,
    },
    {
      id: 'c5-hot-core',
      title: '锯齿喷口 · 高速热尾流',
      sub: '反作用力汇合总推力',
      theme: 'hot',
      anchor: new THREE.Vector3(3.65, 0.25, 0.3),
      labelNorm: [0.71, 0.66],
      start: s5.start + 1.2,
      end: s5.end - 0.3,
    },
  ];
}

function fadeWeight(t, start, end, fade = 0.45) {
  if (t < start || t > end) return 0;
  const fi = Math.min(1, (t - start) / fade);
  const fo = Math.min(1, (end - t) / fade);
  return Math.min(fi, fo);
}

const _proj = new THREE.Vector3();

export function createOverlayController(timeline) {
  const stageIndexEl = document.getElementById('stage-index');
  const stageLabelEl = document.getElementById('stage-label');
  const captionBoxEl = document.getElementById('caption-box');
  const calloutSvg = document.getElementById('callout-svg');
  const calloutLayer = document.getElementById('callout-layer');

  const chunks = buildCaptionChunks(timeline.words, timeline.scenes);
  const callouts = buildCalloutSpecs(timeline.scenes);

  // Pre-build callout DOM & SVG elements once for zero-GC deterministic updates
  const svgNS = 'http://www.w3.org/2000/svg';
  const calloutNodes = callouts.map((spec) => {
    const tag = document.createElement('div');
    tag.className = `callout-tag ${spec.theme}`;
    tag.innerHTML = `<div class="callout-title">${spec.title}</div><div class="callout-sub">${spec.sub}</div>`;
    tag.style.opacity = '0';
    calloutLayer.appendChild(tag);

    const g = document.createElementNS(svgNS, 'g');
    g.style.opacity = '0';

    const poly = document.createElementNS(svgNS, 'polyline');
    poly.setAttribute('fill', 'none');
    poly.setAttribute('stroke', 'rgba(241, 245, 249, 0.78)');
    poly.setAttribute('stroke-width', '2.2');
    poly.setAttribute('stroke-linecap', 'round');
    poly.setAttribute('stroke-linejoin', 'round');

    const ring = document.createElementNS(svgNS, 'circle');
    ring.setAttribute('r', '10');
    ring.setAttribute('fill', 'none');
    ring.setAttribute(
      'stroke',
      spec.theme === 'hot' ? '#fb923c' : spec.theme === 'gold' ? '#facc15' : '#38bdf8'
    );
    ring.setAttribute('stroke-width', '2.4');

    const dot = document.createElementNS(svgNS, 'circle');
    dot.setAttribute('r', '4.5');
    dot.setAttribute(
      'fill',
      spec.theme === 'hot' ? '#fed7aa' : spec.theme === 'gold' ? '#fef08a' : '#bae6fd'
    );

    g.appendChild(poly);
    g.appendChild(ring);
    g.appendChild(dot);
    calloutSvg.appendChild(g);

    return { spec, tag, g, poly, ring, dot };
  });

  let lastChunkIndex = -2;
  let lastActiveWordIndex = -2;

  function update(seconds, camera) {
    // 1. Update minimal top documentary stage badge
    let activeScene = timeline.scenes[timeline.scenes.length - 1];
    for (const sc of timeline.scenes) {
      if (seconds >= sc.start && seconds < sc.end) {
        activeScene = sc;
        break;
      }
    }
    stageIndexEl.textContent = String(activeScene.id).padStart(2, '0');
    stageLabelEl.textContent = activeScene.title;

    // 2. Update bottom 22% safe-zone word-synced dynamic subtitles
    let chunkIdx = -1;
    for (let i = 0; i < chunks.length; i++) {
      if (seconds >= chunks[i].start - 0.04 && seconds <= chunks[i].displayEnd) {
        chunkIdx = i;
        break;
      }
    }

    if (chunkIdx === -1) {
      if (lastChunkIndex !== -1) {
        captionBoxEl.innerHTML = '';
        lastChunkIndex = -1;
        lastActiveWordIndex = -1;
      }
    } else {
      const chunk = chunks[chunkIdx];
      let activeWordIdx = -1;
      for (let w = 0; w < chunk.words.length; w++) {
        if (seconds >= chunk.words[w].start - 0.03 && seconds <= chunk.words[w].end + 0.08) {
          activeWordIdx = w;
        }
      }
      if (activeWordIdx === -1 && seconds > chunk.words[chunk.words.length - 1].end) {
        activeWordIdx = chunk.words.length - 1;
      }

      if (chunkIdx !== lastChunkIndex || activeWordIdx !== lastActiveWordIndex) {
        captionBoxEl.innerHTML = chunk.words
          .map((wObj, idx) => {
            const kwClass = classifyKeyword(wObj.word);
            let cls = 'cap-word';
            if (idx === activeWordIdx) cls += ` active ${kwClass}`;
            else if (idx < activeWordIdx) cls += ' spoken';
            return `<span class="${cls}">${wObj.word}</span>`;
          })
          .join('');
        lastChunkIndex = chunkIdx;
        lastActiveWordIndex = activeWordIdx;
      }
    }

    // 3. Update 3D-projected SVG leader lines & floating callout labels
    for (const node of calloutNodes) {
      const { spec, tag, g, poly, ring, dot } = node;
      const alpha = fadeWeight(seconds, spec.start, spec.end, 0.45);
      if (alpha <= 0.005) {
        tag.style.opacity = '0';
        g.style.opacity = '0';
        continue;
      }

      _proj.copy(spec.anchor).project(camera);
      // Map NDC [-1, 1] -> SVG [0..1080, 0..1920]
      const ax = (_proj.x * 0.5 + 0.5) * 1080;
      const ay = (-_proj.y * 0.5 + 0.5) * 1920;

      const lx = spec.labelNorm[0] * 1080;
      const ly = spec.labelNorm[1] * 1920;
      const elbowY = ly > ay ? ly - 58 : ly + 58;
      const elbowX = lx;

      tag.style.left = `${spec.labelNorm[0] * 100}%`;
      tag.style.top = `${spec.labelNorm[1] * 100}%`;
      tag.style.opacity = alpha.toFixed(3);

      g.style.opacity = alpha.toFixed(3);
      poly.setAttribute('points', `${ax.toFixed(1)},${ay.toFixed(1)} ${elbowX.toFixed(1)},${elbowY.toFixed(1)} ${lx.toFixed(1)},${ly.toFixed(1)}`);
      ring.setAttribute('cx', ax.toFixed(1));
      ring.setAttribute('cy', ay.toFixed(1));
      dot.setAttribute('cx', ax.toFixed(1));
      dot.setAttribute('cy', ay.toFixed(1));
    }
  }

  return { update };
}
