// The road texture set (asphalt with lane markings, footpath, painted kerb)
// packed into one small atlas, three columns side by side:
//   u 0 .. 0.75     road surface, one tile = the full road width x 15 m
//   u 0.75 .. 0.9375 kerb top and footpath
//   u 0.9375 .. 1    kerb face, black and yellow bands
// Texture v repeats along the road. If the files are missing the game falls
// back to its own drawn textures.
import * as THREE from 'three';

export const ATLAS = { road: [0.004, 0.746], walk: [0.754, 0.934], kerb: [0.941, 0.996] };
export const TILE = 15; // metres of road per texture repeat

export async function loadRoadKit(Q) {
  const loader = new THREE.TextureLoader();
  const get = (url, srgb) => loader.loadAsync(url).then((t) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Q.aniso || 4;
    return t;
  });
  const hd = Q.name === 'high';
  try {
    const [map, normalMap] = await Promise.all([
      get(hd ? 'assets/road/road_color_hd.webp' : 'assets/road/road_color.webp', true),
      Q.name === 'low' ? null : get('assets/road/road_normal.webp', false),
    ]);
    return { map, normalMap };
  } catch (e) {
    console.warn('road textures not found, using drawn ones');
    return null;
  }
}

export function kitMaterial(kit, extra = {}) {
  const m = new THREE.MeshLambertMaterial({ map: kit.map, ...extra });
  if (kit.normalMap) { m.normalMap = kit.normalMap; m.normalScale = new THREE.Vector2(0.7, 0.7); }
  return m;
}
