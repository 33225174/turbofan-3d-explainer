import * as THREE from 'three';

function smootherstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(edge1 - edge0, 1e-5)));
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Deterministic one-take 5-stage documentary camera choreography tuned for 9:16 portrait aspect (0.5625).
 * At vertical FOV 40°, horizontal FOV is ~23.1°, so full-engine framing (width ~8.2 units)
 * sits cleanly at distance ~19–21 units with generous margins, while Stage 3 pushes in to ~10.8 units
 * for macro compressor/combustor detail without ever intruding on the bottom 22% subtitle safe zone.
 */
export function updateCamera(camera, seconds, timeline) {
  const scenes = timeline.scenes;
  const s1End = scenes[0].end; // ~8.58s
  const s2End = scenes[1].end; // ~20.20s
  const s3End = scenes[2].end; // ~33.62s
  const s4End = scenes[3].end; // ~49.51s
  const total = timeline.duration;

  const p1 = Math.max(0, Math.min(1, seconds / s1End));
  const p2 = Math.max(0, Math.min(1, (seconds - s1End) / (s2End - s1End)));
  const p3 = Math.max(0, Math.min(1, (seconds - s2End) / (s3End - s2End)));
  const p4 = Math.max(0, Math.min(1, (seconds - s3End) / (s4End - s3End)));
  const p5 = Math.max(0, Math.min(1, (seconds - s4End) / Math.max(total - s4End, 0.1)));

  const w2 = smootherstep(s1End - 0.6, s1End + 1.4, seconds);
  const w3 = smootherstep(s2End - 0.6, s2End + 1.6, seconds);
  const w4 = smootherstep(s3End - 0.7, s3End + 1.6, seconds);
  const w5 = smootherstep(s4End - 0.7, s4End + 1.7, seconds);

  // Stage 1 (Start, reference_1): Full 3/4 front-side hero silhouette of entire turbofan engine
  const pos1 = new THREE.Vector3(
    THREE.MathUtils.lerp(-10.8, -8.8, p1),
    THREE.MathUtils.lerp(2.4, 3.0, p1),
    THREE.MathUtils.lerp(17.2, 18.0, p1)
  );
  const tgt1 = new THREE.Vector3(
    THREE.MathUtils.lerp(-0.25, 0.15, p1),
    -0.58,
    0.0
  );

  // Stage 2 (Early Middle, reference_2): Full 3/4 cutaway framing giant front fan + 80% bypass vs 20% core split
  const pos2 = new THREE.Vector3(
    THREE.MathUtils.lerp(-6.8, -4.0, p2),
    THREE.MathUtils.lerp(3.5, 3.1, p2),
    THREE.MathUtils.lerp(19.2, 18.8, p2)
  );
  const tgt2 = new THREE.Vector3(
    THREE.MathUtils.lerp(0.05, 0.28, p2),
    -0.62,
    0.0
  );

  // Stage 3 (Deep Middle, reference_3): Macro documentary push-in from narrowing HP compressor into annular combustor
  // Keeps lower nacelle strictly above the bottom 22% caption safe zone!
  const pos3 = new THREE.Vector3(
    THREE.MathUtils.lerp(-1.4, 1.3, p3),
    THREE.MathUtils.lerp(2.05, 1.85, p3),
    THREE.MathUtils.lerp(10.8, 10.2, p3)
  );
  const tgt3 = new THREE.Vector3(
    THREE.MathUtils.lerp(-0.35, 0.65, p3),
    -0.68,
    0.05
  );

  // Stage 4 (Near-Ending, reference_4): Full cutaway gliding from rear turbines back along dual coaxial shafts to front fan
  const pos4 = new THREE.Vector3(
    THREE.MathUtils.lerp(3.6, -2.4, p4),
    THREE.MathUtils.lerp(3.0, 3.2, p4),
    THREE.MathUtils.lerp(19.0, 19.6, p4)
  );
  const tgt4 = new THREE.Vector3(
    THREE.MathUtils.lerp(0.65, 0.05, p4),
    -0.65,
    0.0
  );

  // Stage 5 (Final Ending, reference_5): Sweeping wide 3/4 rear-side cutaway finale framing full engine + chevron exhaust plume
  const pos5 = new THREE.Vector3(
    THREE.MathUtils.lerp(8.8, 10.6, p5),
    THREE.MathUtils.lerp(3.4, 3.0, p5),
    THREE.MathUtils.lerp(18.6, 17.8, p5)
  );
  const tgt5 = new THREE.Vector3(
    THREE.MathUtils.lerp(0.85, 1.15, p5),
    -0.68,
    0.0
  );

  const pos = pos1.clone()
    .lerp(pos2, w2)
    .lerp(pos3, w3)
    .lerp(pos4, w4)
    .lerp(pos5, w5);

  const tgt = tgt1.clone()
    .lerp(tgt2, w2)
    .lerp(tgt3, w3)
    .lerp(tgt4, w4)
    .lerp(tgt5, w5);

  // Subtle organic documentary camera drift (deterministic sine)
  pos.y += Math.sin(seconds * 0.65) * 0.05;
  pos.x += Math.cos(seconds * 0.42) * 0.04;

  camera.position.copy(pos);
  camera.lookAt(tgt);

  const targetFov = 41 - 3.5 * (w3 * (1 - w4)) + 1.0 * w5;
  if (Math.abs(camera.fov - targetFov) > 0.01) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }

  return {
    weights: { w2, w3, w4, w5 },
    progress: { p1, p2, p3, p4, p5 },
  };
}
