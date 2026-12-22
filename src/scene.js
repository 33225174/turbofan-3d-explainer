import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export function createStudioScene(canvas, width, height) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.96;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();

  // Studio environment reflections (crisp dark-studio titanium & steel sheen without washing out contrast)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.56;
  pmrem.dispose();

  // Dark slate-blue (#17212B) to graphite-gray (#263341) studio backdrop sphere (rich dark cyclorama)
  const bgGeo = new THREE.SphereGeometry(75, 32, 24);
  const bgMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTopColor: { value: new THREE.Color('#131b24') },
      uMidColor: { value: new THREE.Color('#222f3d') },
      uBottomColor: { value: new THREE.Color('#17212b') },
      uGlowColor: { value: new THREE.Color('#283a4c') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uTopColor;
      uniform vec3 uMidColor;
      uniform vec3 uBottomColor;
      uniform vec3 uGlowColor;
      varying vec3 vDir;
      void main() {
        float h = vDir.y;
        vec3 col = mix(uMidColor, uTopColor, smoothstep(0.0, 0.72, h));
        col = mix(col, uBottomColor, smoothstep(0.0, -0.78, h));
        float centerGlow = exp(-pow(h - 0.03, 2.0) * 7.5) * 0.16;
        col += uGlowColor * centerGlow;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const bgDome = new THREE.Mesh(bgGeo, bgMat);
  scene.add(bgDome);

  // Subtle dark satin studio floor reflection plane below engine
  const floorGeo = new THREE.CircleGeometry(24, 64);
  const floorMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uColdGlow: { value: new THREE.Color('#143b57') },
      uWarmGlow: { value: new THREE.Color('#5a2910') },
      uWarmStrength: { value: 0.3 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColdGlow;
      uniform vec3 uWarmGlow;
      uniform float uWarmStrength;
      varying vec2 vUv;
      varying vec3 vWorld;
      void main() {
        float r = length(vWorld.xz);
        float falloff = exp(-r * r * 0.065);
        float coldSpot = exp(-dot(vWorld.xz - vec2(-1.6, 0.0), vWorld.xz - vec2(-1.6, 0.0)) * 0.16);
        float warmSpot = exp(-dot(vWorld.xz - vec2(2.6, 0.0), vWorld.xz - vec2(2.6, 0.0)) * 0.16);
        vec3 base = vec3(0.08, 0.12, 0.16) * 0.55;
        vec3 col = base + uColdGlow * coldSpot * 0.30 + uWarmGlow * warmSpot * (0.36 * uWarmStrength);
        gl_FragColor = vec4(col, falloff * 0.45);
      }
    `,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -3.15;
  scene.add(floor);

  // Crisp 3-point dark-studio lighting (Key / Fill / Rim) + restrained internal thermal lights
  const hemi = new THREE.HemisphereLight('#8fb3d4', '#16202a', 0.44);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight('#eef6ff', 1.65);
  keyLight.position.set(-5.5, 8.0, 9.0);
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight('#5f96c4', 0.72);
  fillLight.position.set(6.5, -3.5, 5.5);
  scene.add(fillLight);

  const rimLight = new THREE.DirectionalLight('#cce6ff', 1.55);
  rimLight.position.set(1.5, 6.8, -8.5);
  scene.add(rimLight);

  const frontRim = new THREE.DirectionalLight('#56bdf2', 0.58);
  frontRim.position.set(-9.5, 1.8, 3.0);
  scene.add(frontRim);

  // Internal combustor warm point light (tight decay so it lights combustor & turbine without washing outer nacelle)
  const combustorLight = new THREE.PointLight('#ff6d1a', 3.4, 4.4, 2.0);
  combustorLight.position.set(0.66, 0.16, 0.24);
  scene.add(combustorLight);

  // Rear exhaust warm accent light
  const exhaustLight = new THREE.PointLight('#ff5e14', 2.4, 4.8, 2.0);
  exhaustLight.position.set(3.85, 0.0, 0.35);
  scene.add(exhaustLight);

  // Camera (9:16 portrait aspect, documentary 40° vertical FOV)
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 180);
  camera.position.set(-9.0, 2.2, 16.5);

  // Restrained selective UnrealBloomPass (threshold 1.08 ensures ONLY emissive plasma/fire blooms, NEVER studio metal!)
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.22, // subtle documentary glow
    0.38, // tight halo radius
    1.08  // strictly above SDR white so metallic highlights stay razor sharp
  );
  composer.addPass(bloomPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  function resize(w, h) {
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloomPass.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  return {
    renderer,
    scene,
    camera,
    composer,
    bloomPass,
    lights: {
      keyLight,
      fillLight,
      rimLight,
      combustorLight,
      exhaustLight,
    },
    floorMat,
    resize,
  };
}
