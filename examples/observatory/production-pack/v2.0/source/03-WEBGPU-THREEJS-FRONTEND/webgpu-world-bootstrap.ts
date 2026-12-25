import * as THREE from 'three/webgpu';
import { pass, bloom } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

export interface SpawnWorldBootOptions {
  container: HTMLElement;
  basisTranscoderPath: string; // e.g. '/libs/basis/'
  dracoDecoderPath: string;    // e.g. '/libs/draco/'
}

/**
 * Bootstraps the SPAWN Zero-Gravity Backrooms WebGPU Renderer.
 * Enforces strict init ordering:
 *   1. await renderer.init()
 *   2. ktx2Loader.detectSupport(renderer)
 *   3. RenderPipeline + selective bloom()
 */
export async function bootSpawnWebGPUWorld(opts: SpawnWorldBootOptions) {
  const renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(opts.container.clientWidth, opts.container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  opts.container.appendChild(renderer.domElement);

  // CRITICAL: WebGPU adapter/device MUST initialize BEFORE KTX2 compressed-format detection!
  await renderer.init();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040706');
  scene.fog = new THREE.FogExp2('#040706', 0.0065);

  const camera = new THREE.PerspectiveCamera(
    45,
    opts.container.clientWidth / opts.container.clientHeight,
    0.25,
    900
  );
  camera.position.set(42, 28, 64);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxDistance = 380;
  controls.minDistance = 4.5;

  // Configure GPU-native KTX2 + Draco GLTF pipeline
  const ktx2Loader = new KTX2Loader().setTranscoderPath(opts.basisTranscoderPath);
  ktx2Loader.detectSupport(renderer as unknown as THREE.WebGLRenderer);

  const dracoLoader = new DRACOLoader().setDecoderPath(opts.dracoDecoderPath);
  const gltfLoader = new GLTFLoader().setKTX2Loader(ktx2Loader).setDRACOLoader(dracoLoader);

  // Lighting calibrated for obsidian basalt + brushed titanium + copper conduits
  scene.add(new THREE.HemisphereLight(0x8cd9c0, 0x0b1210, 0.85));
  const key = new THREE.DirectionalLight(0xd2ffee, 2.1);
  key.position.set(48, 72, 36);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x52c2ff, 1.35);
  rim.position.set(-55, -24, -48);
  scene.add(rim);

  // WebGPU Post-Processing (RenderPipeline + selective luminance bloom)
  const renderPipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  const bloomPass = bloom(scenePassColor, 0.42, 0.55, 0.85);
  renderPipeline.outputNode = scenePassColor.add(bloomPass);

  const onResize = () => {
    const w = opts.container.clientWidth;
    const h = opts.container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  const animate = () => {
    controls.update();
    renderPipeline.render();
  };
  renderer.setAnimationLoop(animate);

  return {
    renderer,
    scene,
    camera,
    controls,
    gltfLoader,
    dispose: () => {
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      dracoLoader.dispose();
      ktx2Loader.dispose();
      renderer.dispose();
    },
  };
}
