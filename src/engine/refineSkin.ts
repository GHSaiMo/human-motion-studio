import * as THREE from 'three';

// Deform a vertical band of the bind mesh in place, in millimetres.
// Map a small tangent frame with each point to preserve smooth normals
// at UV seams. The transform must also be defined just outside the band.
export function deformSkin(
  geometry: THREE.BufferGeometry, minY: number, maxY: number,
  transform: (p: THREE.Vector3) => void,
) {
  const { position, normal } = geometry.attributes;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  const u = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).multiplyScalar(1000);
    if (p.y < minY || p.y >= maxY) continue;
    n.fromBufferAttribute(normal, i);
    u.set(n.z, 0, -n.x);
    if (u.lengthSq() < .01) u.set(0, -n.z, n.y);
    u.normalize().multiplyScalar(.05);
    v.crossVectors(n, u);
    transform(u.add(p));
    transform(v.add(p));
    transform(p);
    n.crossVectors(u.sub(p), v.sub(p)).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
    position.setXYZ(i, p.x / 1000, p.y / 1000, p.z / 1000);
  }
}

// Refine selected edges of the indexed Muse skin in bind pose. Only append
// vertices so that sole samples retain their indices.
// The shortest edge to split is in metres. Infinity leaves it untouched.
export function refineSkin(
  source: THREE.BufferGeometry,
  minEdge: (a: THREE.Vector3, b: THREE.Vector3) => number,
): THREE.BufferGeometry {
  const { position, normal, uv, skinIndex, skinWeight } = source.attributes;
  const vertices = Array.from(position.array), normals = Array.from(normal.array);
  const texcoords = Array.from(uv.array), joints = Array.from(skinIndex.array), weights = Array.from(skinWeight.array);
  const midpoints = new Map<number, number>();
  const triangles: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), delta = new THREE.Vector3();
  const n = new THREE.Vector3(), m = new THREE.Vector3();

  function midpoint(i: number, j: number) {
    const key = Math.min(i, j) * position.count + Math.max(i, j);
    const found = midpoints.get(key);
    if (found !== undefined) return found;
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, j);
    if (a.distanceToSquared(b) < minEdge(a, b) ** 2) return -1;

    // Interpolate an edge with the endpoint tangent planes as constraints.
    delta.subVectors(b, a);
    n.fromBufferAttribute(normal, i);
    m.fromBufferAttribute(normal, j);
    a.lerp(b, 0.5).addScaledVector(n, -delta.dot(n) / 8).addScaledVector(m, delta.dot(m) / 8);
    n.add(m).normalize();
    const next = vertices.length / 3;
    vertices.push(a.x, a.y, a.z);
    normals.push(n.x, n.y, n.z);
    texcoords.push((uv.getX(i) + uv.getX(j)) / 2, (uv.getY(i) + uv.getY(j)) / 2);
    // The two endpoints don't necessarily store a bone in the same slot.
    const influences = new Map<number, number>();
    for (const vertex of [i, j]) {
      for (let k = 0; k < 4; k++) {
        const weight = skinWeight.getComponent(vertex, k);
        if (!weight) continue;
        const joint = skinIndex.getComponent(vertex, k);
        influences.set(joint, (influences.get(joint) ?? 0) + 0.5 * weight);
      }
    }
    const blend = [...influences].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = blend.reduce((sum, item) => sum + item[1], 0);
    for (let k = 0; k < 4; k++) {
      joints.push(blend[k]?.[0] ?? 0);
      weights.push(blend[k] ? blend[k][1] / total : 0);
    }
    midpoints.set(key, next);
    return next;
  }

  function split(i: number, j: number, k: number, ij: number, jk: number, ki: number) {
    if (ij < 0 && jk < 0 && ki < 0) triangles.push(i, j, k);
    else if (ij < 0 || (jk < 0 && ki >= 0)) split(j, k, i, jk, ki, ij);
    else if (jk < 0) triangles.push(i, ij, k, ij, j, k);
    else if (ki < 0) triangles.push(i, ij, k, ij, j, jk, ij, jk, k);
    else triangles.push(i, ij, ki, ij, j, jk, ki, jk, k, ij, jk, ki);
  }

  const index = source.index!;
  for (let f = 0; f < index.count; f += 3) {
    const i = index.getX(f), j = index.getX(f + 1), k = index.getX(f + 2);
    split(i, j, k, midpoint(i, j), midpoint(j, k), midpoint(k, i));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(triangles);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(texcoords, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  return geometry;
}
