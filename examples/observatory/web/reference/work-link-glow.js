// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0
// A bounded screen-space halo on exact manifest segments. It creates no
// illumination or new connection topology and uses the ordinary scene pass.
import * as THREE from '../vendor/three.module.js';

const ownedMeshes = new WeakSet();
const corners = [[0, -1], [0, 1], [1, -1], [1, -1], [0, 1], [1, 1]];

const vertexShader = `
attribute vec3 segmentStart;
attribute vec3 segmentEnd;
attribute vec2 segmentCorner;
uniform vec2 viewportSize;
uniform float widthPixels;
varying float haloSide;
varying float viewDepth;
varying float segmentVisible;

void main() {
  vec4 startView = modelViewMatrix * vec4(segmentStart, 1.0);
  vec4 endView = modelViewMatrix * vec4(segmentEnd, 1.0);
  vec4 startClip = projectionMatrix * startView;
  vec4 endClip = projectionMatrix * endView;
  float startDepth = -startView.z;
  float endDepth = -endView.z;
  // WebGL's homogeneous near plane is z + w >= 0. Clip before dividing
  // by w so orbiting through a segment cannot generate an unbounded quad.
  float startNear = startClip.z + startClip.w;
  float endNear = endClip.z + endClip.w;
  const float clipEpsilon = 0.00001;
  haloSide = 0.0;
  viewDepth = 0.0;
  segmentVisible = 0.0;
  if (startNear < clipEpsilon && endNear < clipEpsilon) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (startNear < clipEpsilon) {
    float t = clamp((clipEpsilon - startNear) / (endNear - startNear), 0.0, 1.0);
    startClip = mix(startClip, endClip, t);
    startDepth = mix(startDepth, endDepth, t);
  } else if (endNear < clipEpsilon) {
    float t = clamp((clipEpsilon - endNear) / (startNear - endNear), 0.0, 1.0);
    endClip = mix(endClip, startClip, t);
    endDepth = mix(endDepth, startDepth, t);
  }
  if (startClip.w <= clipEpsilon || endClip.w <= clipEpsilon) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 deltaPixels = (endClip.xy / endClip.w - startClip.xy / startClip.w) * viewportSize * 0.5;
  float projectedLength = length(deltaPixels);
  if (projectedLength < clipEpsilon) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 normal = vec2(-deltaPixels.y, deltaPixels.x) / projectedLength;
  vec4 endpoint = mix(startClip, endClip, segmentCorner.x);
  // A width/2 CSS-pixel offset becomes width/viewport in NDC.
  endpoint.xy += normal * segmentCorner.y * widthPixels / viewportSize * endpoint.w;
  gl_Position = endpoint;
  haloSide = segmentCorner.y;
  viewDepth = max(0.0, mix(startDepth, endDepth, segmentCorner.x));
  segmentVisible = 1.0;
}
`;

const fragmentShader = `
uniform vec3 glowColor;
uniform float opacity;
uniform float fogDensity;
varying float haloSide;
varying float viewDepth;
varying float segmentVisible;

void main() {
  float softness = 1.0 - smoothstep(0.0, 1.0, abs(haloSide));
  float fogDistance = fogDensity * viewDepth;
  float alpha = opacity * softness * softness * exp(-fogDistance * fogDistance) * segmentVisible;
  if (alpha <= 0.0001) discard;
  gl_FragColor = vec4(glowColor, alpha);
  #include <colorspace_fragment>
}
`;

function finite(value, name, minimum = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) {
    throw new TypeError(`Work-link glow needs finite ${name} >= ${minimum}.`);
  }
}

function resolvedColor(color) {
  if (typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color)) return new THREE.Color(color);
  if (color?.isColor && [color.r, color.g, color.b].every(value => Number.isFinite(value) && value >= 0)) return new THREE.Color().copy(color);
  throw new TypeError('Work-link glow needs a six-digit hex color or a finite nonnegative THREE.Color.');
}

export function createWorkLinkGlow(points, color) {
  if (!Array.isArray(points) || points.length < 2) throw new TypeError('Work-link glow needs at least two manifest points.');
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 3 || !point.every(value => typeof value === 'number' && Number.isFinite(value) && Number.isFinite(Math.fround(value)))) {
      throw new TypeError('Work-link glow needs finite three-component points representable in the vertex buffer.');
    }
  }
  const glowColor = resolvedColor(color);
  const count = (points.length - 1) * corners.length;
  const positions = new Float32Array(count * 3), starts = new Float32Array(count * 3), ends = new Float32Array(count * 3), cornerData = new Float32Array(count * 2);
  for (let segment = 0; segment < points.length - 1; segment++) {
    const start = points[segment], end = points[segment + 1];
    for (let corner = 0; corner < corners.length; corner++) {
      const index = segment * corners.length + corner;
      const pair = corners[corner];
      positions.set(pair[0] === 0 ? start : end, index * 3);
      starts.set(start, index * 3);
      ends.set(end, index * 3);
      cornerData.set(pair, index * 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('segmentStart', new THREE.BufferAttribute(starts, 3));
  geometry.setAttribute('segmentEnd', new THREE.BufferAttribute(ends, 3));
  geometry.setAttribute('segmentCorner', new THREE.BufferAttribute(cornerData, 2));
  geometry.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    name: 'SPAWN manifest work-link halo',
    vertexShader,
    fragmentShader,
    uniforms: {
      viewportSize: { value: new THREE.Vector2(1, 1) },
      widthPixels: { value: 0 },
      opacity: { value: 0 },
      fogDensity: { value: 0 },
      glowColor: { value: glowColor },
    },
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'manifest-work-link-halo';
  mesh.frustumCulled = false;
  mesh.visible = false;
  ownedMeshes.add(mesh);
  return mesh;
}

/** Configure using active viewport dimensions in CSS pixels, before drawing. */
export function configureWorkLinkGlow(mesh, profile, viewportWidth, viewportHeight, fogDensity) {
  if (!ownedMeshes.has(mesh)) throw new TypeError('Work-link glow configuration needs a mesh created by this helper.');
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) || typeof profile.enabled !== 'boolean') {
    throw new TypeError('Work-link glow needs an explicit enabled profile.');
  }
  finite(profile.widthPixels, 'widthPixels');
  finite(profile.opacity, 'opacity');
  if (profile.opacity > 1) throw new TypeError('Work-link glow opacity must not exceed one.');
  if (profile.enabled && profile.widthPixels === 0) throw new TypeError('Enabled work-link glow needs positive widthPixels.');
  finite(viewportWidth, 'viewportWidth');
  finite(viewportHeight, 'viewportHeight');
  if (viewportWidth === 0 || viewportHeight === 0) throw new TypeError('Work-link glow viewport dimensions must be positive.');
  finite(fogDensity, 'fogDensity');
  const uniforms = mesh.material.uniforms;
  uniforms.viewportSize.value.set(viewportWidth, viewportHeight);
  uniforms.widthPixels.value = profile.widthPixels;
  uniforms.opacity.value = profile.opacity;
  uniforms.fogDensity.value = fogDensity;
  mesh.material.opacity = profile.opacity;
  mesh.visible = profile.enabled && profile.opacity > 0;
  return mesh;
}
