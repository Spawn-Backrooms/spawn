// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// A narrow material qualification fixture using the catalog's pinned renderer.
import * as T from '../vendor/three.module.js';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { RoomEnvironment } from '../vendor/RoomEnvironment.js';
import { KTX2Loader } from './vendor/loaders/KTX2Loader.js';
import { validateManifest, validateTexture, validateGLB } from './profile.js';

const BASE = new URL('../assets/texture-specimen-v1/', import.meta.url);
const BASIS = new URL('./vendor/libs/basis/', import.meta.url);
const WIDTH = 800, HEIGHT = 600;
const $ = id => document.getElementById(id);
const state = { status: 'loading', mounted: null, loads: 0, errors: [], environment: null };
let manifest, renderer, scene, camera, environment, model, activeTextures = [], documentModel, distance = 1;
let bounds, center, span, ktxLoader;
const sha256 = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(x => x.toString(16).padStart(2, '0')).join('');
const arrayBuffer = bytes => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
const requireValue = (value, message) => { if (!value) throw new Error(message); };
const iso = new T.Vector3(1.1, .85, 1.25).normalize();
const textureProperties = ['map', 'normalMap', 'aoMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'];

async function bytesAt(url) {
  const response = await fetch(url, { cache: 'no-store', credentials: 'omit' });
  if (!response.ok) throw new Error(`Input fetch failed: ${response.status} ${new URL(url).pathname}`);
  return new Uint8Array(await response.arrayBuffer());
}
function describeFormat(value) {
  const names = ['RGBAFormat', 'RGBFormat', 'RGBA_ASTC_4x4_Format', 'RGBA_BPTC_Format', 'RGBA_S3TC_DXT5_Format',
    'RGB_S3TC_DXT1_Format', 'RGB_ETC1_Format', 'RGB_ETC2_Format', 'RGBA_ETC2_EAC_Format', 'RGBA_PVRTC_4BPPV1_Format', 'RGB_PVRTC_4BPPV1_Format'];
  return names.find(name => T[name] === value) || `Three format ${value}`;
}
function allocation(texture, entry) {
  const levels = texture.mipmaps?.length || (texture.generateMipmaps ? entry.mipLevels : 1);
  const explicitBytes = texture.mipmaps?.reduce((sum, mip) => sum + (mip.data?.byteLength || 0), 0) || 0;
  let rgbaBytes = 0;
  for (let level = 0; level < levels; level++) rgbaBytes += Math.max(1, entry.width >> level) * Math.max(1, entry.height >> level) * 4;
  return { id: entry.id, width: texture.image?.width, height: texture.image?.height, levels,
    explicitMipLevels: texture.mipmaps?.length || 0, generateMipmaps: texture.generateMipmaps,
    compressed: ['RGBA_ASTC_4x4_Format', 'RGBA_BPTC_Format', 'RGBA_S3TC_DXT5_Format', 'RGB_S3TC_DXT1_Format',
      'RGB_ETC1_Format', 'RGB_ETC2_Format', 'RGBA_ETC2_EAC_Format', 'RGBA_PVRTC_4BPPV1_Format', 'RGB_PVRTC_4BPPV1_Format'].some(name => T[name] === texture.format),
    compressedTextureObject: Boolean(texture.isCompressedTexture), format: texture.format, formatName: describeFormat(texture.format),
    colorSpace: texture.colorSpace, minFilter: texture.minFilter, magFilter: texture.magFilter,
    wrapS: texture.wrapS, wrapT: texture.wrapT, flipY: texture.flipY,
    uploadBytes: explicitBytes || rgbaBytes, allocationBasis: explicitBytes ? 'actual transcoded mip byte lengths' : 'RGBA8 generated mip chain dimensions',
    driverResidentVramMeasured: false };
}
function releaseObject(object) {
  if (!object) return;
  const geometries = new Set(), materials = new Set(), textures = new Set();
  object.traverse(node => { if (node.geometry) geometries.add(node.geometry);
    for (const material of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) {
      materials.add(material); for (const property of textureProperties) if (material[property]) textures.add(material[property]);
    }
  });
  geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => { t.dispose(); t.image?.close?.(); });
}
function clear() {
  if (model) { scene.remove(model); releaseObject(model); model = null; }
  for (const texture of activeTextures) { texture.dispose(); texture.image?.close?.(); }
  activeTextures = []; state.mounted = null; documentModel = null;
  renderer?.renderLists.dispose();
  if (renderer && scene && camera) renderer.render(scene, camera);
}
function showStatus(message, error = false) { $('status').textContent = message; $('status').classList.toggle('error', error); }
function getPixels() {
  const gl = renderer.getContext(), pixels = new Uint8Array(renderer.domElement.width * renderer.domElement.height * 4);
  gl.readPixels(0, 0, renderer.domElement.width, renderer.domElement.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  return pixels;
}
function draw() {
  renderer.setRenderTarget(null); renderer.setSize(WIDTH, HEIGHT, false); renderer.render(scene, camera);
  renderer.getContext().finish();
}
function setDistance(value) {
  requireValue([1, 1.6].includes(Number(value)), 'Only the declared inspection distances are supported');
  distance = Number(value);
  if (center) { camera.position.copy(center).addScaledVector(iso, span * 2.05 * distance); camera.lookAt(center); camera.updateProjectionMatrix(); draw(); }
  return { multiplier: distance, metres: span ? span * 2.05 * distance : null, camera: camera?.position.toArray() };
}
function describeEnvironment() {
  const gl = renderer.getContext(), debug = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return { userAgent: navigator.userAgent, three: T.REVISION, webglVersion: gl.getParameter(gl.VERSION),
    shadingLanguage: gl.getParameter(gl.SHADING_LANGUAGE_VERSION), renderer: rendererName,
    vendor: gl.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
    softwareWebGL: /swiftshader|llvmpipe|software/i.test(rendererName), hardwareGpuQualified: false, physicalDeviceQualified: false,
    maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE), compressedTextureExtensions: gl.getSupportedExtensions().filter(x => /compressed_texture/.test(x)),
    width: WIDTH, height: HEIGHT, pixelRatio: 1, antialias: false, toneMapping: 'ACESFilmicToneMapping', exposure: 1.1,
    environment: 'existing Three.js RoomEnvironment PMREM; intensity 0.7',
    drawOrdering: 'Unique per-mesh renderOrder follows preserved glTF node traversal in both variants; avoids asynchronous texture completion changing coplanar surface order',
    renderTiming: 'warm synchronous submission plus gl.finish; not sustained FPS' };
}
function showMetrics() {
  const s = state.mounted, dl = $('metrics'); dl.replaceChildren();
  if (!s) return;
  const fields = { 'Asset': manifest.source.sourceAssetId, 'Delivery': s.variant.toUpperCase(), 'Detail / triangles': `LOD ${s.lod} · ${s.triangles.toLocaleString()}`,
    'Texture images': `${s.textures.length} · ${s.textures[0]?.width} × ${s.textures[0]?.height}`, 'Texture upload': `${s.textureUploadBytes.toLocaleString()} bytes (format-derived)`,
    'Decoded format': [...new Set(s.textures.map(t => t.formatName))].join(', '), 'Mip levels': [...new Set(s.textures.map(t => t.levels))].join(', '),
    'Production status': 'Candidate · not approved · not installed' };
  for (const [key, value] of Object.entries(fields)) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = key; dd.textContent = value; dl.append(dt, dd); }
}
function verifyMaterialMaps(gltf, materials) {
  return documentModel.materials.map((source, index) => {
    const material = materials[index], checks = [];
    const slots = [['map', source.pbrMetallicRoughness?.baseColorTexture, T.SRGBColorSpace], ['normalMap', source.normalTexture, T.NoColorSpace],
      ['aoMap', source.occlusionTexture, T.NoColorSpace], ['roughnessMap', source.pbrMetallicRoughness?.metallicRoughnessTexture, T.NoColorSpace],
      ['metalnessMap', source.pbrMetallicRoughness?.metallicRoughnessTexture, T.NoColorSpace], ['emissiveMap', source.emissiveTexture, T.SRGBColorSpace]];
    for (const [property, reference, colorSpace] of slots) if (reference) {
      requireValue(material[property]?.isTexture, `GLTFLoader did not supply required ${source.name}.${property}`);
      requireValue(material[property].colorSpace === colorSpace, `Incorrect runtime color space: ${source.name}.${property}`);
      checks.push(property);
    }
    requireValue(!material.transparent && material.alphaTest === 0, 'Workshop materials must remain opaque');
    return { name: source.name, maps: checks, transparent: material.transparent, alphaTest: material.alphaTest, emissive: material.emissive?.toArray() };
  });
}
async function load(lod = 0, variant = 'png') {
  requireValue(manifest, 'Specimen manifest is not ready');
  clear(); state.status = 'loading'; showStatus(`Verifying ${variant.toUpperCase()} LOD ${lod}…`);
  const started = performance.now(), row = manifest.lods.find(entry => entry.level === Number(lod));
  requireValue(row && ['png', 'ktx2'].includes(variant), 'Unknown specimen LOD or variant');
  const blobs = [], urls = new Map(), managerErrors = [];
  const controls = ['reload', 'lod', 'variant', 'distance'].map($); controls.forEach(control => { control.disabled = true; });
  const manager = new T.LoadingManager();
  manager.onError = url => managerErrors.push(url.startsWith('blob:') ? 'verified texture blob' : url);
  try {
    const [modelBytes, sourceBytes, maps] = await Promise.all([
      bytesAt(new URL(row.variants[variant].uri, BASE)), bytesAt(new URL(row.source.uri, BASE)),
      Promise.all(manifest.textures.map(async entry => {
        const bytes = await bytesAt(new URL(entry[variant].uri, BASE)); await validateTexture(bytes, entry, variant); return { entry, bytes };
      })),
    ]);
    const inspected = await validateGLB(modelBytes, manifest, Number(lod), variant, { sourceBytes }); documentModel = inspected.document;
    for (const { entry, bytes } of maps) {
      const blob = URL.createObjectURL(new Blob([bytes], { type: variant === 'png' ? 'image/png' : 'image/ktx2' }));
      blobs.push(blob); urls.set(new URL(entry[variant].uri, BASE).href, blob);
    }
    manager.setURLModifier(url => {
      const absolute = new URL(url, BASE).href;
      if (urls.has(absolute)) return urls.get(absolute);
      if (blobs.includes(url) || (absolute.startsWith(BASIS.href) && ['basis_transcoder.js', 'basis_transcoder.wasm'].includes(absolute.slice(BASIS.href.length)))) return absolute;
      throw new Error(`Unverified loader resource: ${absolute}`);
    });
    const localKtx = new KTX2Loader(manager).setTranscoderPath(BASIS.href).setWorkerLimit(2).detectSupport(renderer);
    const loader = new GLTFLoader(manager).setKTX2Loader(localKtx);
    let gltf;
    try {
      gltf = await loader.parseAsync(arrayBuffer(modelBytes), BASE.href);
      activeTextures = await gltf.parser.getDependencies('texture');
      const materials = await gltf.parser.getDependencies('material');
      requireValue(managerErrors.length === 0, `Decoder resource errors: ${managerErrors.join(', ')}`);
      requireValue(activeTextures.length === manifest.textures.length && activeTextures.every(t => t?.isTexture), 'Every declared texture must decode');
      const materialChecks = verifyMaterialMaps(gltf, materials);
      const textures = activeTextures.map((texture, index) => {
        const jsonTexture = documentModel.textures[index], sourceIndex = variant === 'ktx2' ? jsonTexture.extensions.KHR_texture_basisu.source : jsonTexture.source;
        const uri = documentModel.images[sourceIndex].uri, entry = manifest.textures.find(t => t[variant].uri === uri);
        requireValue(entry, 'Decoded texture has no manifest descriptor');
        const details = allocation(texture, entry);
        requireValue(details.width === entry.width && details.height === entry.height && details.levels === entry.mipLevels, `Decoded texture dimensions/mips differ: ${entry.id}`);
        requireValue(variant !== 'ktx2' || details.compressed, `KTX2 did not transcode to a compressed GPU format: ${entry.id}`);
        return details;
      });
      model = gltf.scene;
      let renderOrder = 0;
      model.traverse(node => {
        if (node.isMesh) node.renderOrder = ++renderOrder;
        if (node.name === 'Colliders_Raycast' || node.userData.exclude_from_visual_render) node.visible = false;
      });
      scene.add(model); bounds = new T.Box3().setFromObject(model); center = bounds.getCenter(new T.Vector3()); span = Math.max(...bounds.getSize(new T.Vector3()).toArray());
      setDistance(distance); draw();
      const frameTimes = [];
      for (let frame = 0; frame < 3; frame++) { const before = performance.now(); draw(); frameTimes.push(performance.now() - before); }
      state.loads++; state.status = 'ready';
      state.mounted = { lod: Number(lod), variant, sha256: row.variants[variant].sha256, geometryPreserved: inspected.geometryPreserved,
        loadAndFirstRenderMs: performance.now() - started, warmFrameMs: frameTimes, drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles, bounds: { min: bounds.min.toArray(), max: bounds.max.toArray() },
        materialChecks, textures, textureUploadBytes: textures.reduce((sum, t) => sum + t.uploadBytes, 0),
        rendererTextureCount: renderer.info.memory.textures, distance: setDistance(distance),
        externalTextureBytes: maps.reduce((sum, x) => sum + x.bytes.byteLength, 0), glbBytes: modelBytes.byteLength };
      $('lod').value = String(lod); $('variant').value = variant; $('distance').value = String(distance);
      showStatus(`${variant.toUpperCase()} LOD ${lod} verified, decoded and rendered.`); showMetrics();
      return structuredClone(state.mounted);
    } catch (error) { if (gltf?.scene && gltf.scene !== model) releaseObject(gltf.scene); throw error; }
    finally { localKtx.dispose(); }
  } catch (error) {
    clear(); state.status = 'error'; state.errors.push(error.message); showStatus(error.message, true); showMetrics(); throw error;
  } finally { blobs.forEach(url => URL.revokeObjectURL(url)); controls.forEach(control => { control.disabled = false; }); }
}

