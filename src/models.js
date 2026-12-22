import * as THREE from 'three';

// Engine centerline along X: front intake at -3.3, rear exhaust plug tip at +4.25
// LatheGeometry revolves around Y; with rotation.z = -Math.PI / 2:
//   wx = vy (axial X), wy = -r * sin(phi), wz = r * cos(phi)
// Camera-facing upper-front cutaway sector (+Z, +Y): phi in [-0.62*PI, +0.26*PI] (158 deg)
const CUT_PHI_START = -0.62 * Math.PI;
const CUT_PHI_LEN = 0.88 * Math.PI;
const BASE_PHI_START = CUT_PHI_START + CUT_PHI_LEN; // +0.26 * PI
const BASE_PHI_LEN = Math.PI * 2 - CUT_PHI_LEN;     // 1.12 * PI

function makeLatheOnX(points, segments, phiStart = 0, phiLength = Math.PI * 2) {
  const geo = new THREE.LatheGeometry(points, segments, phiStart, phiLength);
  geo.rotateZ(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create solid machined cut-edge cap strips closing a double-walled Lathe cutaway shell
 * at a given azimuth angle `phi`, giving authentic thick aerospace cutaway cross-sections.
 */
function makeCutEdgeCap(outerPts, innerPts, phi) {
  // outerPts and innerPts share same length and axial ordering
  const n = outerPts.length;
  const positions = [];
  const indices = [];
  const sinP = Math.sin(phi);
  const cosP = Math.cos(phi);

  for (let i = 0; i < n; i++) {
    const o = outerPts[i];
    const inn = innerPts[i];
    // wx = y, wy = -r*sin(phi), wz = r*cos(phi)
    positions.push(o.y, -o.x * sinP, o.x * cosP);
    positions.push(inn.y, -inn.x * sinP, inn.x * cosP);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build a thick double-walled axisymmetric shell (outer + inner + front/rear lips + cut caps)
 */
function buildThickShellGroup(outerPts, innerPts, segments, phiStart, phiLen, shellMat, innerMat, cutEdgeMat) {
  const group = new THREE.Group();

  const outerGeo = makeLatheOnX(outerPts, segments, phiStart, phiLen);
  const outerMesh = new THREE.Mesh(outerGeo, shellMat);
  group.add(outerMesh);

  // Reverse inner points so normals face inward toward axis
  const revInner = [...innerPts].reverse();
  const innerGeo = makeLatheOnX(revInner, segments, phiStart, phiLen);
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  group.add(innerMesh);

  // Front & rear annular rim caps connecting outer[0]->inner[0] and outer[last]->inner[last]
  const frontLipGeo = makeLatheOnX([innerPts[0], outerPts[0]], segments, phiStart, phiLen);
  group.add(new THREE.Mesh(frontLipGeo, cutEdgeMat));

  const rearLipGeo = makeLatheOnX(
    [outerPts[outerPts.length - 1], innerPts[innerPts.length - 1]],
    segments,
    phiStart,
    phiLen
  );
  group.add(new THREE.Mesh(rearLipGeo, cutEdgeMat));

  // Cutaway side-wall bevel caps if partial revolution
  if (phiLen < Math.PI * 1.99) {
    const cap1 = new THREE.Mesh(makeCutEdgeCap(outerPts, innerPts, phiStart), cutEdgeMat);
    const cap2 = new THREE.Mesh(makeCutEdgeCap(outerPts, innerPts, phiStart + phiLen), cutEdgeMat);
    cap1.material = cutEdgeMat.clone();
    cap1.material.side = THREE.DoubleSide;
    cap2.material = cap1.material;
    group.add(cap1, cap2);
  }

  return group;
}

/**
 * Procedural cambered, twisted, swept 3D airfoil blade BufferGeometry (aligned radially along +Y)
 */
function createAirfoilBladeGeometry({
  rHub,
  rTip,
  chordRoot,
  chordTip,
  thicknessRoot,
  thicknessTip,
  twistRoot,
  twistTip,
  sweep = 0.0,
  camber = 0.09,
  radialSegs = 12,
  chordSegs = 14,
}) {
  const ringVerts = chordSegs * 2;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= radialSegs; i++) {
    const v = i / radialSegs;
    const r = THREE.MathUtils.lerp(rHub, rTip, v);
    const chord = THREE.MathUtils.lerp(chordRoot, chordTip, v);
    const thick = THREE.MathUtils.lerp(thicknessRoot, thicknessTip, v);
    const twist = THREE.MathUtils.lerp(twistRoot, twistTip, v);
    // Subtle wide-chord S-sweep characteristic of modern titanium turbofan blades
    const xSweep = sweep * Math.sin(v * Math.PI * 0.85);
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);

    for (let j = 0; j < ringVerts; j++) {
      const upper = j < chordSegs;
      const u = upper ? j / chordSegs : (ringVerts - j) / chordSegs;
      const xc = (u - 0.5) * chord;
      // NACA-style symmetric thickness distribution + parabolic camber
      const yt =
        thick *
        (2.969 * Math.sqrt(Math.max(u, 0.0001)) -
          1.26 * u -
          3.516 * u * u +
          2.843 * u * u * u -
          1.015 * u * u * u * u);
      const yc = camber * chord * 4.0 * u * (1.0 - u);
      const zLocal = yc + (upper ? yt : -yt);

      // Rotate airfoil profile by local blade pitch `twist` in X-Z plane
      const px = xc * cosT - zLocal * sinT + xSweep;
      const pz = xc * sinT + zLocal * cosT;
      positions.push(px, r, pz);
      uvs.push(u, v);
    }
  }

  for (let i = 0; i < radialSegs; i++) {
    for (let j = 0; j < ringVerts; j++) {
      const nextJ = (j + 1) % ringVerts;
      const a = i * ringVerts + j;
      const b = i * ringVerts + nextJ;
      const c = (i + 1) * ringVerts + j;
      const d = (i + 1) * ringVerts + nextJ;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Tip cap
  const tipCenterIdx = positions.length / 3;
  positions.push(sweep * Math.sin(Math.PI * 0.85), rTip, 0);
  uvs.push(0.5, 1.0);
  const topStart = radialSegs * ringVerts;
  for (let j = 0; j < ringVerts; j++) {
    const nextJ = (j + 1) % ringVerts;
    indices.push(topStart + j, tipCenterIdx, topStart + nextJ);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Create an InstancedMesh blade ring around the X axis at axial coordinate `xPos`
 */
function createBladeStage(count, xPos, bladeGeo, material, phaseOffset = 0, cutawayOnly = false) {
  const angles = [];
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + phaseOffset;
    if (cutawayOnly) {
      // Keep stationary stator blades outside the camera-facing cutaway opening so internals stay crystal clear
      const norm = ((ang + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (norm > -0.18 * Math.PI && norm < 0.65 * Math.PI) continue;
    }
    angles.push(ang);
  }

  const inst = new THREE.InstancedMesh(bladeGeo, material, angles.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < angles.length; i++) {
    dummy.position.set(xPos, 0, 0);
    dummy.rotation.set(angles[i], 0, 0);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  return inst;
}

/**
 * Procedural perforated metallic canvas texture for annular combustor liner
 */
function createPerforatedMetalTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Brushed Inconel superalloy base
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#6a5b52');
  grad.addColorStop(0.5, '#8c694f');
  grad.addColorStop(1, '#5d473b');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Fine circumferential machining streaks
  ctx.strokeStyle = 'rgba(255,235,210,0.08)';
  for (let y = 0; y < 256; y += 3) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Precision cooling dilution holes
  const rows = [48, 96, 148, 198];
  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const y = rows[rIdx];
    const radius = rIdx === 1 || rIdx === 2 ? 7 : 5;
    const step = 32;
    const offset = (rIdx % 2) * 16;
    for (let x = offset + 12; x < 512; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, radius + 2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 165, 80, 0.35)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#180c06';
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Procedural 12-lobe scalloped chevron exhaust nozzle (modern GEnx / Trent XWB style)
 */
function createChevronNozzleGeometry(xStart, xEnd, rStart, rEnd, lobes = 12, radialSegs = 144, axialSegs = 22) {
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= axialSegs; i++) {
    const t = i / axialSegs;
    for (let j = 0; j <= radialSegs; j++) {
      const u = j / radialSegs;
      const theta = u * Math.PI * 2;
      // Chevron sawtooth extension peaks toward the rear rim
      const chevronWave = Math.pow(0.5 + 0.5 * Math.cos(theta * lobes), 1.35);
      const xExtend = t * t * 0.28 * chevronWave;
      const x = THREE.MathUtils.lerp(xStart, xEnd, t) + xExtend;
      // Subtle aerodynamic inward curvature + chevron tip scallop
      const rBase = THREE.MathUtils.lerp(rStart, rEnd, Math.pow(t, 0.88));
      const r = rBase - t * t * 0.032 * chevronWave;

      positions.push(x, Math.sin(theta) * r, Math.cos(theta) * r);
      uvs.push(u, t);
    }
  }

  const stride = radialSegs + 1;
  for (let i = 0; i < axialSegs; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = (i + 1) * stride + j;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Custom GLSL shader for deterministic glowing airflow ribbons (cold cyan OR thermal X-gradient)
 */
function createAirflowRibbonMaterial({ thermalMode = false, speed = 1.6, dashFreq = 4.5, phaseOffset = 0 }) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.45 },
      uSpeed: { value: speed },
      uDashFreq: { value: dashFreq },
      uPhase: { value: phaseOffset },
      uThermalMode: { value: thermalMode ? 1.0 : 0.0 },
      uColdColor: { value: new THREE.Color('#0ea5e9') },
      uColdCore: { value: new THREE.Color('#7dd3fc') },
      uWarmCompress: { value: new THREE.Color('#f59e0b') },
      uHotFire: { value: new THREE.Color('#ff5412') },
      uHotBright: { value: new THREE.Color('#ffb85c') },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uSpeed;
      uniform float uDashFreq;
      uniform float uPhase;
      uniform float uThermalMode;
      uniform vec3 uColdColor;
      uniform vec3 uColdCore;
      uniform vec3 uWarmCompress;
      uniform vec3 uHotFire;
      uniform vec3 uHotBright;

      varying vec2 vUv;
      varying vec3 vLocalPos;

      void main() {
        float endFade = smoothstep(0.0, 0.09, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

        float flowPos = vUv.x * uDashFreq - uTime * uSpeed + uPhase;
        float pulse1 = pow(0.5 + 0.5 * sin(flowPos * 6.28318), 2.6);
        float pulse2 = pow(0.5 + 0.5 * sin((flowPos * 2.1 + 0.37) * 6.28318), 4.5);
        float energy = 0.22 + 0.65 * pulse1 + 0.28 * pulse2;

        vec3 col;
        if (uThermalMode < 0.5) {
          col = mix(uColdColor, uColdCore, pulse1 * 0.52);
        } else {
          float x = vLocalPos.x;
          float compT = smoothstep(-1.35, 0.15, x);
          float fireT = smoothstep(0.08, 0.58, x);
          vec3 c1 = mix(uColdColor, uWarmCompress, compT);
          vec3 c2 = mix(c1, uHotFire, fireT);
          col = mix(c2, uHotBright, pulse1 * 0.42 * (0.3 + 0.7 * fireT));
        }

        float alpha = endFade * (0.22 + 0.78 * energy) * uOpacity;
        gl_FragColor = vec4(col * (0.85 + 0.35 * pulse1), alpha);
      }
    `,
  });
}

/**
 * Build procedural volumetric combustor flame torus shader (rich saturated amber/orange fire without white blowout)
 */
function createCombustorFlameMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPos;
      void main() {
        vUv = uv;
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.07;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        float axial = vUv.y;
        vec2 p = vec2(vUv.x * 16.0 + uTime * 1.2, axial * 5.5 - uTime * 5.2);
        float n1 = fbm(p);
        float n2 = fbm(p * 2.2 + vec2(3.7, -uTime * 3.4));
        float flame = n1 * 0.62 + n2 * 0.45;

        float envelope = smoothstep(0.0, 0.16, axial) * smoothstep(1.0, 0.68, axial);
        float heat = clamp(flame * envelope * 1.48, 0.0, 1.0);

        vec3 deepRed   = vec3(0.78, 0.14, 0.01);
        vec3 orange    = vec3(1.08, 0.38, 0.04);
        vec3 goldCore  = vec3(1.32, 0.92, 0.30);

        vec3 col = mix(deepRed, orange, smoothstep(0.16, 0.56, heat));
        col = mix(col, goldCore, smoothstep(0.62, 0.96, heat));

        float alpha = smoothstep(0.18, 0.72, heat) * 0.82 * clamp(uIntensity, 0.4, 1.15);
        gl_FragColor = vec4(col * clamp(uIntensity, 0.65, 1.18), alpha);
      }
    `,
  });
}

/**
 * Build glowing rear-to-front torque energy transfer sheath for coaxial shafts (Stage 4 highlight)
 */
function createShaftTorqueMaterial(colorHex, speed) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0.0 },
      uColor: { value: new THREE.Color(colorHex) },
      uSpeed: { value: speed },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      uniform float uSpeed;
      varying vec2 vUv;

      void main() {
        float chevron = vUv.y * 9.0 + uTime * uSpeed + abs(fract(vUv.x * 3.0) - 0.5) * 0.75;
        float band = pow(0.5 + 0.5 * sin(chevron * 6.28318), 4.5);
        float ends = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.92, vUv.y);
        float alpha = (0.14 + 0.86 * band) * ends * uOpacity;
        vec3 col = uColor * (0.95 + 0.45 * band);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Build crisp fiery amber-orange core exhaust plume exiting the chevron nozzle
 */
function createExhaustPlumeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0.9 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        float t = vUv.y;
        float streak = 0.5 + 0.5 * sin(vUv.x * 37.699 + sin(t * 10.0 - uTime * 12.0) * 1.3);
        float machDiamond = pow(0.5 + 0.5 * cos(t * 16.0 - uTime * 16.0), 2.4) * (1.0 - t);
        float axialFade = smoothstep(0.0, 0.05, t) * pow(1.0 - t, 1.45);

        vec3 coreGold  = vec3(1.28, 0.84, 0.28);
        vec3 midOrange = vec3(1.05, 0.36, 0.05);
        vec3 tailRed   = vec3(0.68, 0.14, 0.02);

        vec3 col = mix(coreGold, midOrange, smoothstep(0.04, 0.44, t));
        col = mix(col, tailRed, smoothstep(0.42, 0.94, t));
        col += vec3(0.32, 0.18, 0.04) * machDiamond;

        float alpha = axialFade * (0.48 + 0.48 * streak) * clamp(uIntensity, 0.35, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export function buildTurbofanEngine(scene) {
  const engineRoot = new THREE.Group();
  scene.add(engineRoot);

  // =========================================================================
  // 1. PHYSICALLY BASED INDUSTRIAL AEROSPACE MATERIALS
  // =========================================================================
  const matNacelleOuter = new THREE.MeshPhysicalMaterial({
    color: '#6b7c8e',
    metalness: 0.72,
    roughness: 0.32,
    clearcoat: 0.45,
    clearcoatRoughness: 0.24,
  });

  const matNacelleInner = new THREE.MeshPhysicalMaterial({
    color: '#2b3947',
    metalness: 0.65,
    roughness: 0.46,
  });

  const matMachinedSilver = new THREE.MeshPhysicalMaterial({
    color: '#c7d3df',
    metalness: 0.92,
    roughness: 0.2,
    clearcoat: 0.2,
  });

  const matIntakeLip = new THREE.MeshPhysicalMaterial({
    color: '#d8e3ee',
    metalness: 0.95,
    roughness: 0.14,
    clearcoat: 0.35,
  });

  const matTitaniumFan = new THREE.MeshPhysicalMaterial({
    color: '#8f9fae',
    metalness: 0.88,
    roughness: 0.24,
    clearcoat: 0.18,
  });

  const matSpinnerBlack = new THREE.MeshPhysicalMaterial({
    color: '#1b222a',
    metalness: 0.3,
    roughness: 0.36,
    clearcoat: 0.35,
  });

  const matWhiteSpiral = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    roughness: 0.35,
    metalness: 0.1,
    emissive: '#94a3b8',
    emissiveIntensity: 0.18,
  });

  const matCoreCowl = new THREE.MeshPhysicalMaterial({
    color: '#465463',
    metalness: 0.8,
    roughness: 0.34,
  });

  const matCompressorRotor = new THREE.MeshPhysicalMaterial({
    color: '#a3b1bf',
    metalness: 0.9,
    roughness: 0.22,
  });

  const matCompressorWarm = new THREE.MeshPhysicalMaterial({
    color: '#c4b196',
    metalness: 0.88,
    roughness: 0.25,
  });

  const matStatorDark = new THREE.MeshPhysicalMaterial({
    color: '#5c6b7a',
    metalness: 0.82,
    roughness: 0.34,
  });

  const matLpShaft = new THREE.MeshPhysicalMaterial({
    color: '#b7c7d8',
    metalness: 0.94,
    roughness: 0.16,
  });

  const matHpShaft = new THREE.MeshPhysicalMaterial({
    color: '#8798aa',
    metalness: 0.9,
    roughness: 0.22,
    side: THREE.DoubleSide,
  });

  const matCombustorLiner = new THREE.MeshPhysicalMaterial({
    map: createPerforatedMetalTexture(),
    metalness: 0.78,
    roughness: 0.4,
    emissive: '#ff5a14',
    emissiveIntensity: 0.28,
    side: THREE.DoubleSide,
  });

  const matHpTurbine = new THREE.MeshPhysicalMaterial({
    color: '#bf855c',
    metalness: 0.86,
    roughness: 0.28,
    emissive: '#ff4d0a',
    emissiveIntensity: 0.25,
  });

  const matLpTurbine = new THREE.MeshPhysicalMaterial({
    color: '#a67f66',
    metalness: 0.86,
    roughness: 0.28,
    emissive: '#d9480f',
    emissiveIntensity: 0.14,
  });

  const matChevronNozzle = new THREE.MeshPhysicalMaterial({
    color: '#7a8796',
    metalness: 0.88,
    roughness: 0.28,
    side: THREE.DoubleSide,
  });

  const matExhaustPlug = new THREE.MeshPhysicalMaterial({
    color: '#8f6c58',
    metalness: 0.85,
    roughness: 0.32,
    emissive: '#8f3008',
    emissiveIntensity: 0.2,
  });

  const matCutEdge = new THREE.MeshPhysicalMaterial({
    color: '#8e9eae',
    metalness: 0.84,
    roughness: 0.36,
  });

  // =========================================================================
  // 2. OUTER NACELLE (BASE PERMANENT SHELL + REMOVABLE 158° CUTAWAY SHELL)
  // =========================================================================
  const nacelleOuterPts = [
    new THREE.Vector2(1.76, -3.12),
    new THREE.Vector2(1.94, -2.96),
    new THREE.Vector2(2.06, -2.50),
    new THREE.Vector2(2.08, -1.70),
    new THREE.Vector2(2.02, -0.70),
    new THREE.Vector2(1.88, 0.35),
    new THREE.Vector2(1.66, 1.15),
    new THREE.Vector2(1.48, 1.55),
  ];

  const nacelleInnerPts = [
    new THREE.Vector2(1.72, -3.12),
    new THREE.Vector2(1.69, -2.85),
    new THREE.Vector2(1.74, -2.25),
    new THREE.Vector2(1.76, -1.55),
    new THREE.Vector2(1.72, -0.65),
    new THREE.Vector2(1.62, 0.35),
    new THREE.Vector2(1.50, 1.15),
    new THREE.Vector2(1.42, 1.55),
  ];

  const nacelleBaseGroup = buildThickShellGroup(
    nacelleOuterPts,
    nacelleInnerPts,
    64,
    BASE_PHI_START,
    BASE_PHI_LEN,
    matNacelleOuter,
    matNacelleInner,
    matCutEdge
  );
  engineRoot.add(nacelleBaseGroup);

  // Polished aerodynamic intake nose lip ring (front intact ring in Stage 1, smoothly clips/opens with cutaway)
  const intakeLipPts = [
    new THREE.Vector2(1.70, -2.95),
    new THREE.Vector2(1.72, -3.18),
    new THREE.Vector2(1.80, -3.26),
    new THREE.Vector2(1.91, -3.16),
    new THREE.Vector2(1.96, -2.95),
  ];
  const intakeLipBase = new THREE.Mesh(
    makeLatheOnX(intakeLipPts, 64, BASE_PHI_START, BASE_PHI_LEN),
    matIntakeLip
  );
  nacelleBaseGroup.add(intakeLipBase);

  // Structural circumferential ribs inside nacelle bypass casing (visible in cutaway!)
  for (const xRib of [-2.45, -1.55, -0.65, 0.35]) {
    const r = xRib < -0.5 ? 1.88 : 1.72;
    const ribGeo = makeLatheOnX(
      [
        new THREE.Vector2(r - 0.1, xRib - 0.045),
        new THREE.Vector2(r + 0.08, xRib - 0.045),
        new THREE.Vector2(r + 0.08, xRib + 0.045),
        new THREE.Vector2(r - 0.1, xRib + 0.045),
      ],
      48,
      BASE_PHI_START,
      BASE_PHI_LEN
    );
    nacelleBaseGroup.add(new THREE.Mesh(ribGeo, matMachinedSilver));
  }

  // Bottom Accessory Gearbox (AGB) & fuel/oil plumbing (matches reference_1 & reference_4 bottom detail)
  const agbGroup = new THREE.Group();
  const agbMain = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.42, 0.72), matCoreCowl);
  agbMain.position.set(-1.35, -2.05, 0.0);
  agbGroup.add(agbMain);

  const agbCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.85, 20), matMachinedSilver);
  agbCyl.rotation.z = Math.PI / 2;
  agbCyl.position.set(-1.32, -2.28, 0.18);
  agbGroup.add(agbCyl);

  for (let p = 0; p < 3; p++) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-1.85, -2.05 - p * 0.07, 0.25 - p * 0.1),
      new THREE.Vector3(-1.1, -2.18 - p * 0.05, 0.32 - p * 0.08),
      new THREE.Vector3(-0.35, -1.85 - p * 0.06, 0.18),
      new THREE.Vector3(0.25, -0.95, 0.12),
    ]);
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.024, 8, false), matMachinedSilver);
    agbGroup.add(pipe);
  }
  nacelleBaseGroup.add(agbGroup);

  // Removable 158° cutaway outer nacelle sector (transparent-capable clone materials for smooth Stage 2 open!)
  const matNacelleCutOuter = matNacelleOuter.clone();
  matNacelleCutOuter.transparent = true;
  const matNacelleCutInner = matNacelleInner.clone();
  matNacelleCutInner.transparent = true;
  const matNacelleCutLip = matIntakeLip.clone();
  matNacelleCutLip.transparent = true;

  const nacelleCutawayGroup = buildThickShellGroup(
    nacelleOuterPts,
    nacelleInnerPts,
    48,
    CUT_PHI_START,
    CUT_PHI_LEN,
    matNacelleCutOuter,
    matNacelleCutInner,
    matNacelleCutLip
  );
  const intakeLipCut = new THREE.Mesh(
    makeLatheOnX(intakeLipPts, 48, CUT_PHI_START, CUT_PHI_LEN),
    matNacelleCutLip
  );
  nacelleCutawayGroup.add(intakeLipCut);
  engineRoot.add(nacelleCutawayGroup);

  // =========================================================================
  // 3. INNER CORE HOUSING (SPLITTER LIP, COMPRESSOR CASE, TURBINE CASE)
  // =========================================================================
  const coreOuterPts = [
    new THREE.Vector2(0.84, -1.72),
    new THREE.Vector2(0.95, -1.42),
    new THREE.Vector2(0.92, -0.75),
    new THREE.Vector2(0.85, 0.10),
    new THREE.Vector2(0.94, 0.55),
    new THREE.Vector2(0.92, 1.05),
    new THREE.Vector2(0.95, 1.65),
    new THREE.Vector2(1.06, 2.35),
    new THREE.Vector2(0.94, 2.70),
  ];
  const coreInnerPts = [
    new THREE.Vector2(0.80, -1.72),
    new THREE.Vector2(0.80, -1.42),
    new THREE.Vector2(0.75, -0.75),
    new THREE.Vector2(0.68, 0.10),
    new THREE.Vector2(0.78, 0.55),
    new THREE.Vector2(0.77, 1.05),
    new THREE.Vector2(0.80, 1.65),
    new THREE.Vector2(0.95, 2.35),
    new THREE.Vector2(0.86, 2.70),
  ];

  const coreBaseGroup = buildThickShellGroup(
    coreOuterPts,
    coreInnerPts,
    56,
    BASE_PHI_START,
    BASE_PHI_LEN,
    matCoreCowl,
    matStatorDark,
    matCutEdge
  );
  engineRoot.add(coreBaseGroup);

  // Bolted axial casing flanges along the core housing (industrial realism!)
  const flangeXs = [-1.1, -0.15, 0.22, 1.08, 1.62, 2.66];
  const boltGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.06, 8);
  boltGeo.rotateZ(Math.PI / 2);
  const boltMatrices = [];
  const dummyBolt = new THREE.Object3D();

  for (const fx of flangeXs) {
    const rFlange = fx > 1.5 ? 1.03 : 0.94;
    const fGeo = makeLatheOnX(
      [
        new THREE.Vector2(rFlange - 0.05, fx - 0.035),
        new THREE.Vector2(rFlange + 0.055, fx - 0.035),
        new THREE.Vector2(rFlange + 0.055, fx + 0.035),
        new THREE.Vector2(rFlange - 0.05, fx + 0.035),
      ],
      48,
      BASE_PHI_START,
      BASE_PHI_LEN
    );
    coreBaseGroup.add(new THREE.Mesh(fGeo, matMachinedSilver));

    for (let b = 0; b < 24; b++) {
      const phi = BASE_PHI_START + (b / 23) * BASE_PHI_LEN;
      dummyBolt.position.set(fx, -(rFlange + 0.02) * Math.sin(phi), (rFlange + 0.02) * Math.cos(phi));
      dummyBolt.rotation.set(0, 0, 0);
      dummyBolt.updateMatrix();
      boltMatrices.push(dummyBolt.matrix.clone());
    }
  }
  const boltInst = new THREE.InstancedMesh(boltGeo, matMachinedSilver, boltMatrices.length);
  boltMatrices.forEach((m, idx) => boltInst.setMatrixAt(idx, m));
  boltInst.instanceMatrix.needsUpdate = true;
  coreBaseGroup.add(boltInst);

  // Removable cutaway core casing (visible in Stage 1-2, opens cleanly in Stage 3-5!)
  const matCoreCutOuter = matCoreCowl.clone();
  matCoreCutOuter.transparent = true;
  const matCoreCutInner = matStatorDark.clone();
  matCoreCutInner.transparent = true;
  const matCoreCutEdge = matCutEdge.clone();
  matCoreCutEdge.transparent = true;

  const coreCutawayGroup = buildThickShellGroup(
    coreOuterPts,
    coreInnerPts,
    40,
    CUT_PHI_START,
    CUT_PHI_LEN,
    matCoreCutOuter,
    matCoreCutInner,
    matCoreCutEdge
  );
  engineRoot.add(coreCutawayGroup);

  // =========================================================================
  // 4. STATIONARY STRUCTURAL VANES (BYPASS OGVs & CORE STATORS)
  // =========================================================================
  const statorGroup = new THREE.Group();
  engineRoot.add(statorGroup);

  // 32 Bypass Outlet Guide Vanes (straighten fan swirl inside wide bypass duct)
  const ogvGeo = createAirfoilBladeGeometry({
    rHub: 0.90,
    rTip: 1.74,
    chordRoot: 0.24,
    chordTip: 0.26,
    thicknessRoot: 0.022,
    thicknessTip: 0.02,
    twistRoot: -0.18,
    twistTip: -0.06,
    sweep: 0.03,
    camber: 0.04,
    radialSegs: 6,
    chordSegs: 8,
  });
  statorGroup.add(createBladeStage(32, -1.25, ogvGeo, matStatorDark, 0.04, true));

  // Stationary compressor stator vane rings (between rotor disks, cut open on camera side)
  const hpCompStatorXs = [-0.82, -0.64, -0.46, -0.28, -0.10, 0.08];
  hpCompStatorXs.forEach((sx, idx) => {
    const t = idx / (hpCompStatorXs.length - 1);
    const statorGeo = createAirfoilBladeGeometry({
      rHub: THREE.MathUtils.lerp(0.42, 0.52, t),
      rTip: THREE.MathUtils.lerp(0.75, 0.67, t),
      chordRoot: 0.085,
      chordTip: 0.075,
      thicknessRoot: 0.012,
      thicknessTip: 0.01,
      twistRoot: -0.42,
      twistTip: -0.28,
      camber: -0.06,
      radialSegs: 4,
      chordSegs: 6,
    });
    statorGroup.add(createBladeStage(38 + idx * 3, sx, statorGeo, matStatorDark, idx * 0.21, true));
  });

  // =========================================================================
  // 5. LOW-PRESSURE SPOOL (SPINNER + 22 FAN BLADES + LP BOOSTER + INNER LP SHAFT + 4-STAGE LP TURBINE)
  // =========================================================================
  const lpSpoolGroup = new THREE.Group();
  engineRoot.add(lpSpoolGroup);

  // Conical Nose Spinner with crisp 3D white painted spiral
  const spinnerPts = [
    new THREE.Vector2(0.004, -3.14),
    new THREE.Vector2(0.09, -2.98),
    new THREE.Vector2(0.26, -2.68),
    new THREE.Vector2(0.44, -2.32),
    new THREE.Vector2(0.50, -2.14),
    new THREE.Vector2(0.46, -1.85),
  ];
  const spinnerMesh = new THREE.Mesh(makeLatheOnX(spinnerPts, 48), matSpinnerBlack);
  lpSpoolGroup.add(spinnerMesh);

  // Polished silver tip cap on spinner
  const tipPts = [
    new THREE.Vector2(0.002, -3.16),
    new THREE.Vector2(0.088, -2.98),
  ];
  lpSpoolGroup.add(new THREE.Mesh(makeLatheOnX(tipPts, 32), matMachinedSilver));

  // 3D White Spinner Spiral (makes rotation unmistakably vivid!)
  const spiralPts = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = THREE.MathUtils.lerp(-3.04, -2.26, t);
    const r = THREE.MathUtils.lerp(0.065, 0.47, Math.pow(t, 0.92)) + 0.008;
    const ang = t * Math.PI * 3.1;
    spiralPts.push(new THREE.Vector3(x, Math.sin(ang) * r, Math.cos(ang) * r));
  }
  const spiralGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiralPts), 56, 0.019, 8, false);
  lpSpoolGroup.add(new THREE.Mesh(spiralGeo, matWhiteSpiral));

  // 22 Wide-Chord Swept Titanium Fan Blades
  const fanBladeGeo = createAirfoilBladeGeometry({
    rHub: 0.46,
    rTip: 1.70,
    chordRoot: 0.36,
    chordTip: 0.56,
    thicknessRoot: 0.036,
    thicknessTip: 0.018,
    twistRoot: 0.72,
    twistTip: 0.30,
    sweep: 0.14,
    camber: 0.11,
    radialSegs: 14,
    chordSegs: 14,
  });
  lpSpoolGroup.add(createBladeStage(22, -2.04, fanBladeGeo, matTitaniumFan, 0, false));

  // 3-Stage LP Booster Compressor (attached to LP spool right behind fan hub)
  const lpBoosterXs = [-1.58, -1.38, -1.18];
  lpBoosterXs.forEach((bx, idx) => {
    const t = idx / 2;
    const rHub = THREE.MathUtils.lerp(0.36, 0.42, t);
    const rTip = THREE.MathUtils.lerp(0.79, 0.75, t);
    const disk = new THREE.Mesh(
      new THREE.CylinderGeometry(rHub, rHub, 0.11, 36).rotateZ(Math.PI / 2),
      matCompressorRotor
    );
    disk.position.x = bx;
    lpSpoolGroup.add(disk);

    const bGeo = createAirfoilBladeGeometry({
      rHub: rHub - 0.01,
      rTip,
      chordRoot: 0.12,
      chordTip: 0.10,
      thicknessRoot: 0.016,
      thicknessTip: 0.011,
      twistRoot: 0.58,
      twistTip: 0.34,
      camber: 0.08,
      radialSegs: 6,
      chordSegs: 8,
    });
    lpSpoolGroup.add(createBladeStage(28 + idx * 4, bx, bGeo, matCompressorRotor, idx * 0.3, false));
  });

  // INNER SOLID LOW-PRESSURE CENTRAL SHAFT (connects Front Fan & LP Booster all the way to Rear 4-Stage LP Turbine!)
  const lpShaftPts = [
    new THREE.Vector2(0.135, -2.20),
    new THREE.Vector2(0.135, 2.72),
  ];
  const lpShaftMesh = new THREE.Mesh(makeLatheOnX(lpShaftPts, 36), matLpShaft);
  lpSpoolGroup.add(lpShaftMesh);

  // Machined spline rings along LP shaft so rotation is clearly visible in close-up
  for (let s = -1.9; s <= 2.55; s += 0.38) {
    const spline = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.04, 16).rotateZ(Math.PI / 2),
      matMachinedSilver
    );
    spline.position.x = s;
    lpSpoolGroup.add(spline);
  }

  // 4-Stage Low-Pressure Turbine (at rear, expanding blade height to extract remaining gas energy for giant fan!)
  const lpTurbineXs = [1.74, 1.98, 2.24, 2.50];
  lpTurbineXs.forEach((tx, idx) => {
    const t = idx / 3;
    const rHub = THREE.MathUtils.lerp(0.40, 0.34, t);
    const rTip = THREE.MathUtils.lerp(0.78, 0.92, t);
    const hubDisk = new THREE.Mesh(
      new THREE.CylinderGeometry(rHub, rHub, 0.13, 36).rotateZ(Math.PI / 2),
      matLpTurbine
    );
    hubDisk.position.x = tx;
    lpSpoolGroup.add(hubDisk);

    const tGeo = createAirfoilBladeGeometry({
      rHub: rHub - 0.01,
      rTip,
      chordRoot: 0.14,
      chordTip: 0.12,
      thicknessRoot: 0.018,
      thicknessTip: 0.012,
      twistRoot: -0.62,
      twistTip: -0.36,
      camber: -0.1,
      radialSegs: 7,
      chordSegs: 8,
    });
    lpSpoolGroup.add(createBladeStage(42 + idx * 4, tx, tGeo, matLpTurbine, idx * 0.25, false));
  });

  // =========================================================================
  // 6. HIGH-PRESSURE SPOOL (6-STAGE HP COMPRESSOR + OUTER HOLLOW COAXIAL HP SHAFT + 2-STAGE HP TURBINE)
  // =========================================================================
  const hpSpoolGroup = new THREE.Group();
  engineRoot.add(hpSpoolGroup);

  // OUTER CONCENTRIC HOLLOW HIGH-PRESSURE SHAFT (cut open with a 110° sleeve slot so inner LP shaft is visible inside!)
  const hpShaftOuter = new THREE.Mesh(
    makeLatheOnX(
      [
        new THREE.Vector2(0.245, -0.98),
        new THREE.Vector2(0.245, 1.56),
      ],
      36,
      0.35 * Math.PI,
      1.38 * Math.PI
    ),
    matHpShaft
  );
  hpSpoolGroup.add(hpShaftOuter);

  // Full rings at both ends of HP shaft connecting to HP compressor drum & HP turbine drum
  for (const hx of [-0.96, 0.12, 1.15, 1.54]) {
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.245, 0.024, 12, 32).rotateY(Math.PI / 2),
      matMachinedSilver
    );
    collar.position.x = hx;
    hpSpoolGroup.add(collar);
  }

  // 6-Stage High-Pressure Axial Compressor (progressively narrowing passage = high pressure & rising temp!)
  const hpCompXs = [-0.91, -0.73, -0.55, -0.37, -0.19, -0.01];
  hpCompXs.forEach((cx, idx) => {
    const t = idx / (hpCompXs.length - 1);
    const rHub = THREE.MathUtils.lerp(0.43, 0.53, t);
    const rTip = THREE.MathUtils.lerp(0.74, 0.67, t);
    const stageMat = idx >= 3 ? matCompressorWarm : matCompressorRotor;

    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(rHub, rHub, 0.11, 36).rotateZ(Math.PI / 2),
      stageMat
    );
    drum.position.x = cx;
    hpSpoolGroup.add(drum);

    const cGeo = createAirfoilBladeGeometry({
      rHub: rHub - 0.01,
      rTip,
      chordRoot: 0.095,
      chordTip: 0.082,
      thicknessRoot: 0.013,
      thicknessTip: 0.009,
      twistRoot: 0.56,
      twistTip: 0.34,
      camber: 0.08,
      radialSegs: 5,
      chordSegs: 7,
    });
    hpSpoolGroup.add(createBladeStage(34 + idx * 4, cx, cGeo, stageMat, idx * 0.19, false));
  });

  // 2-Stage High-Pressure Turbine (directly behind annular combustor, drives HP compressor!)
  const hpTurbineXs = [1.19, 1.44];
  hpTurbineXs.forEach((tx, idx) => {
    const rHub = 0.45 - idx * 0.02;
    const rTip = 0.72 + idx * 0.03;
    const disk = new THREE.Mesh(
      new THREE.CylinderGeometry(rHub, rHub, 0.14, 36).rotateZ(Math.PI / 2),
      matHpTurbine
    );
    disk.position.x = tx;
    hpSpoolGroup.add(disk);

    const htGeo = createAirfoilBladeGeometry({
      rHub: rHub - 0.01,
      rTip,
      chordRoot: 0.14,
      chordTip: 0.125,
      thicknessRoot: 0.02,
      thicknessTip: 0.014,
      twistRoot: -0.66,
      twistTip: -0.40,
      camber: -0.11,
      radialSegs: 6,
      chordSegs: 8,
    });
    hpSpoolGroup.add(createBladeStage(40 + idx * 4, tx, htGeo, matHpTurbine, idx * 0.32, false));
  });

  // =========================================================================
  // 7. PERFORATED ANNULAR COMBUSTION CHAMBER + 16 FUEL NOZZLES + FLAME TORUS
  // =========================================================================
  const combustorGroup = new THREE.Group();
  engineRoot.add(combustorGroup);

  // Outer perforated annular liner (cut open on camera side to expose fire!)
  const linerOuterPts = [
    new THREE.Vector2(0.62, 0.22),
    new THREE.Vector2(0.73, 0.36),
    new THREE.Vector2(0.74, 0.84),
    new THREE.Vector2(0.69, 1.07),
  ];
  const linerInnerPts = [
    new THREE.Vector2(0.46, 0.22),
    new THREE.Vector2(0.41, 0.36),
    new THREE.Vector2(0.41, 0.84),
    new THREE.Vector2(0.45, 1.07),
  ];
  combustorGroup.add(
    new THREE.Mesh(makeLatheOnX(linerOuterPts, 48, BASE_PHI_START, BASE_PHI_LEN), matCombustorLiner)
  );
  combustorGroup.add(
    new THREE.Mesh(makeLatheOnX(linerInnerPts, 48, BASE_PHI_START, BASE_PHI_LEN), matCombustorLiner)
  );

  // 16 Radial Fuel Injector Nozzles + glowing atomized fuel spray cones
  const fuelSprayMat = new THREE.MeshBasicMaterial({
    color: '#ffae38',
    transparent: true,
    opacity: 0.55,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const nozzleMetalGeo = new THREE.CylinderGeometry(0.026, 0.036, 0.14, 12);
  nozzleMetalGeo.rotateZ(Math.PI / 2);
  const sprayGeo = new THREE.ConeGeometry(0.085, 0.28, 12, 1, true);
  sprayGeo.rotateZ(Math.PI / 2);

  for (let n = 0; n < 16; n++) {
    const phi = (n / 16) * Math.PI * 2;
    const rInj = 0.57;
    const py = -rInj * Math.sin(phi);
    const pz = rInj * Math.cos(phi);

    const inj = new THREE.Mesh(nozzleMetalGeo, matMachinedSilver);
    inj.position.set(0.22, py, pz);
    combustorGroup.add(inj);

    const spray = new THREE.Mesh(sprayGeo, fuelSprayMat);
    spray.position.set(0.39, py, pz);
    combustorGroup.add(spray);
  }

  // Multi-layer Volumetric Continuous Flame Torus inside Annular Combustor
  const flameMat = createCombustorFlameMaterial();
  const flameLayers = [
    { r: 0.57, x0: 0.28, x1: 1.08, scaleR: 0.12 },
    { r: 0.56, x0: 0.32, x1: 1.05, scaleR: 0.085 },
    { r: 0.58, x0: 0.26, x1: 1.12, scaleR: 0.145 },
  ];
  flameLayers.forEach((layer, idx) => {
    const fPts = [
      new THREE.Vector2(layer.r - layer.scaleR * 0.4, layer.x0),
      new THREE.Vector2(layer.r + layer.scaleR * 0.5, (layer.x0 + layer.x1) * 0.45),
      new THREE.Vector2(layer.r + layer.scaleR * 0.3, layer.x1),
    ];
    const fGeo = makeLatheOnX(fPts, 56, 0, Math.PI * 2);
    const fMesh = new THREE.Mesh(fGeo, flameMat);
    fMesh.rotation.x = idx * 1.1;
    combustorGroup.add(fMesh);
  });

  // =========================================================================
  // 8. SCALLOPED 12-LOBE CHEVRON EXHAUST NOZZLE & HEAT-BLUED EXHAUST PLUG
  // =========================================================================
  const nozzleGroup = new THREE.Group();
  engineRoot.add(nozzleGroup);

  const chevronGeo = createChevronNozzleGeometry(2.64, 3.44, 0.94, 0.64, 12);
  const chevronNozzle = new THREE.Mesh(chevronGeo, matChevronNozzle);
  nozzleGroup.add(chevronNozzle);

  // Central exhaust plug cone extending behind the chevron nozzle
  const plugPts = [
    new THREE.Vector2(0.46, 2.66),
    new THREE.Vector2(0.42, 3.08),
    new THREE.Vector2(0.28, 3.60),
    new THREE.Vector2(0.11, 4.02),
    new THREE.Vector2(0.015, 4.24),
  ];
  nozzleGroup.add(new THREE.Mesh(makeLatheOnX(plugPts, 40), matExhaustPlug));

  // =========================================================================
  // 9. COAXIAL SHAFT TORQUE-TRANSFER ENERGY PULSES (HIGHLIGHTED IN STAGE 4)
  // =========================================================================
  const shaftEnergyGroup = new THREE.Group();
  engineRoot.add(shaftEnergyGroup);

  // Outer HP shaft torque sheath (HP turbine +1.45 -> HP compressor -0.90)
  const hpTorqueMat = createShaftTorqueMaterial('#ff9e2c', 2.4);
  const hpTorqueGeo = new THREE.CylinderGeometry(0.275, 0.275, 2.45, 32, 1, true);
  hpTorqueGeo.rotateZ(-Math.PI / 2); // UV.y = 0 at -X, 1 at +X -> wave travels +X to -X!
  const hpTorqueMesh = new THREE.Mesh(hpTorqueGeo, hpTorqueMat);
  hpTorqueMesh.position.x = 0.28;
  shaftEnergyGroup.add(hpTorqueMesh);

  // Inner LP shaft torque sheath (LP turbine +2.50 -> Giant Front Fan -2.05)
  const lpTorqueMat = createShaftTorqueMaterial('#ffd166', 1.85);
  const lpTorqueGeo = new THREE.CylinderGeometry(0.168, 0.168, 4.55, 28, 1, true);
  lpTorqueGeo.rotateZ(-Math.PI / 2);
  const lpTorqueMesh = new THREE.Mesh(lpTorqueGeo, lpTorqueMat);
  lpTorqueMesh.position.x = 0.22;
  shaftEnergyGroup.add(lpTorqueMesh);

  // =========================================================================
  // 10. DETERMINISTIC VOLUMETRIC AIRFLOW RIBBONS + 1,600 STREAK PARTICLES
  // =========================================================================
  const airflowGroup = new THREE.Group();
  engineRoot.add(airflowGroup);

  const bypassRibbonMats = [];
  const coreRibbonMats = [];

  // 18 Outer Bypass Cold Air Ribbons (80% of engine thrust — wide cyan sheath!)
  const bypassCount = 18;
  for (let i = 0; i < bypassCount; i++) {
    const phi = (i / bypassCount) * Math.PI * 2 + 0.12;
    const radialTier = i % 2 === 0 ? 1.48 : 1.18;
    const swirl = 0.18;

    const pts = [
      new THREE.Vector3(-4.55, -radialTier * 1.12 * Math.sin(phi - 0.18), radialTier * 1.12 * Math.cos(phi - 0.18)),
      new THREE.Vector3(-3.35, -radialTier * 1.02 * Math.sin(phi - 0.08), radialTier * 1.02 * Math.cos(phi - 0.08)),
      new THREE.Vector3(-2.05, -radialTier * 0.98 * Math.sin(phi), radialTier * 0.98 * Math.cos(phi)),
      new THREE.Vector3(-0.95, -radialTier * 0.99 * Math.sin(phi + swirl), radialTier * 0.99 * Math.cos(phi + swirl)),
      new THREE.Vector3(0.45, -radialTier * 0.94 * Math.sin(phi + swirl * 0.8), radialTier * 0.94 * Math.cos(phi + swirl * 0.8)),
      new THREE.Vector3(1.65, -radialTier * 0.86 * Math.sin(phi + swirl * 0.5), radialTier * 0.86 * Math.cos(phi + swirl * 0.5)),
      new THREE.Vector3(3.35, -radialTier * 0.82 * Math.sin(phi + swirl * 0.35), radialTier * 0.82 * Math.cos(phi + swirl * 0.35)),
      new THREE.Vector3(5.85, -radialTier * 0.88 * Math.sin(phi + swirl * 0.25), radialTier * 0.88 * Math.cos(phi + swirl * 0.25)),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 72, i % 2 === 0 ? 0.026 : 0.020, 6, false);
    const mat = createAirflowRibbonMaterial({
      thermalMode: false,
      speed: 1.55 + (i % 3) * 0.18,
      dashFreq: 3.2,
      phaseOffset: (i * 0.37) % 1.0,
    });
    bypassRibbonMats.push(mat);
    airflowGroup.add(new THREE.Mesh(tubeGeo, mat));
  }

  // 12 Inner Core Thermal-Transition Ribbons (20% mass flow: Cyan -> Compressed Amber -> Fiery Orange!)
  const coreCount = 12;
  for (let i = 0; i < coreCount; i++) {
    const phi = (i / coreCount) * Math.PI * 2 + 0.05;
    const pts = [
      new THREE.Vector3(-4.10, -0.78 * Math.sin(phi - 0.15), 0.78 * Math.cos(phi - 0.15)),
      new THREE.Vector3(-2.05, -0.66 * Math.sin(phi), 0.66 * Math.cos(phi)),
      new THREE.Vector3(-1.35, -0.60 * Math.sin(phi + 0.22), 0.60 * Math.cos(phi + 0.22)),
      new THREE.Vector3(-0.45, -0.58 * Math.sin(phi + 0.55), 0.58 * Math.cos(phi + 0.55)),
      new THREE.Vector3(0.15, -0.58 * Math.sin(phi + 0.82), 0.58 * Math.cos(phi + 0.82)),
      new THREE.Vector3(0.65, -0.57 * Math.sin(phi + 0.92), 0.57 * Math.cos(phi + 0.92)),
      new THREE.Vector3(1.35, -0.59 * Math.sin(phi + 0.72), 0.59 * Math.cos(phi + 0.72)),
      new THREE.Vector3(2.35, -0.64 * Math.sin(phi + 0.42), 0.64 * Math.cos(phi + 0.42)),
      new THREE.Vector3(3.45, -0.44 * Math.sin(phi + 0.25), 0.44 * Math.cos(phi + 0.25)),
      new THREE.Vector3(5.65, -0.34 * Math.sin(phi + 0.18), 0.34 * Math.cos(phi + 0.18)),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 84, 0.022, 6, false);
    const mat = createAirflowRibbonMaterial({
      thermalMode: true,
      speed: 1.95 + (i % 3) * 0.15,
      dashFreq: 3.6,
      phaseOffset: (i * 0.43) % 1.0,
    });
    coreRibbonMats.push(mat);
    airflowGroup.add(new THREE.Mesh(tubeGeo, mat));
  }

  // Layered Volumetric Core Exhaust Plume shooting from Chevron Nozzle
  const exhaustPlumeMat = createExhaustPlumeMaterial();
  const plumeGroup = new THREE.Group();
  const plumeSpecs = [
    { r0: 0.56, r1: 0.20, len: 2.55, x: 3.22 },
    { r0: 0.38, r1: 0.10, len: 3.05, x: 3.26 },
  ];
  plumeSpecs.forEach((p) => {
    const geo = new THREE.CylinderGeometry(p.r1, p.r0, p.len, 36, 1, true);
    geo.translate(0, p.len * 0.5, 0);
    geo.rotateZ(-Math.PI / 2);
    const m = new THREE.Mesh(geo, exhaustPlumeMat);
    m.position.x = p.x;
    plumeGroup.add(m);
  });
  airflowGroup.add(plumeGroup);

  // 1,600 Instanced Aerodynamic Streak Particles (1,100 Bypass Cold + 500 Core Thermal)
  const streakGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.30, 5);
  streakGeo.rotateZ(Math.PI / 2);

  const bypassParticleCount = 1100;
  const bypassParticleMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.42,
    blending: THREE.NormalBlending,
    depthWrite: false,
  });
  const bypassParticles = new THREE.InstancedMesh(streakGeo, bypassParticleMat, bypassParticleCount);
  const bypassSeeds = [];
  for (let i = 0; i < bypassParticleCount; i++) {
    const s1 = (i * 0.61803398875) % 1;
    const s2 = (i * 0.38196601125 + 0.17) % 1;
    const s3 = (i * 0.75487766625 + 0.43) % 1;
    bypassSeeds.push({
      phase: s1,
      phi: s2 * Math.PI * 2,
      radiusNorm: s3,
      speed: 0.24 + (i % 7) * 0.022,
    });
  }
  airflowGroup.add(bypassParticles);

  const coreParticleCount = 500;
  const coreParticleMat = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.56,
    blending: THREE.NormalBlending,
    depthWrite: false,
  });
  const coreParticles = new THREE.InstancedMesh(streakGeo, coreParticleMat, coreParticleCount);
  const coreSeeds = [];
  for (let i = 0; i < coreParticleCount; i++) {
    const s1 = (i * 0.75487766625) % 1;
    const s2 = (i * 0.56984029099 + 0.29) % 1;
    const s3 = (i * 0.43015970900 + 0.11) % 1;
    coreSeeds.push({
      phase: s1,
      phi: s2 * Math.PI * 2,
      radiusNorm: s3,
      speed: 0.28 + (i % 5) * 0.025,
    });
  }
  airflowGroup.add(coreParticles);

  return {
    engineRoot,
    nacelleCutawayGroup,
    nacelleCutawayMats: [matNacelleCutOuter, matNacelleCutInner, matNacelleCutLip],
    coreCutawayGroup,
    coreCutawayMats: [matCoreCutOuter, matCoreCutInner, matCoreCutEdge],
    lpSpoolGroup,
    hpSpoolGroup,
    combustorGroup,
    nozzleGroup,
    shaftEnergyGroup,
    flameMat,
    fuelSprayMat,
    hpTorqueMat,
    lpTorqueMat,
    exhaustPlumeMat,
    bypassRibbonMats,
    coreRibbonMats,
    bypassParticles,
    bypassSeeds,
    coreParticles,
    coreSeeds,
    bypassParticleMat,
    coreParticleMat,
    materials: {
      matCombustorLiner,
      matHpTurbine,
      matLpTurbine,
    },
  };
}
