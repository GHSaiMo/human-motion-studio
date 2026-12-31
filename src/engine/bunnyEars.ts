import * as THREE from 'three';

const { smoothstep } = THREE.MathUtils;
const { Vector3 } = THREE;

// Sweep the padded headband and two satin shells in the hair's bind space (mm).
function makeHeadband() {
  const vertices: number[] = [], colors: number[] = [], faces: number[] = [];
  const satin = new THREE.Color('#14121b'), lining = new THREE.Color('#493744');
  const thread = new THREE.Color('#403643'), color = new THREE.Color();

  function ring(count: number, first: boolean, sample: (angle: number) => THREE.Vector3) {
    const start = vertices.length / 3;
    for (let i = 0; i < count; i++) {
      const p = sample(i * 2 * Math.PI / count);
      vertices.push(p.x, p.y, p.z);
      colors.push(color.r, color.g, color.b);
      if (!first) {
        const a = start + i, b = start + (i + 1) % count;
        faces.push(a - count, a, b, a - count, b, b - count);
      }
    }
  }

  // The ends tuck under the hair above the ears.
  const arc = [[0,1519,61], [25,1516,61], [45,1507,60], [61,1494,58],
    [73,1473,54], [78,1453,49], [79,1430,44], [72,1410,39]];
  const path = new THREE.CatmullRomCurve3([
    ...arc.slice(1).reverse().map(([x,y,z]) => new Vector3(-x,y,z)),
    ...arc.map(([x,y,z]) => new Vector3(x,y,z)),
  ]);
  for (let j = 0; j <= 80; j++) {
    const t = j / 80;
    const centre = path.getPoint(t), tangent = path.getTangent(t);
    const out = new Vector3(0,0,1).cross(tangent).normalize();
    const across = tangent.cross(out);
    ring(20, j === 0, a => {
      color.copy(satin);
      return centre.clone().addScaledVector(out, 3.6 * Math.cos(a)).addScaledVector(across, -9 * Math.sin(a));
    });
  }

  for (const side of [-1, 1]) {
    // One tip curls gently forward, the other stands proud of the crown.
    const curve = new THREE.CatmullRomCurve3((side < 0 ? [
      [-27,1512,61], [-41,1551,54], [-57,1595,51], [-73,1634,65], [-84,1646,103],
    ] : [
      [27,1512,61], [37,1552,56], [48,1596,45], [60,1637,37], [65,1672,40],
    ]).map(([x,y,z]) => new Vector3(x,y,z)));
    const sides = 56, rows = 56;
    for (let j = 0; j < rows; j++) {
      const t = Math.sin(j / rows * Math.PI * .5);
      const centre = curve.getPoint(t), tangent = curve.getTangent(t);
      const width = new Vector3(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
      width.applyAxisAngle(tangent, side * (.07 + .3 * t));
      const depth = width.clone().cross(tangent);
      const half = Math.sqrt(1 - t) * (10.4 + 58 * t - 22 * t * t);
      const pad = Math.min(1, half / 17);
      const liningWeight = smoothstep(t, .05, .2) * (1 - smoothstep(t, .83, .98));
      const inset = .37 + .29 * liningWeight;
      ring(sides, j === 0, a => {
        // Keep the inset borders on the same columns around each ring.
        const u0 = Math.cos(a), a0 = Math.abs(u0);
        const d = .65 - a0;
        const u = Math.sign(u0) * (d >= 0 ? a0 * inset / .65 : inset - d * (1 - inset) / .35);
        const v = Math.sign(Math.sin(a)) * Math.sqrt(Math.max(0, 1 - u * u));
        const face = smoothstep(v, 0, .4) * liningWeight;
        const seam = face * Math.exp(-((d / .068) ** 2));
        const dip = face * smoothstep(d, -.14, .67);
        const z = pad * (8.5 * v - 10.7 * dip + 1.05 * seam);
        color.copy(satin).lerp(thread, seam).lerp(lining, face * smoothstep(d, .018, .08));
        return centre.clone().addScaledVector(width, half * u).addScaledVector(depth, z);
      });
    }
    const tip = curve.getPoint(1), end = vertices.length / 3;
    vertices.push(tip.x, tip.y, tip.z);
    colors.push(satin.r, satin.g, satin.b);
    for (let i = 0; i < sides; i++) faces.push(end - sides + i, end, end - sides + (i + 1) % sides);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

export function prepareBunnyEars(root: THREE.Object3D): (enabled: boolean) => void {
  const hair = root.getObjectByName('StudioFemale_Hair') as THREE.SkinnedMesh | undefined;
  if (!hair?.isSkinnedMesh) return () => {};
  const joint = hair.skeleton.bones.findIndex(b => b.name.endsWith('Head'));
  if (joint < 0) return () => {};
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: .41, specularIntensity: .68,
    sheen: .52, sheenColor: '#948291', sheenRoughness: .54,
  });
  const ears = new THREE.Mesh(makeHeadband(), material);
  ears.name = 'Bunny_Headband';
  ears.castShadow = ears.receiveShadow = true;
  ears.visible = false;
  ears.matrixAutoUpdate = false;
  ears.matrix.copy(hair.skeleton.boneInverses[joint]).multiply(hair.bindMatrix).scale(new Vector3().setScalar(.001));
  hair.skeleton.bones[joint].add(ears);
  return enabled => { ears.visible = enabled; };
}
