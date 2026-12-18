import * as THREE from 'three/webgpu';
import {
  color,
  float,
  mix,
  texture,
  uniform,
  attribute,
  sin,
  time,
  uv,
  clamp,
} from 'three/tsl';

export interface BackroomMaterialParams {
  albedoMap: THREE.Texture;
  normalMap: THREE.Texture;
  ormMap: THREE.Texture;
  emissiveSdfAtlas: THREE.Texture;
}

/**
 * Shared TSL Material for instanced & hero SPAWN Backrooms.
 * Compiles automatically to WGSL (WebGPU) or GLSL (WebGL2 fallback).
 *
 * Per-instance Float32 attributes (vec4 `aRoomState`):
 *   x = powerState    (0.0 = Cold-Boot A_live=empty, 1.0 = Active)
 *   y = econPressure  (0.0 = Healthy F_i, 1.0 = t_bind Crimson Breach)
 *   z = isLockedVault (0.0 = Open/Public, 1.0 = Sealed Private Crimson Lock)
 *   w = firewallHit   (0.0..1.0 decay pulse on non-transitive shortcut recoil)
 */
export function createBackroomNodeMaterial(params: BackroomMaterialParams) {
  const mat = new THREE.MeshStandardNodeMaterial({
    map: params.albedoMap,
    normalMap: params.normalMap,
    roughnessMap: params.ormMap,
    metalnessMap: params.ormMap,
    aoMap: params.ormMap,
    roughness: 1.0,
    metalness: 1.0,
  });

  const uGlobalPulse = uniform(1.0);
  const stateAttr = attribute('aRoomState', 'vec4');

  const powerState = clamp(stateAttr.x, 0.0, 1.0);
  const econPressure = clamp(stateAttr.y, 0.0, 1.0);
  const isLocked = clamp(stateAttr.z, 0.0, 1.0);
  const firewallHit = clamp(stateAttr.w, 0.0, 1.0);

  // Sample 4-channel packed SDF Emissive Atlas:
  // R = Mint (OUT / GOV / L2 Custody)
  // G = Cyan (IN Airlock / Receipts)
  // B = Amber (L1 Token / Floor Trim)
  // A = Crimson (Vault Lock / NO FIAT / t_bind Valve)
  const sdfSample = texture(params.emissiveSdfAtlas, uv());

  const cMint = color('#52ffb0');
  const cCyan = color('#7bf5ff');
  const cAmber = color('#f0b45b');
  const cCrimson = color('#ff3b4e');

  const breathe = sin(time.mul(2.2)).mul(0.08).add(0.92);

  // L2 Custody & GOV channels shift toward pulsing crimson when t_bind binds
  const activeMintColor = mix(cMint, cCrimson, econPressure);
  const mintGlow = activeMintColor.mul(sdfSample.r).mul(powerState).mul(2.8).mul(breathe);
  const cyanGlow = cCyan.mul(sdfSample.g).mul(powerState).mul(2.6);
  const amberGlow = cAmber.mul(sdfSample.b).mul(powerState).mul(1.8);

  // Crimson lock & firewall hit stay visible even when interior is sealed
  const crimsonIntensity = clamp(isLocked.add(econPressure).add(firewallHit.mul(2.0)), 0.0, 2.5);
  const crimsonGlow = cCrimson.mul(sdfSample.a).mul(crimsonIntensity).mul(3.4);

  mat.emissiveNode = mintGlow.add(cyanGlow).add(amberGlow).add(crimsonGlow).mul(uGlobalPulse);

  return { material: mat, uGlobalPulse };
}

/**
 * Translucent Crimson Non-Transitive Firewall Plane Shader (TSL).
 * Attach to PROP_FirewallEmitter -> FX_FirewallPlane.
 */
export function createFirewallPlaneMaterial() {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const uHitPulse = uniform(0.0);
  const st = uv();
  const scanline = sin(st.y.mul(90.0).sub(time.mul(8.0))).mul(0.5).add(0.5);
  const edgeX = clamp(st.x.sub(0.5).abs().mul(2.0), 0.0, 1.0).pow(3.0);
  const edgeY = clamp(st.y.sub(0.5).abs().mul(2.0), 0.0, 1.0).pow(3.0);
  const rim = clamp(edgeX.add(edgeY), 0.0, 1.0);

  const baseAlpha = float(0.16).add(scanline.mul(0.08)).add(rim.mul(0.55)).add(uHitPulse.mul(0.45));
  mat.colorNode = color('#ff3b4e').mul(float(1.6).add(uHitPulse.mul(3.2)));
  mat.opacityNode = clamp(baseAlpha, 0.0, 0.95);

  return { material: mat, uHitPulse };
}
