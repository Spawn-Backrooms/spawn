// Copyright 2026 SPAWN. SPDX-License-Identifier: Apache-2.0

// The key light's depth map cannot represent transmitted or alpha-blended
// shadows. Keep those panes out of that opaque pass without changing their
// authored optical properties or disabling shadows on the solid envelope.
export function architecturalMaterialPolicy(materialOrArray) {
  const materials = Array.isArray(materialOrArray) ? materialOrArray : [materialOrArray];
  const transmissive = materials.some(material => (material?.transmission ?? 0) > 0);
  const castShadow = materials.length > 0 && materials.every(material => material &&
    !(material.transmission > 0) && (!material.transparent || material.opacity >= .98));
  return { castShadow, transmissive };
}