function differences(a, b) {
  requireValue(a.length === b.length && a.length % 4 === 0, 'Pixel dimensions differ');
  let squared = 0, absolute = 0, maximum = 0, alphaSum = 0, alphaMax = 0, changed = 0;
  for (let i = 0; i < a.length; i += 4) {
    let pixelChanged = false;
    for (let c = 0; c < 3; c++) { const d = Math.abs(a[i + c] - b[i + c]); squared += d * d; absolute += d; maximum = Math.max(maximum, d); pixelChanged ||= d > 0; }
    const alpha = Math.abs(a[i + 3] - b[i + 3]); alphaSum += alpha; alphaMax = Math.max(alphaMax, alpha); if (pixelChanged) changed++;
  }
  return { pixels: a.length / 4, rgbRmse: Math.sqrt(squared / (a.length / 4 * 3)), rgbMae: absolute / (a.length / 4 * 3), rgbMaxAbsolute: maximum,
    alphaMae: alphaSum / (a.length / 4), alphaMaxAbsolute: alphaMax, changedPixelFraction: changed / (a.length / 4) };
}
function foreground(pixels) {
  const bg = pixels.slice(0, 3); let count = 0;
  for (let i = 0; i < pixels.length; i += 4) if ([0, 1, 2].some(c => Math.abs(pixels[i + c] - bg[c]) > 5)) count++;
  return count / (pixels.length / 4);
}
async function compare(lod, multiplier) {
  distance = multiplier;
  const png = await load(lod, 'png'), pngPixels = getPixels(), pngImage = renderer.domElement.toDataURL('image/png');
  const ktx2 = await load(lod, 'ktx2'), ktxPixels = getPixels(), ktxImage = renderer.domElement.toDataURL('image/png');
  requireValue(JSON.stringify(png.distance) === JSON.stringify(ktx2.distance), 'Inspection cameras differ');
  return { lod, distance: png.distance, png, ktx2, differences: differences(pngPixels, ktxPixels),
    foregroundFraction: Math.min(foreground(pngPixels), foreground(ktxPixels)), captures: { png: pngImage, ktx2: ktxImage } };
}
async function textureFrom(entry, variant) {
  const bytes = await bytesAt(new URL(entry[variant].uri, BASE)); await validateTexture(bytes, entry, variant);
  const blob = URL.createObjectURL(new Blob([bytes], { type: variant === 'png' ? 'image/png' : 'image/ktx2' }));
  try {
    // Use the same nonpremultiplied ImageBitmap path as GLTFLoader. HTML image
    // conversion can discard RGB under alpha zero and would change this test.
    const texture = variant === 'png' ? new T.Texture(await new T.ImageBitmapLoader().loadAsync(blob)) : await ktxLoader.loadAsync(blob);
    texture.flipY = false;
    const colorSpace = entry.colorSpace === 'srgb' ? T.SRGBColorSpace : T.NoColorSpace;
    if (variant === 'png') texture.colorSpace = colorSpace;
    else requireValue(texture.colorSpace === colorSpace, `KTX2 DFD did not produce expected runtime color space: ${entry.id}`);
    texture.wrapS = texture.wrapT = T.RepeatWrapping; texture.minFilter = T.LinearMipmapLinearFilter; texture.magFilter = T.LinearFilter;
    texture.needsUpdate = true; return texture;
  } finally { URL.revokeObjectURL(blob); }
}
function texturePixels(texture, entry, level = 0, encoded = true) {
  const width = Math.max(1, entry.width >> level), height = Math.max(1, entry.height >> level);
  const target = new T.WebGLRenderTarget(width, height, { format: T.RGBAFormat, type: T.UnsignedByteType, depthBuffer: false, stencilBuffer: false });
  const material = new T.RawShaderMaterial({ glslVersion: T.GLSL3, uniforms: { image: { value: texture }, level: { value: level }, encoded: { value: encoded && entry.colorSpace === 'srgb' ? 1 : 0 } },
    vertexShader: 'precision highp float; in vec3 position; in vec2 uv; out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: `precision highp float; uniform sampler2D image; uniform float level; uniform int encoded; in vec2 vUv; out vec4 outColor;
      vec3 encode(vec3 c){ return mix(12.92*c,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),c)); }
      void main(){ vec4 c=textureLod(image,vUv,level); if(encoded==1)c.rgb=encode(c.rgb); outColor=c; }` });
  const geometry = new T.PlaneGeometry(2, 2), quad = new T.Mesh(geometry, material), testScene = new T.Scene(); testScene.add(quad);
  const pixels = new Uint8Array(width * height * 4);
  try { renderer.setRenderTarget(target); renderer.render(testScene, new T.Camera()); renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels); return pixels; }
  finally { renderer.setRenderTarget(null); target.dispose(); geometry.dispose(); material.dispose(); }
}
function channelRanges(pixels) {
  return ['r', 'g', 'b', 'a'].map((channel, offset) => { let min = 255, max = 0, sum = 0;
    for (let i = offset; i < pixels.length; i += 4) { min = Math.min(min, pixels[i]); max = Math.max(max, pixels[i]); sum += pixels[i]; }
    return { channel, min, max, mean: sum / (pixels.length / 4) }; });
}
function expectedMipMean(pixels, srgb) {
  const sums = [0, 0, 0, 0], count = pixels.length / 4;
  const linear = value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  const encoded = value => value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055;
  for (let i = 0; i < pixels.length; i += 4) for (let channel = 0; channel < 4; channel++) {
    const value = pixels[i + channel] / 255; sums[channel] += srgb && channel < 3 ? linear(value) : value;
  }
  return sums.map((sum, channel) => (srgb && channel < 3 ? encoded(sum / count) : sum / count) * 255);
}
async function compareTexture(id) {
  const entry = manifest.textures.find(t => t.id === id); requireValue(entry, 'Unknown texture');
  const png = await textureFrom(entry, 'png'), ktx2 = await textureFrom(entry, 'ktx2');
  try {
    const pngPixels = texturePixels(png, entry), ktxPixels = texturePixels(ktx2, entry);
    const levels = [0, 1, 4, 8].map(level => {
      const a = texturePixels(png, entry, level), b = texturePixels(ktx2, entry, level);
      return { level, width: Math.max(1, entry.width >> level), height: Math.max(1, entry.height >> level),
        differences: differences(a, b), pngChannels: channelRanges(a), ktx2Channels: channelRanges(b) };
    });
    const result = { id, role: entry.role, colorSpace: entry.colorSpace, png: allocation(png, entry), ktx2: allocation(ktx2, entry),
      differences: differences(pngPixels, ktxPixels), levels, pngChannels: channelRanges(pngPixels), ktx2Channels: channelRanges(ktxPixels),
      coarsestMip: { expectedLinearLightMeanEncoded: expectedMipMean(pngPixels, entry.colorSpace === 'srgb'),
        png: [...texturePixels(png, entry, 8)], ktx2: [...texturePixels(ktx2, entry, 8)] },
      sampling: 'textureLod at original texel centers; sRGB maps converted back to encoded values, data maps sampled linearly' };
    if (id === 'green.baseColor') result.greenCalibration = { encoded: [...pngPixels.slice(0, 4)], linear: [...texturePixels(png, entry, 0, false).slice(0, 4)],
      ktx2Encoded: [...ktxPixels.slice(0, 4)], ktx2Linear: [...texturePixels(ktx2, entry, 0, false).slice(0, 4)] };
    return result;
  } finally { png.dispose(); png.image?.close?.(); ktx2.dispose(); draw(); }
}
function couponPixels(material, { dark = false, plane = false, linearTarget = false, empty = false } = {}) {
  const testScene = new T.Scene(); testScene.background = new T.Color(linearTarget ? '#f0f0f0' : '#101820');
  if (!dark) {
    testScene.environment = environment.texture; testScene.environmentIntensity = .7;
    testScene.add(new T.HemisphereLight(0xf0fae8, 0x344c3d, 2));
    const key = new T.DirectionalLight(0xfff1d9, 3.3); key.position.set(-3, 4, 5); testScene.add(key);
  }
  const geometry = plane ? new T.PlaneGeometry(2, 2) : new T.SphereGeometry(.85, 48, 32);
  const mesh = new T.Mesh(geometry, material); if (!empty) testScene.add(mesh);
  const testCamera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 10); testCamera.position.set(0, 0, 3); testCamera.lookAt(0, 0, 0);
  const target = linearTarget ? new T.WebGLRenderTarget(256, 256, { format: T.RGBAFormat, type: T.UnsignedByteType, depthBuffer: true }) : null;
  try {
    renderer.setRenderTarget(target); if (!target) renderer.setSize(256, 256, false);
    renderer.render(testScene, testCamera); renderer.getContext().finish();
    if (!target) return getPixels();
    const pixels = new Uint8Array(256 * 256 * 4); renderer.readRenderTargetPixels(target, 0, 0, 256, 256, pixels); return pixels;
  } finally { renderer.setRenderTarget(null); target?.dispose(); geometry.dispose(); }
}
async function materialResponse(variant) {
  await load(0, variant);
  const materials = new Map(); model.traverse(node => { for (const mat of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) materials.set(mat.name, mat); });
  const find = role => [...materials.values()].find(mat => mat.name.toLowerCase().includes(role) && mat.map);
  const copper = find('copper'), green = find('green'), panel = find('panel') || find('screen'), concrete = find('concrete') || [...materials.values()].find(mat => mat.map && mat.aoMap && mat !== copper && mat !== green && mat !== panel);
  requireValue(copper && green && panel && concrete, 'Four textured material sets must be mounted');
  const effects = [];
  const effect = (name, source, change, options) => {
    const beforeMat = source.clone(), afterMat = source.clone(); change(afterMat); afterMat.needsUpdate = true;
    try { const before = couponPixels(beforeMat, options), after = couponPixels(afterMat, options); const metric = differences(before, after);
      requireValue(metric.rgbMae > .02, `${name} has no measurable material response`); effects.push({ name, ...metric }); }
    finally { beforeMat.dispose(); afterMat.dispose(); }
  };
  effect('normal map versus disabled normal map', copper, mat => { mat.normalMap = null; });
  effect('roughness G channel versus zero roughness factor', copper, mat => { mat.roughness = 0; });
  effect('metallic B channel versus zero metallic factor', copper, mat => { mat.metalness = 0; });
  effect('occlusion R channel versus disabled occlusion map', concrete, mat => { mat.aoMap = null; });
  effect('green emissive map versus zero emission', green, mat => { mat.emissive.setRGB(0, 0, 0); }, { dark: true });
  effect('panel emissive map versus zero emission', panel, mat => { mat.emissive.setRGB(0, 0, 0); }, { dark: true });
  requireValue(!copper.emissiveMap && copper.emissive.toArray().every(value => value === 0), 'Copper must be nonemissive');
  const alphaEntry = manifest.textures.find(t => t.id === 'panel.baseColor'), alphaPixels = texturePixels(panel.map, alphaEntry);
  const alphaMaterial = new T.MeshBasicMaterial({ map: panel.map, color: 0xffffff, toneMapped: false });
  const alphaResults = {};
  try {
    const background = [...couponPixels(alphaMaterial, { plane: true, linearTarget: true, empty: true }).slice(0, 4)];
    for (const mode of ['OPAQUE', 'MASK', 'BLEND']) {
      alphaMaterial.transparent = mode === 'BLEND'; alphaMaterial.alphaTest = mode === 'MASK' ? .5 : 0; alphaMaterial.depthWrite = mode !== 'BLEND'; alphaMaterial.needsUpdate = true;
      const pixels = couponPixels(alphaMaterial, { plane: true, linearTarget: true }), samples = [];
      for (const expectedAlpha of [0, 128, 255]) {
        let index = -1; for (let i = 0; i < alphaPixels.length; i += 4) if (Math.abs(alphaPixels[i + 3] - expectedAlpha) <= 2) { index = i; break; }
        requireValue(index >= 0, `Panel map is missing alpha class ${expectedAlpha}`);
        samples.push({ sourceAlpha: alphaPixels[index + 3], x: index / 4 % 256, y: Math.floor(index / 4 / 256), rgba: [...pixels.slice(index, index + 4)] });
      }
      alphaResults[mode] = { samples };
    }
    const near = (actual, expected, description) => requireValue(actual.slice(0, 3).every((value, channel) => Math.abs(value - expected[channel]) <= 1), description);
    near(alphaResults.MASK.samples[0].rgba, background, 'MASK zero alpha must reveal the background');
    near(alphaResults.BLEND.samples[0].rgba, background, 'BLEND zero alpha must reveal the background');
    for (const index of [1, 2]) near(alphaResults.MASK.samples[index].rgba, alphaResults.OPAQUE.samples[index].rgba, 'MASK at/above cutoff must match opaque');
    near(alphaResults.BLEND.samples[2].rgba, alphaResults.OPAQUE.samples[2].rgba, 'BLEND full alpha must match opaque');
    const alpha = alphaResults.BLEND.samples[1].sourceAlpha / 255;
    const expected = alphaResults.OPAQUE.samples[1].rgba.map((value, channel) => value * alpha + background[channel] * (1 - alpha));
    near(alphaResults.BLEND.samples[1].rgba, expected, 'BLEND midpoint must match straight-alpha linear-light interpolation');
    requireValue(alphaResults.OPAQUE.samples[0].rgba.slice(0, 3).some((value, channel) => Math.abs(value - background[channel]) > 100), 'Alpha coupon must provide enough contrast to distinguish blend weights');
    alphaResults.measurement = { colorSpace: 'linear RGBA8 render target', background, midpointExpected: expected,
      toleranceCodeValues: 1, scope: 'MeshBasic diagnostic coupon on the same renderer; workshop delivery remains opaque' };
  } finally { alphaMaterial.dispose(); draw(); }
  return { variant, effects, copperNonemissive: true, alpha: alphaResults, workshopOpaque: true };
}
async function decodeFailure(kind) {
  const entry = manifest.textures.find(t => t.id === 'concrete.baseColor'), original = await bytesAt(new URL(entry.ktx2.uri, BASE));
  let bytes;
  if (kind === 'truncated-payload') bytes = original.slice(0, original.length - 7);
  else if (kind === 'unsupported-container') { bytes = original.slice(); bytes.fill(0, 0, 12); }
  else throw new Error('Unknown decoder fault');
  const blob = URL.createObjectURL(new Blob([bytes], { type: 'image/ktx2' }));
  try {
    let error = null, texture;
    try { texture = await ktxLoader.loadAsync(blob); } catch (failure) { error = String(failure?.message || failure); }
    texture?.dispose(); requireValue(error, `${kind} unexpectedly decoded`); return { kind, rejected: true, error };
  } finally { URL.revokeObjectURL(blob); }
}

async function initialize() {
  manifest = validateManifest(JSON.parse(new TextDecoder().decode(await bytesAt(new URL('specimen.json', BASE)))));
  renderer = new T.WebGLRenderer({ antialias: false, alpha: false, powerPreference: 'low-power', preserveDrawingBuffer: true });
  renderer.setPixelRatio(1); renderer.setSize(WIDTH, HEIGHT, false); renderer.outputColorSpace = T.SRGBColorSpace;
  renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  $('viewport').replaceChildren(renderer.domElement); scene = new T.Scene(); scene.background = new T.Color('#19231d');
  const pmrem = new T.PMREMGenerator(renderer), room = new RoomEnvironment(); environment = pmrem.fromScene(room, .04); room.dispose(); pmrem.dispose();
  scene.environment = environment.texture; scene.environmentIntensity = .7;
  scene.add(new T.HemisphereLight(0xf0fae8, 0x344c3d, 2));
  const key = new T.DirectionalLight(0xfff1d9, 3.3); key.position.set(-8, 12, 10); scene.add(key);
  const fill = new T.DirectionalLight(0xcde8ec, 1.6); fill.position.set(10, 7, -6); scene.add(fill);
  camera = new T.PerspectiveCamera(35, WIDTH / HEIGHT, .05, 500);
  ktxLoader = new KTX2Loader().setTranscoderPath(BASIS.href).setWorkerLimit(2).detectSupport(renderer);
  state.environment = describeEnvironment(); $('environment').textContent = `${state.environment.softwareWebGL ? 'Software WebGL' : 'Unqualified graphics device'} · ${state.environment.renderer}. Format-derived upload measurements do not measure driver-resident VRAM.`;
  $('reload').addEventListener('click', () => load(Number($('lod').value), $('variant').value).catch(() => {}));
  for (const name of ['lod', 'variant']) $(name).addEventListener('change', () => load(Number($('lod').value), $('variant').value).catch(() => {}));
  $('distance').addEventListener('change', () => setDistance(Number($('distance').value)));
  await load(0, 'png'); return true;
}
window.__textureSpecimen = { load, compare, compareTexture, materialResponse, decodeFailure, setDistance,
  getState: () => structuredClone(state), getManifest: () => structuredClone(manifest),
  validateManifest, validateTexture, validateGLB, sha256,
  clear: () => { clear(); state.status = 'empty'; }, capture: () => renderer.domElement.toDataURL('image/png') };
window.__textureSpecimen.ready = initialize().catch(error => { state.status = 'error'; state.errors.push(error.message); showStatus(error.message, true); throw error; });
