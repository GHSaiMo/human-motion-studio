import * as THREE from 'three';

const { smoothstep, lerp } = THREE.MathUtils;
const bell = (x: number) => Math.exp(-x * x);

// All cutting lines are measured in mm on the Muse shirt in its rest pose.
// Preserve the vertex order and seams used by the body/cloth sampler.
function cutBlouse(source: THREE.BufferGeometry, hips: number): THREE.BufferGeometry {
  const blouse = source.clone();
  const { position, skinIndex, skinWeight } = blouse.attributes;
  const trim = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);

  for (let i = 0; i < position.count; i++) {
    let x = position.getX(i) * 1000;
    let y = position.getY(i) * 1000;
    let z = position.getZ(i) * 1000;
    const a = Math.abs(x);
    const front = smoothstep(z, 32, 99);

    // Continue the bodice under the waistband. The tucked section follows
    // the same hip joint as the pinned rim, even in a deep forward bend.
    const tuck = 1 - smoothstep(y, 897, 1002);
    const hip = 1 - smoothstep(y, 918, 950);
    if (hip > 0) {
      let slot = 0;
      while (slot < 4 && skinIndex.getComponent(i, slot) !== hips) slot++;
      if (slot < 4) {
        for (let k = 0; k < 4; k++) {
          const target = k === slot ? 1 : 0;
          skinWeight.setComponent(i, k, lerp(skinWeight.getComponent(i, k), target, hip));
        }
      }
    }
    // A little ease around the waist and a smooth front placket, so the
    // fabric hangs down from the chest instead of hugging the ribcage.
    const ease = bell((y - 959) / 77);
    const drape = bell((y - 985) / 68) * (1 - smoothstep(a, 70, 139));
    const fold = Math.cos(.11 * x + .009 * y) * bell((y - 942) / 49);
    z += front * (30 * drape + 12 * bell(x / 32) * bell((y - 1106) / 60) + 2.6 * fold);
    z += (z - 43) * (.083 * ease + .08 * tuck) - 8 * tuck;
    x *= 1 + .115 * ease + .18 * tuck + .13 * bell((y - 919) / 23);
    y -= 66 * tuck;

    // Unroll the two collar fronts across the shoulder line into a square
    // back flap. Distances travel with the fabric when an arm swings up.
    const down = Math.max(0, 1250 - y + .34 * (z - 42));
    const across = smoothstep(z, 5, 48);
    const flap = Math.min(133 - a, y - 1100);
    const outside = lerp(flap, (137 - a - .9 * down) * .83, across);
    const inside = (a - 58 + .54 * down + 2 * Math.max(0, 24 - z)) * .92;
    const turn = smoothstep(Math.min(outside, inside), -4, 6);
    z += turn * lerp(-4, 5, across);
    y += turn * 4 * smoothstep(y, 1190, 1255);

    // The original sleeves are cut on a diagonal in the A-pose.
    const cuff = a > 142 && y > 1090 ? (y - .86 * a - 933) * .758 : 90;
    const sleeve = 1 - smoothstep(cuff, 0, 74);
    x += Math.sign(x) * 13 * sleeve;
    y -= 16 * sleeve;
    z += (z - 20) * .14 * sleeve;
    trim.setXYZ(i, outside, inside, cuff);
    position.setXYZ(i, x / 1000, y / 1000, z / 1000);
  }
  blouse.setAttribute('trimDistances', trim);
  blouse.computeVertexNormals();
  blouse.computeBoundingBox();
  blouse.computeBoundingSphere();
  return blouse;
}

