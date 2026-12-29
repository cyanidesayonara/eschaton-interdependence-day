// apps/client/src/scene/ToonMaterials.ts

import * as THREE from "three";

let sharedGradientMap: THREE.DataTexture | null = null;
let sharedOutlineMaterial: THREE.MeshBasicMaterial | null = null;

/**
 * 3-band crisp cel-shading ramp using RGBAFormat for broad WebGL2 compatibility.
 */
export function getToonGradientMap(): THREE.DataTexture {
  if (sharedGradientMap) return sharedGradientMap;
  const data = new Uint8Array([
    94, 106, 126, 255, // Cool comic shadow band
    184, 194, 208, 255, // Crisp midtone band
    255, 255, 255, 255, // Bright highlight band
  ]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  sharedGradientMap = tex;
  return tex;
}

export function getOutlineMaterial(): THREE.MeshBasicMaterial {
  if (sharedOutlineMaterial) return sharedOutlineMaterial;
  sharedOutlineMaterial = new THREE.MeshBasicMaterial({
    color: 0x111827,
    side: THREE.BackSide,
  });
  return sharedOutlineMaterial;
}

export function createToonMaterial(
  color: THREE.ColorRepresentation,
  extra: Partial<THREE.MeshToonMaterialParameters> = {},
): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: getToonGradientMap(),
    ...extra,
  });
}

/**
 * Attaches an inverted-hull cartoon ink outline to a mesh (60fps-friendly,
 * zero post-processing overhead on itch.io & mobile browsers).
 */
export function addInkOutline(
  mesh: THREE.Mesh,
  scale = 1.055,
): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, getOutlineMaterial());
  outline.scale.setScalar(scale);
  outline.renderOrder = -1;
  mesh.add(outline);
  return outline;
}
