import * as THREE from 'three';

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / Math.max(edge1 - edge0, 1e-5));
  return t * t * (3 - 2 * t);
}

const _dummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _cCold = new THREE.Color('#38bdf8');
const _cWarm = new THREE.Color('#f59e0b');
const _cHot = new THREE.Color('#ff5a1f');
const _cWhiteHot = new THREE.Color('#ffd08a');

/**
 * Pure deterministic animation solver driven strictly by `seconds`.
 * Zero frame-to-frame accumulated state: calling window.seekTo(t) at any arbitrary timestamp
 * reproduces the exact rotor angles, cutaway shell positions, shader phases, and particle positions.
 */
export function updateAnimation(engine, studio, seconds, timeline) {
  const scenes = timeline.scenes;
  const s1End = scenes[0].end; // ~8.58s
  const s2End = scenes[1].end; // ~20.20s
  const s3End = scenes[2].end; // ~33.62s
  const s4End = scenes[3].end; // ~49.51s

  // =========================================================================
  // 1. DUAL-SPOOL COAXIAL ROTOR SPEEDS (LP Fan+Booster+LPT vs faster HP Comp+HPT)
  // =========================================================================
  // Angular velocity increases subtly as engine ramps into full thrust narrative
  const lpOmega = 4.6;  // rad/s (front titanium fan + LP booster + inner LP shaft + LP turbine)
  const hpOmega = 11.8; // rad/s (6-stage HP compressor + outer hollow HP shaft + HP turbine)
  engine.lpSpoolGroup.rotation.x = seconds * lpOmega;
  engine.hpSpoolGroup.rotation.x = seconds * hpOmega;

  // =========================================================================
  // 2. SMOOTH PRECISION CUTAWAY REVEAL (OUTER NACELLE & INNER CORE CASING)
  // =========================================================================
  // Stage 1 (0..8.5s): intact sleek outer nacelle with a subtle peek at 5.5s when "切开这台涡扇发动机" is spoken
  const nacellePeek = smoothstep(5.4, 8.2, seconds) * 0.22;
  const nacelleOpen = Math.max(nacellePeek, smoothstep(s1End - 0.1, s1End + 2.0, seconds));

  engine.nacelleCutawayGroup.position.set(
    0,
    nacelleOpen * 1.45,
    nacelleOpen * 1.65
  );
  engine.nacelleCutawayGroup.visible = nacelleOpen < 0.995;
  const nacOpacity = clamp01(1.0 - smoothstep(0.18, 0.92, nacelleOpen));
  for (const m of engine.nacelleCutawayMats) {
    m.opacity = nacOpacity;
  }

  // Inner core housing opens cleanly as camera moves into Stage 2/3 to expose compressor, combustor & dual shafts
  const coreOpen = smoothstep(s1End + 3.2, s2End + 0.8, seconds);
  engine.coreCutawayGroup.position.set(
    0,
    coreOpen * 1.15,
    coreOpen * 1.25
  );
  engine.coreCutawayGroup.visible = coreOpen < 0.995;
  const coreOpacity = clamp01(1.0 - smoothstep(0.12, 0.88, coreOpen));
  for (const m of engine.coreCutawayMats) {
    m.opacity = coreOpacity;
  }

  // =========================================================================
  // 3. THERMAL & ENERGY STAGE EMPHASIS WEIGHTS
  // =========================================================================
  const bypassEmphasis = 0.55 + 0.45 * smoothstep(s1End + 1.0, s1End + 3.5, seconds);
  const combustorEmphasis = 0.72 + 0.42 * smoothstep(s2End + 2.5, s2End + 6.0, seconds);
  const shaftTorqueEmphasis =
    smoothstep(s3End + 2.2, s3End + 5.0, seconds) *
    (1.0 - 0.55 * smoothstep(s4End - 0.5, s4End + 2.0, seconds));
  const exhaustFinaleEmphasis = 0.55 + 0.55 * smoothstep(s3End + 1.0, s4End + 2.5, seconds);

  // Combustor procedural flame & internal glow light
  engine.flameMat.uniforms.uTime.value = seconds;
  engine.flameMat.uniforms.uIntensity.value = combustorEmphasis;
  engine.fuelSprayMat.opacity = 0.28 + 0.34 * smoothstep(s2End + 3.5, s2End + 7.5, seconds);

  // Restrained deterministic fire flicker on internal studio lights
  const flicker = 1.0 + 0.07 * Math.sin(seconds * 19.3) + 0.04 * Math.cos(seconds * 31.7);
  studio.lights.combustorLight.intensity = (2.2 + 2.8 * combustorEmphasis) * flicker;
  studio.lights.exhaustLight.intensity = (1.6 + 2.6 * exhaustFinaleEmphasis) * flicker;
  studio.floorMat.uniforms.uWarmStrength.value = 0.25 + 0.55 * exhaustFinaleEmphasis;

  // Coaxial shaft torque pulses (rear turbines -> forward to compressor & giant front fan)
  engine.hpTorqueMat.uniforms.uTime.value = seconds;
  engine.hpTorqueMat.uniforms.uOpacity.value = shaftTorqueEmphasis * 0.85;
  engine.lpTorqueMat.uniforms.uTime.value = seconds;
  engine.lpTorqueMat.uniforms.uOpacity.value = shaftTorqueEmphasis * 0.82;

  // Rear chevron core exhaust plume
  engine.exhaustPlumeMat.uniforms.uTime.value = seconds;
  engine.exhaustPlumeMat.uniforms.uIntensity.value = exhaustFinaleEmphasis;

  // Airflow ribbons (translucent cyan outer bypass + thermal-gradient inner core, never washing out metal!)
  const stage3FadeBypass = 1.0 - 0.58 * smoothstep(s2End - 0.2, s2End + 1.5, seconds) * (1.0 - smoothstep(s3End - 0.5, s3End + 1.5, seconds));
  const bypassRibbonOpacity = (0.24 + 0.30 * bypassEmphasis) * stage3FadeBypass;
  for (const m of engine.bypassRibbonMats) {
    m.uniforms.uTime.value = seconds;
    m.uniforms.uOpacity.value = bypassRibbonOpacity;
  }

  const coreRibbonOpacity = 0.34 + 0.36 * smoothstep(s1End + 4.5, s2End + 1.5, seconds);
  for (const m of engine.coreRibbonMats) {
    m.uniforms.uTime.value = seconds;
    m.uniforms.uOpacity.value = coreRibbonOpacity;
  }

  // =========================================================================
  // 4. 1,600 DETERMINISTIC INSTANCED AERODYNAMIC STREAK PARTICLES
  // =========================================================================
  engine.bypassParticleMat.opacity = (0.24 + 0.24 * bypassEmphasis) * stage3FadeBypass;
  const bSeeds = engine.bypassSeeds;
  for (let i = 0; i < bSeeds.length; i++) {
    const s = bSeeds[i];
    // Normalized axial journey u in [0, 1] strictly from seconds
    const u = (s.phase + seconds * s.speed) % 1.0;
    // Accelerates noticeably behind the front fan (x = -2.04)
    const uAccel = u < 0.28 ? u * 0.82 : 0.2296 + Math.pow((u - 0.28) / 0.72, 0.84) * 0.7704;
    const x = THREE.MathUtils.lerp(-4.65, 6.15, uAccel);

    // Radial profile smoothly contracting into intake, filling wide bypass duct, then wrapping around exhaust
    let r;
    if (x < -2.0) {
      const k = smoothstep(-4.65, -2.0, x);
      r = THREE.MathUtils.lerp(1.15 + s.radiusNorm * 0.78, 0.96 + s.radiusNorm * 0.72, k);
    } else if (x < 1.6) {
      const k = smoothstep(-2.0, 1.6, x);
      r = THREE.MathUtils.lerp(0.96 + s.radiusNorm * 0.72, 0.92 + s.radiusNorm * 0.52, k);
    } else {
      const k = smoothstep(1.6, 6.15, x);
      r = THREE.MathUtils.lerp(0.92 + s.radiusNorm * 0.52, 0.84 + s.radiusNorm * 0.78, k);
    }

    const swirl = smoothstep(-2.1, -1.1, x) * 0.26;
    const phi = s.phi + swirl;
    const stretch = x > -2.0 ? 1.45 : 0.78;
    const fadeScale = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.86, u);

    _dummy.position.set(x, -r * Math.sin(phi), r * Math.cos(phi));
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(stretch * fadeScale, fadeScale, fadeScale);
    _dummy.updateMatrix();
    engine.bypassParticles.setMatrixAt(i, _dummy.matrix);
  }
  engine.bypassParticles.instanceMatrix.needsUpdate = true;

  // Inner core thermal-transition streak particles (Cyan -> Compressed Amber -> Fiery Orange)
  const cSeeds = engine.coreSeeds;
  for (let i = 0; i < cSeeds.length; i++) {
    const s = cSeeds[i];
    const u = (s.phase + seconds * s.speed) % 1.0;
    const x = THREE.MathUtils.lerp(-4.1, 5.9, u);

    // Radial channel narrowing inside HP compressor, expanding slightly in combustor & LP turbine, focusing out nozzle
    let r;
    if (x < -1.0) {
      r = 0.54 + s.radiusNorm * 0.24;
    } else if (x < 0.2) {
      const k = smoothstep(-1.0, 0.2, x);
      r = THREE.MathUtils.lerp(0.54 + s.radiusNorm * 0.2, 0.56 + s.radiusNorm * 0.09, k);
    } else if (x < 1.1) {
      r = 0.48 + s.radiusNorm * 0.19;
    } else if (x < 2.7) {
      const k = smoothstep(1.1, 2.7, x);
      r = THREE.MathUtils.lerp(0.50 + s.radiusNorm * 0.18, 0.45 + s.radiusNorm * 0.34, k);
    } else {
      const k = smoothstep(2.7, 5.9, x);
      r = THREE.MathUtils.lerp(0.18 + s.radiusNorm * 0.38, 0.10 + s.radiusNorm * 0.28, k);
    }

    // Swirl vigorously inside compressor & combustor, straighten out exhaust nozzle
    const swirl = smoothstep(-1.5, 0.8, x) * 1.35 - smoothstep(1.1, 3.2, x) * 0.75;
    const phi = s.phi + swirl;
    const fadeScale = smoothstep(0.0, 0.06, u) * smoothstep(1.0, 0.88, u);
    const stretch = x > 2.6 ? 1.85 : x > 0.2 ? 1.15 : 0.72;

    _dummy.position.set(x, -r * Math.sin(phi), r * Math.cos(phi));
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.set(stretch * fadeScale, fadeScale * 1.15, fadeScale * 1.15);
    _dummy.updateMatrix();
    engine.coreParticles.setMatrixAt(i, _dummy.matrix);

    // Physical thermal color ramp by axial coordinate X
    const compT = smoothstep(-1.25, 0.15, x);
    const fireT = smoothstep(0.1, 0.55, x);
    _tmpColor.copy(_cCold).lerp(_cWarm, compT).lerp(_cHot, fireT);
    if (x > 0.25 && x < 1.15) {
      _tmpColor.lerp(_cWhiteHot, 0.35);
    }
    engine.coreParticles.setColorAt(i, _tmpColor);
  }
  engine.coreParticles.instanceMatrix.needsUpdate = true;
  if (engine.coreParticles.instanceColor) {
    engine.coreParticles.instanceColor.needsUpdate = true;
  }
}