function makeBlouseMaterial(base: THREE.MeshStandardMaterial) {
  const cloth = new THREE.MeshStandardMaterial({
    name: 'Sailor_Poplin', roughness: .81,
    normalMap: base.normalMap, normalScale: new THREE.Vector2(.09, .09),
  });
  cloth.color = base.color;
  cloth.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 trimDistances;
        varying vec3 vTrim;
        varying vec2 vBib;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTrim = trimDistances;
        vBib = vec2(position.x, position.y - 1.216 - max(0., .045 - position.z)) * 1000.;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vTrim;
        varying vec2 vBib;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float edge = max(min(vTrim.x, vTrim.y), 31. - vTrim.z);
        float aa = clamp(.55 * fwidth(edge), .35, 3.);
        float stripe = vTrim.z < 38. ? (vTrim.z - 16.) * 1.27 + 15. : vTrim.x;
        float width = clamp(.55 * fwidth(stripe), .35, 3.);
        float twill = abs(abs(stripe - 15.) - 4.35);
        float braid = 1. - smoothstep(1.95 - width, 1.95 + width, twill);
        vec3 navy = vec3(.010, .021, .056);
        vec3 collar = mix(navy, vec3(.965, .951, .918), braid);
        float crease = .18 * exp(-.25 * abs(edge + 1.));
        diffuseColor.rgb = mix(diffuseColor.rgb, collar, smoothstep(-aa, aa, edge)) * (1. - crease);

        // A small embroidered anchor on the white inset.
        vec2 p = vec2(abs(vBib.x), vBib.y * 1.25);
        float eye = abs(length(p - vec2(0., 8.)) - 2.7);
        float shank = max(p.x, abs(p.y + 2.) - 7.);
        float bar = max(p.x - 4.8, abs(p.y - 2.5));
        float hook = max(p.y + 3., abs(length(p - vec2(0., 1.)) - 10.));
        float stitch = min(min(eye, shank), min(bar, hook));
        float feather = clamp(.55 * fwidth(stitch), .25, 2.5);
        diffuseColor.rgb = mix(navy, diffuseColor.rgb, smoothstep(.98 - feather, .98 + feather, stitch));`);
  };
  return cloth;
}

// One skinned ribbon mesh. Each loop folds back behind itself. The tails
// follow the front of the blouse, with a shallow longitudinal pleat.
function makeRibbon(top: THREE.SkinnedMesh) {
  const chest = top.skeleton.bones.findIndex(b => b.name.endsWith('Spine2'));
  const ribs = top.skeleton.bones.findIndex(b => b.name.endsWith('Spine1'));
  const vertices: number[] = [], indices: number[] = [], joints: number[] = [], weights: number[] = [];
  const { sin, cos, PI } = Math;

  function panel(cols: number, rows: number, shape: (u: number, v: number) => [number, number, number]) {
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        const [x, y, lift] = shape(col / cols, 2 * row / rows - 1);
        const z = 136 - (y - 1170) - .009 * Math.max(0, 1140 - y) ** 2;
        const chestWeight = .72 + .12 * smoothstep(y, 1100, 1170) + .16 * smoothstep(y, 1180, 1205);
        const n = vertices.length / 3;
        vertices.push(x / 1000, y / 1000, (z + lift) / 1000);
        joints.push(chest, ribs, 0, 0);
        weights.push(chestWeight, 1 - chestWeight, 0, 0);
        if (row && col) indices.push(n - cols - 2, n - cols - 1, n, n - cols - 2, n, n - 1);
      }
    }
  }

  for (const side of [-1, 1]) {
    panel(22, 20, (u, v) => {
      const width = 11 + 9 * u;
      const x = 7 + 32 * u + width * v + 6 * sin(PI * u);
      const y = 1168 - (88 + 3 * side) * u + u * (7 * v + 5 * (1 - Math.abs(v)));
      return [side * x, y, 6.5 + 2.8 * cos(4.3 * v + 1.5 * u) + 5 * u ** 4];
    });
    panel(46, 24, (u, v) => {
      const t = sin(PI * u);
      const x = 4 + (72 - 4 * v * v) * t;
      const y = 1170 + (6 + side) * t + v * (8 + 14 * t);
      const pinch = (5 - 2.5 * t) * cos(5.7 * v + .8 * t);
      return [side * x, y, 14 + pinch + (8 + 8 * t) * cos(PI * u) + 4 * t];
    });
  }
  // A roll of the same satin binds the two loops.
  panel(22, 32, (u, v) => {
    const angle = v * PI;
    const x = (u - .5) * 24;
    return [x, 1170 + (12 - .014 * x * x) * sin(angle), 16 + 20 * cos(angle) - .021 * x * x];
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const satin = new THREE.MeshPhysicalMaterial({
    name: 'Crimson_Satin', color: '#901129', roughness: .49,
    sheen: .4, sheenColor: '#d94e5d', sheenRoughness: .58, side: THREE.DoubleSide,
  });
  const ribbon = new THREE.SkinnedMesh(geometry, satin);
  ribbon.name = 'Sailor_Ribbon';
  ribbon.bind(top.skeleton, top.bindMatrix);
  ribbon.frustumCulled = false;
  ribbon.castShadow = ribbon.receiveShadow = true;
  top.add(ribbon);
  return ribbon;
}

export function prepareSailorUniform(root: THREE.Object3D) {
  const top = root.getObjectByName('Garment_Top') as THREE.SkinnedMesh | undefined;
  if (!top?.isSkinnedMesh || !(top.material instanceof THREE.MeshStandardMaterial)) return () => {};
  const original = top.geometry, material = top.material;
  const blouse = cutBlouse(original, top.skeleton.bones.findIndex(b => b.name.endsWith('Hips')));
  const poplin = makeBlouseMaterial(material);
  const ribbon = makeRibbon(top);
  return (enabled: boolean) => {
    top.geometry = enabled ? blouse : original;
    top.material = enabled ? poplin : material;
    ribbon.visible = enabled;
  };
}
