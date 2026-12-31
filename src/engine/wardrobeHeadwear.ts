import * as THREE from 'three';
import { gatheredHair } from './atelierHair';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const { PI, cos, sin, abs, pow } = Math;
const { Vector3: V } = THREE;
type Point = THREE.Vector3;
type Path = (t: number) => Point;
const tau = PI * 2;
const gold = '#efbf69';
const shell = '#fffaf4';
const black = '#17141d';
const garnet = '#ad1034';
const lacquer = '#14101a';
const navy = '#192741';

// Build in millimetres in Muse's hair bind frame. Batch the small details
// by finish, so e.g. all the pearls and both earrings cost one draw call.
class Millinery {
  private batches = new Map<string, THREE.BufferGeometry[]>();

  private add(color: string, geo: THREE.BufferGeometry) {
    geo.deleteAttribute('uv');
    const batch = this.batches.get(color) ?? [];
    batch.push(geo.index ? geo.toNonIndexed() : geo);
    this.batches.set(color, batch);
  }

  panel(color: string, cols: number, rows: number, at: (u: number, v: number) => Point) {
    const p: number[] = [], indices: number[] = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const k = p.length / 3;
        const {x, y, z} = at(i / cols, j / rows);
        p.push(x, y, z);
        if (j && i) indices.push(k - cols - 2, k - cols - 1, k, k, k - 1, k - cols - 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    this.add(color, geo);
  }

  cord(color: string, radius: number, path: Path, n = 36, closed = false) {
    const curve = new THREE.CatmullRomCurve3(
      Array.from({length: closed ? n : n + 1}, (_, i) => path(i / n)), closed,
    );
    this.add(color, new THREE.TubeGeometry(curve, n, radius, 8, closed));
  }

  bead(color: string, p: Point, x: number, y = x, z = x) {
    const gem = color === garnet ? new THREE.IcosahedronGeometry(1, 1) : new THREE.SphereGeometry(1, 16, 10);
    this.add(color, gem.scale(x, y, z).translate(p.x, p.y, p.z));
  }

  build() {
    const group = new THREE.Group();
    for (const [color, geometries] of this.batches) {
      const metal = color === gold;
      const glass = color === 'lens';
      const material = new THREE.MeshStandardMaterial({
        color: glass ? '#deddf6' : color,
        metalness: metal ? .81 : .04,
        roughness: metal || glass || color === garnet || color === lacquer ? .22 : .56,
        transparent: glass, depthWrite: !glass, opacity: glass ? .08 : 1, side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
      mesh.castShadow = mesh.receiveShadow = !glass;
      group.add(mesh);
    }
    return group;
  }
}

function tiara(h: Millinery) {
  const point = (a: number, rise: number, r = 0) =>
    new V((76 + r) * sin(a), 1470 + 12 * cos(a) + rise, 44 + (80 + r) * cos(a));
  h.panel(gold, 76, 3, (t, v) => point(4.2 * (t - .5), 7 * v, sin(PI * v)));
  for (const y of [0, 7]) h.cord(gold, 1.6, t => point(4.2 * (t - .5), y, 1), 76);
  for (let i = -20; i <= 20; i++) h.bead(shell, point(i * .094, 3.5, 2), 1.7);

  // Each arch surrounds a second, pointed petal set with a faceted stone.
  const step = .49;
  const scales = [1, .76, .59, .4];
  for (let i = -3; i <= 3; i++) {
    const a = step * i;
    const size = scales[abs(i)];
    for (const s of [-1, 1]) {
      h.cord(gold, 1.75, t => point(a + s * step * .5 * (1 - t), 6 + 60 * size * (t + .09 * sin(tau * t))), 22);
      h.cord(gold, 1.4, t => point(a + s * .151 * sin(PI * t), 7 + 40 * size * t, 1), 18);
    }
    const base = point(a, 7 + 18 * size, 2);
    h.bead(gold, base, 8 * size, 13 * size, 8 * size);
    h.bead(garnet, point(a, 7 + 18 * size, 5), 7 * size, 11.5 * size, 7 * size);
    h.bead(gold, point(a, 6 + 60 * size), 3.8);
    h.bead(shell, point(a, 12 + 60 * size), 3.7);
    if (i < 3) {
      const sizeBetween = (size + scales[abs(i + 1)]) * .5;
      h.cord(gold, 1.1, t => point(a + step * t, 31 * sizeBetween - 10 * sin(PI * t)), 24);
      h.bead(gold, point(a + step * .5, 31 * sizeBetween - 10), 2.7);
    }
  }
  for (const s of [-1, 1]) {
    const p = new V(63 * s, 1356, 51);
    h.bead(gold, p, 3.4);
    h.cord(gold, .8, t => p.clone().add(new V(0, -14 * t, t * 3)), 6);
    h.bead(garnet, p.clone().add(new V(0, -17, 3)), 4, 7, 4);
  }
}

// The band curves across the crown and sinks into the hair near each ear.
function band(a: number, r = 0, dz = 0) {
  return new V((76 + r) * sin(a), 1430 + (87 + r) * cos(a), 45 + 17 * cos(a) + dz);
}

function maid(h: Millinery) {
  const ruffle = (u: number, v: number) => {
    const a = (u - .5) * 2.7;
    const fold = tau * 18 * u;
    const lobe = sin(PI * u);
    return band(a, .4 + (20 + 10 * lobe + 2.2 * cos(fold)) * v,
      -4 + 11 * v + (2 + 6 * v) * sin(fold));
  };
  h.panel(shell, 252, 12, ruffle);
  h.cord(shell, 1.4, u => ruffle(u, 1), 252);
  for (let i = 0; i < 36; i++) {
    h.cord(shell, .9, t => ruffle((i + t) / 36, .99 + .16 * sin(PI * t)), 10);
  }
  h.cord(black, 6.5, t => band((t - .5) * 3.1, 2, 4), 78);
  h.cord(shell, 1.4, t => band((t - .5) * 3.1, 3, 10), 78);
  for (const s of [-1, 1]) {
    const center = band(1.13 * s, 7, 20);
    for (const d of [-1, 1]) {
      h.panel(black, 24, 12, (t, v) => {
        const reach = sin(PI * t);
        const width = (v - .5) * (9 + 14 * reach);
        return center.clone().add(new V(
          s * (d * 8 * reach + .86 * width),
          d * 16 * reach - .45 * width,
          5 * sin(tau * t) + 1.1 * sin(2 * tau * v) - .23 * width,
        ));
      });
    }
    h.bead(black, center, 5.2, 7, 6);
    h.bead(shell, center.clone().add(new V(0,0,6)), 2.4);
  }
}

function feline(h: Millinery) {
  h.cord(black, 3.2, u => band(2.8 * (u - .5), 1), 64);
  for (const s of [-1, 1]) {
    // Rounded, rolled perimeter with a recessed rosy lining and a convex back.
    const curve = new THREE.CatmullRomCurve3([
      [25,1519,70], [49,1543,66], [76,1560,60], [81,1557,59],
      [82,1524,54], [72,1482,56], [47,1492,65],
    ].map(([x,y,z]) => new V(x * s, y, z)), true);
    const center = new V(s * 62, 1519, 54);
    const ear = (t: number, v: number) => center.clone().lerp(curve.getPoint(t), v);
    h.panel(black, 72, 12, (t, v) => {
      const p = ear(t,v);
      p.z -= 26 * (1 - v * v);
      return p;
    });
    h.panel('#925362', 72, 12, (t, v) => ear(t, .76 * v));
    h.panel(black, 72, 15, (t,v) => {
      const p = ear(t, .75 + .25 * v);
      p.z += 6 * sin(PI * v);
      return p;
    });
    h.cord(black, 2, t => ear(t, 1), 72, true);
  }
}

function attendant(h: Millinery) {
  // A pillbox sits at an angle, with a dipped top and a gold wing pin.
  const center = new V(-4, 1488, 43);
  const up = new V(0, 0, 1);
  const hat = (a: number, v: number, r = 1) => {
    const w = 1 - v * .12;
    return new V(84 * sin(a) * r * w, 49 * v - 6 * v * sin(a) ** 2,
      92 * cos(a) * r * w).applyAxisAngle(up, -.21).add(center);
  };
  h.panel(navy, 80, 8, (t,v) => hat(tau * t, v));
  h.panel(navy, 80, 20, (t,v) => hat(tau * t, 1 - .1 * (1 - v * v), v));
  for (const v of [.12, .98]) h.cord(gold, v > .5 ? 1 : 1.6, t => hat(tau * t, v), 80, true);
  const badge = hat(.25, .55, 1.03);
  h.bead(gold, badge, 9, 9, 3);
  h.bead(garnet, badge.clone().add(new V(0,0,1.8)), 6.7, 6.7, 2.5);
  h.bead(gold, badge.clone().add(new V(0,0,4)), 2.7, 3.9, 1);
  for (const s of [-1, 1]) {
    for (let k = 0; k < 3; k++) {
      h.cord(gold, 1.5, t => hat(.25 + s * (.085 + (.27 - .06 * k) * t),
        .65 + .13 * t * t - .09 * k, 1.025), 15);
    }
    h.bead(shell, new V(64 * s, 1356, 50), 4);
  }
}

function nurse(h: Millinery) {
  // The fan folds back into a rounded cap over the hair.
  h.panel(shell, 66, 24, (u,v) => {
    const a = tau * u;
    const b = PI * .5 * v;
    return new V(73 * cos(b) * sin(a), 1484 + 54 * sin(b), 46 + 82 * cos(b) * cos(a));
  });
  const fan = (u: number, v: number) => {
    const a = (u - .5) * 2.73;
    return new V((75 + 18 * v) * sin(a), 1482 + v * (64 - 14 * a * a) - 9 * a * a,
      43 + (88 - 19 * v) * cos(a));
  };
  h.panel(shell, 82, 12, fan);
  h.cord(shell, 1.7, t => fan(t, 1), 82);
  for (const [v,r] of [[.83, 2.7],[.73,.9]]) h.cord('#ce2443', r, t => fan(t, v), 82);
  const heart = new V(0, 1508, 125);
  h.panel('#ce2443', 64, 8, (u,v) => {
    const t = tau * u;
    const y = v * (13 * cos(t) - 5 * cos(2*t) - 2 * cos(3*t) - cos(4*t)) * .82;
    return heart.clone().add(new V(v * 13 * sin(t) ** 3, y, 1.5 - .3 * y - v));
  });
}

function glasses(h: Millinery) {
  for (const s of [-1, 1]) {
    const frame = (u: number, v = 1) => {
      const a = tau * u;
      const c = cos(a), d = sin(a);
      const x = 33.6 + v * 24.6 * Math.sign(c) * pow(abs(c), .77);
      const y = 1394.6 + v * 15.2 * Math.sign(d) * pow(abs(d), .78) + .078 * (x - 33);
      return new V(s * x, y, 135.8 - .0027 * x * x + .065 * (y - 1395));
    };
    h.cord('#311d24', 1.35, t => frame(t), 64, true);
    h.cord('#311d24', 1.68, t => frame(t * .5), 32);
    h.panel('lens', 64, 7, frame);
    const arm = new THREE.CatmullRomCurve3([
      frame(.037), new V(63*s,1401,124), new V(68*s,1401,88), new V(66*s,1394,48), new V(65*s,1388,40),
    ]);
    h.cord('#311d24', 1.5, t => arm.getPoint(t), 34);
    h.cord(gold, 1.8, t => arm.getPoint(.14 + .19 * t), 10);
    h.bead('lens', new V(9 * s,1392,131), 1.5, 4.6, 5);
  }
  h.cord('#311d24', 1.55, t => new V((t - .5) * 19, 1399 + 3.2 * sin(PI*t), 136 + 1.2 * sin(PI*t)), 24);
}

function frenchMaid(h: Millinery) {
  const rose = '#e5a1b8';
  const trim = '#c27992';
  // A pleated linen cap gathered at the crown, hemmed in rose satin.
  const edge = (u: number, v: number) => {
    const a = tau * u - PI;
    const angle = v * 1.17;
    const frill = cos(25 * a) * (1.3 + 1.8 * v);
    const radius = (69 + frill) * sin(angle);
    return new V(radius * sin(a), 1500 + 53 * cos(angle) + v * frill - 21 * v * sin(a) ** 2, 16 + 1.17 * radius * cos(a));
  };
  h.panel(shell, 200, 16, edge);

  h.cord(rose, 4.3, t => edge(t, .86), 140, true);
  h.cord(trim, 1.45, t => edge(t, .96), 140, true);
  for (let i = 0; i < 38; i++) {
    h.cord(shell, 1.5, t => edge((i + t) / 38, 1 + .19 * sin(PI * t)), 12);
    h.cord(shell, .8, t => edge((i + t) / 38, 1 + .096 * sin(PI * t)), 10);
    h.bead(shell, edge(i / 38, .96), 2.5);
  }
  const center = new V(0, 1524, 91);
  for (const s of [-1, 1]) {
    h.panel(rose, 32, 12, (u, v) => {
      const k = sin(PI * u);
      return center.clone().add(new V(s * (4 + 27 * k), 6 * k + (v - .5) * (10 + 16 * k), 7 * sin(tau * u) + 1.7 * cos(4 * PI * v)));
    });
    h.panel(rose, 14, 4, (u, v) => center.clone().add(new V(
      s * (23 * u + 11 * (v - .5)), -16 * u + abs(v - .5) * 6 * u, -5 + 8 * u + 2 * sin(tau * u))));
  }
  h.bead(trim, center, 7, 8, 7);
  h.bead(shell, center.clone().add(new V(0, 0, 6)), 4.2);
}

function cheer(h: Millinery) {
  const red = '#d61135';
  const center = new V(0, 1528, -31);
  // Two satin loops wrapped around the base of the ponytail, with a
  // contrasting stripe woven into each edge and split ribbon ends.
  for (const s of [-1, 1]) {
    const loop = (u: number, v: number) => {
      const f = sin(PI * u), w = 2 * v - 1;
      return center.clone().add(new V(s * (5 + (80 - 4 * w * w) * f),
        24 * f + w * (10 + 23 * f), 19 * sin(tau * u) + (5 - 3 * f) * cos(2 * PI * w) + 7 * w));
    };
    const tail = (u: number, v: number) => {
      const w = 2 * v - 1;
      return center.clone().add(new V(s * (8 + (59 + 11 * w) * u + 10 * w),
        (17 * w - 46 - 14 * abs(w)) * u, -7 - 3 * w + 7 * sin(tau * u) + 3 * cos(PI * w)));
    };
    for (const surface of [loop, tail]) {
      const edge = (start: number, end: number, color: string) =>
        h.panel(color, 48, Math.ceil(32 * (end - start)), (u,v) => surface(u, start + v * (end - start)));
      edge(0, .06, red);
      edge(.06, .15, shell);
      edge(.15, .85, red);
      edge(.85, .94, shell);
      edge(.94, 1, red);
    }
  }
  h.bead(red, center, 16, 19, 18);
  h.bead(shell, center.clone().add(new V(0, 0, 14)), 9, 10, 6);
}

function devil(h: Millinery) {
  const ruby = '#b30b29';
  for (const s of [-1, 1]) {
    // Sweep tapered, fluted horns through a curve that turns towards the
    // forehead. Each raised gold ring follows the local horn cross section.
    const path = new THREE.CatmullRomCurve3([
      new V(s * 46, 1472, 60), new V(s * 79, 1506, 46), new V(s * 92, 1540, 41),
      new V(s * 88, 1572, 55), new V(s * 73, 1597, 79),
    ]);
    const axis = new V(0, 0, 1);
    const horn = (u: number, t: number) => {
      const tangent = path.getTangentAt(t);
      const side = new V().crossVectors(axis, tangent).normalize();
      const up = new V().crossVectors(tangent, side);
      const a = tau * u;
      const radius = 27 * (1 - t) ** .86 * (1 + .038 * cos(8 * a + 7 * t) + .027 * sin(25 * PI * t));
      return path.getPointAt(t).addScaledVector(side, radius * sin(a)).addScaledVector(up, radius * cos(a));
    };
    h.panel(lacquer, 48, 36, (u, v) => horn(u, .32 * v));
    h.panel(ruby, 48, 52, (u, v) => horn(u, .32 + .68 * v));
    for (const t of [.24, .32]) h.cord(gold, 1.6, u => horn(u, t), 48, true);
    const ear = new V(64 * s, 1357, 52);
    h.bead(gold, ear, 3);
    h.cord(gold, .8, u => ear.clone().add(new V(0, -14 * u, 2 * u)), 6);
    h.bead(garnet, ear.clone().add(new V(0, -16, 2)), 5, 8, 4);
  }
}

function police(h: Millinery) {
  // Stiff band, slightly overhanging cloth crown and a polished curved peak.
  const cap = '#142341';
  const brim = (a: number, v: number, r = 0) =>
    new V((82 + r) * sin(a), 1452 + 9 * cos(a) + 21 * v, 39 + (98 + r) * cos(a));
  const crown = (a: number, v: number) => {
    const roll = -4 * sin(PI * v) + 2 * sin(PI * v * .9);
    return brim(a, 1).add(new V((23 * v + roll) * sin(a), (55 + 15 * cos(a)) * v,
      5 * v + (17 * v + roll) * cos(a)));
  };
  h.panel(black, 96, 4, (u,v) => brim(tau * u,v));
  h.panel(cap, 96, 14, (u,v) => crown(tau * u, v));
  h.panel(cap, 96, 20, (u,v) => new V(0, 1532, 44).lerp(crown(tau * u, 1), v)
    .add(new V(0, 6 * sin(PI * v), 0)));
  h.cord(cap, 2.6, u => crown(tau * u, 1), 96, true);
  h.cord(gold, 1, u => brim(tau * u, 1), 80, true);
  const visor = (u: number, v: number) => {
    const a = 2.82 * (u - .5), f = sin(PI * u);
    return brim(a, .04).add(new V(12 * v * sin(a) * f, -v * f * (15 + 9 * sin(a) ** 2), 52 * v * f));
  };
  h.panel(lacquer, 72, 14, visor);
  h.cord(lacquer, 2, u => visor(u, 1), 72);
  for (const v of [.64, .83]) h.cord(gold, 1.8, u => brim(2.8 * (u - .5), v - .4 * sin(PI * u), 3), 66);
  for (const s of [-1, 1]) h.bead(gold, brim(1.4 * s, .72, 3), 5, 6, 6);

  // Double-rimmed enamel shield with a raised star.
  const badge = (x: number, y: number, z: number) => new V(x, 1512 + y, 148 + y * .33 + z);
  const edge = new THREE.CatmullRomCurve3([
    [0, 24], [12, 20], [21, 17], [19, -6], [14, -14], [0, -24], [-14, -14], [-19, -6], [-21, 17], [-12, 20],
  ].map(([x,y]) => badge(x,y,1)), true);
  const face = (u: number, v: number) => badge(0, 0, 5).lerp(edge.getPoint(u), v);
  h.panel(gold, 60, 1, (u, v) => face(u, 1).add(new V(0, 0, -6 * v)));
  h.panel(cap, 60, 8, face);
  h.cord(gold, 2.4, u => face(u, 1), 60, true);
  h.cord(gold, .7, u => face(u, .84), 60, true);
  const star = Array.from({ length: 10 }, (_, i) => {
    const a = i * PI / 5, r = i % 2 ? 6.3 : 15;
    return badge(r * sin(a), 1 + r * cos(a), 4);
  });
  star.forEach((p, i) => h.panel(gold, 1, 1, (u,v) => badge(0, 1, 10)
    .lerp(p.clone().lerp(star[(i + 1) % 10], u), v)));
}

function yoga(h: Millinery) {
  // Ribbed silk scrunchie around the base of the high ponytail.
  h.panel('#937da8', 120, 24, (u, v) => {
    const a = tau * u, r = 26 + 6 * cos(tau * v) + 2 * cos(16 * a), t = 7 * sin(tau * v) + 3 * sin(16 * a);
    return new V(r * cos(a), 1483 + r * sin(a) + .13 * t, -66 + .13 * r * sin(a) - t);
  });
}

const styles = new Map<string, (h: Millinery) => void>([
  ['cheer', cheer], ['devil', devil], ['police', police],
  ['french-maid', frenchMaid], ['yoga', yoga],
  ['queen', tiara], ['feline', feline], ['attendant', attendant],
  ['nurse', nurse], ['maid', maid], ['secretary', glasses],
]);

export function prepareWardrobeHeadwear(root: THREE.Object3D): (style?: string) => void {
  const hair = root.getObjectByName('StudioFemale_Hair') as THREE.SkinnedMesh | undefined;
  if (!hair?.isSkinnedMesh) return () => { };
  const { bones, boneInverses } = hair.skeleton;
  const joint = bones.findIndex(b => b.name.endsWith('Head'));
  if (joint < 0) return () => { };
  const bind = boneInverses[joint].clone().multiply(hair.bindMatrix).scale(new V(.001, .001, .001));
  const cache = new Map<string, THREE.Group>();
  const original = hair.geometry;
  const updos = new Map<string, THREE.BufferGeometry>();
  let active: THREE.Group | undefined;
  return (style = '') => {
    if (active) active.visible = false;
    const groom = style === 'police' || style === 'devil' ? 'low-bun' : style;
    if (groom === 'low-bun' || groom === 'french-maid' || groom === 'yoga' || groom === 'cheer') {
      if (!updos.has(groom)) updos.set(groom, gatheredHair(hair, groom));
      hair.geometry = updos.get(groom)!;
    } else hair.geometry = original;
    active = cache.get(style);
    if (!active) {
      const make = styles.get(style);
      if (!make) return;
      const h = new Millinery();
      make(h);
      active = h.build();
      active.name = 'Headwear_' + style;
      active.matrixAutoUpdate = false;
      active.matrix.copy(bind);
      bones[joint].add(active);
      cache.set(style, active);
    }
    active.visible = true;
  };
}
