import * as THREE from 'three';

const { PI, sin, cos, sign, abs } = Math;
const { smoothstep } = THREE.MathUtils;

// Cross sections of the trainer last in millimetres (heel to toe).
// Each row is forward position, half width and height above the insole.
const last = new THREE.CatmullRomCurve3([
  [-18, .5, 53], [-16, 14, 65], [-9, 25, 73], [9, 33, 75],
  [31, 34, 70], [55, 35, 80], [68, 36, 86], [84, 38, 66],
  [105, 42, 54], [128, 46, 45], [148, 45, 38], [168, 42, 34],
  [183, 36, 31], [195, 25, 27], [201, 14, 23], [203, .4, 19],
].map(p => new THREE.Vector3(...p)), false, 'catmullrom');

export const soleThickness = 22;

// Place the stripes in the flat cutting pattern so their edges stay smooth
// where the side panels curve over the foot. The sole and laces sample white.
function trainerMap() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#df1237';
  ctx.beginPath();
  ctx.moveTo(0, 82); ctx.lineTo(27, 82); ctx.lineTo(32, 112);
  ctx.lineTo(0, 112); ctx.fill();
  ctx.transform(1, 0, -.36, 1, 25, 14);
  ctx.fillRect(77, 0, 13, 73);
  ctx.fillRect(98, 0, 7, 73);
  ctx.strokeStyle = '#fff7f2';
  ctx.setLineDash([1.4, 1.1]);
  ctx.lineWidth = .65;
  ctx.strokeRect(79, 0, 9, 71);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = 4;
  return map;
}

export function makeSneakers(source: THREE.SkinnedMesh, feet: number[], floor: number) {
  const points: number[] = [], joints: number[] = [], weights: number[] = [];
  const colors: number[] = [], faces: number[] = [], uv: number[] = [];
  const white = new THREE.Color('#faf9f6'), rubber = new THREE.Color('#dedde1');
  const red = new THREE.Color('#df1237'), navy = new THREE.Color('#182344');
  const sections = last.getPoints(90);
  for (const [index, bone] of feet.entries()) {
    const side = index * 2 - 1;
    const vertex = (x: number, y: number, z: number, tint: THREE.Color, panel?: number) => {
      const center = 165 - 12 * smoothstep(z, 120, 200);
      points.push(.001 * (side * center + x), .001 * (floor + y), .001 * z);
      if (panel === undefined) uv.push(.95, .5);
      else uv.push((z + 25) / 256, (14 + 98 * panel) / 128);
      colors.push(tint.r, tint.g, tint.b);
      joints.push(bone, 0, 0, 0);
      weights.push(1, 0, 0, 0);
    };
    // Shared rings keep the normals continuous around the sole and vamp.
    const sides = 48;
    for (const sole of [false, true]) {
      const start = points.length / 3;
      for (const [i, { x: z, y: width, z: height }] of sections.entries()) {
        const rise = 7 * smoothstep(z, 153, 204) + 4 * smoothstep(-z, 2, 18);
        for (let j = 0; j < sides; j++) {
          const a = j * 2 * PI / sides, c = cos(a), s = sin(a);
          const l = start + i * sides + j, r = j + 1 === sides ? l - j : l + 1;
          if (i) faces.push(l - sides, r - sides, l, r - sides, r, l);
          if (sole) {
            const h = 11.6 + 11.6 * sign(s) * abs(s) ** .38;
            const trim = h < 4 ? navy : abs(h - 16) < 2 ? red : white;
            vertex(1.055 * width * sign(c) * abs(c) ** .36, h + rise, z, trim);
          } else {
            const h = s > 0 ? .29 + .71 * s ** .71 : .29 * (1 - (-s) ** .45);
            const tint = h < .09 || (z > 148 && h > .6) ? rubber : white;
            vertex(width * c, soleThickness - 4 + h * (height + 4) + rise, z, tint, h);
          }
        }
      }
      for (let j = 1; j < sides - 1; j++) {
        const end = start + (sections.length - 1) * sides;
        faces.push(start, start + j + 1, start + j, end, end + j, end + j + 1);
      }
    }
    // Laces follow the curved instep and cross above the tongue.
    const crown = (z: number, x: number) => {
      const i = sections.findIndex(s => s.x >= z);
      const a = sections[i - 1], b = sections[i];
      const t = (z - a.x) / (b.x - a.x);
      const w = THREE.MathUtils.lerp(a.y, b.y, t), h = THREE.MathUtils.lerp(a.z, b.z, t);
      return soleThickness + h - .71 * (h + 4) * (1 - (1 - (x / w) ** 2) ** .355);
    };
    for (let k = 0; k < 5; k++) {
      for (const direction of [-1, 1]) {
        const path = Array.from({ length: 9 }, (_, j) => {
          const x = (j - 4) * 5.5, z = 80 + k * 11 + .24 * x * direction;
          return new THREE.Vector3(x, crown(z, x) + 1.6 + direction * .95, z);
        });
        const lace = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 12, 2.7, 6);
        const start = points.length / 3, p = lace.attributes.position;
        for (let i = 0; i < p.count; i++) {
          vertex(p.getX(i), p.getY(i), p.getZ(i), abs(p.getX(i)) > 18 ? navy : white);
        }
        for (const i of lace.index!.array) faces.push(start + i);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  const shoes = source.clone(false);
  shoes.name = 'Cheer_Shoes';
  shoes.geometry = geo;
  shoes.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .62, map: trainerMap() });
  shoes.visible = false;
  source.parent!.add(shoes);
  return shoes;
}
