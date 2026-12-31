import * as THREE from 'three';
import { blazerHem, frenchApron } from './gownEmbroidery';
import type { OutfitPreset } from '../config/presets';
import type { BodySurface } from './bodySurface';
import type { BuiltClothGarment } from './garmentBuilder';
import type { CanonicalBone } from './retarget';

type Cut = NonNullable<OutfitPreset['dressCut']>;
const { smoothstep, lerp } = THREE.MathUtils;
const tau = Math.PI * 2;

// Length measured at centre front. The back panel extends over the seat,
// with additional sweep for the court dress. Flare is added *after* hip ease.
const cuts = {
  'french-maid': { length: .302, train: .048, flare: .078, folds: 16, ripple: .025 },
  cheer:     { length: .278, train: .040, flare: .053, folds: 20, ripple: .021 },
  police:    { length: .312, train: .032, flare: .001, folds: 0, ripple: 0 },
  blazer:    { length: .331, train: .028, flare: .002, folds: 0, ripple: 0 },
  slip:      { length: .330, train: .029, flare: .027, folds: 10, ripple: .014 },
  queen:     { length: .307, train: .080, flare: .046, folds: 12, ripple: .016 },
  maid:      { length: .302, train: .035, flare: .048, folds: 16, ripple: .020 },
  attendant: { length: .346, train: .024, flare: .004, folds: 0, ripple: 0 },
  nurse:     { length: .330, train: .030, flare: .010, folds: 0, ripple: 0 },
  secretary: { length: .332, train: .028, flare: .000, folds: 0, ripple: 0 },
};

// Make a single continuous closed panel. The UV seam is at centre back, so
// the front apron, belt clasp and embroidery stay intact across a long stride.
export function dressPanel(cut: Cut, hips: THREE.Vector3, scale: number, surface?: BodySurface) {
  const { length, train, flare, folds, ripple } = cuts[cut];
  const waist = hips.y + .074;
  const profile = surface?.measurePolarProfile(waist - .125, waist + .05, 12, 40, {
    fallbackCenter: hips, fallbackRadius: .146 * scale,
  });
  const rim = { cx: hips.x, cz: hips.z, r: .15 * scale };
  const rowVs = [0, .044, .09, .15, .23, .31, .40, .50, .60, .70, .80, .89, .945, 1];
  const maid = cut === 'maid' || cut === 'french-maid';
  const cheer = cut === 'cheer';
  const queen = cut === 'queen';
  return {
    cols: cheer ? 140 : maid ? 128 : folds ? 96 : 72,
    rows: rowVs.length, rowVs,
    wrapU: true, uvScaleU: 1, uvScaleV: 1, bone: 'Hips' as const,
    pinRows: 1,
    softPinRows: [.82, .52, .21, .083, .042, .025, .015, .011, .009, .007, .005, .004, .003],
    sampleWorld(u: number, v: number, _col: number, _row: number, out: THREE.Vector3) {
      const angle = (u - .5) * tau;
      const x = Math.sin(angle), z = Math.cos(angle);
      const back = smoothstep(-z, -.25, .92);
      const drop = v * length + train * back * v * v;
      const seat = smoothstep(drop, 0, .163);
      const spread = Math.pow(smoothstep(v, .09, 1), 1.35);
      const phase = folds * angle;
      const wave = cheer
        ? .80 * Math.cos(phase) + .20 * Math.sin(phase * 2)
        : Math.cos(phase + (queen || maid ? 0 : .5 * Math.sin(angle * 3) * v));
      // The centre of the maid skirt stays smooth under its white apron.
      const apron = maid ? smoothstep(z, .47, .77) * (1 - smoothstep(v, .69, .91)) : 0;
      const tuck = smoothstep(v, .11, .58) * (.32 + .68 * v);
      const gather = ripple * tuck * wave * (1 - .84 * apron);
      const ruffle = maid ? .008 * Math.cos(32 * angle) * smoothstep(v, .83, 1) : 0;
      const ease = flare * spread + gather + ruffle;
      // Round the corners of the ellipse to bridge the thighs like a woven
      // pencil skirt. Bring the centre back in slightly just below the seat.
      const taper = folds ? 0 : smoothstep(drop, .166, .332) * (cut === 'nurse' ? .012 : .023);
      const width = .156 + .043 * seat + ease - taper;
      const depth = .099 + .026 * seat + ease - .7 * taper + (queen ? .035 * back * spread : 0);
      const corner = 1 + .35 * x * x * z * z * seat;
      const dx = x * width * corner * scale;
      const yoke = smoothstep(drop, 0, .050) * (1 - smoothstep(drop, .084, .155));
      const dz = z * (depth * corner + .014 * yoke) * scale;
      const centre = hips.z + .019 * (1 - seat) + .012 * smoothstep(drop, .165, .32);
      const blend = smoothstep(drop, .024, .124);
      // Sample the visible blouse and body at the fitted waist only. Below
      // the yoke the cloth floats freely over the moving leg colliders.
      if (blend < 1 && profile) {
        const theta = Math.atan2(dx, dz) - Math.PI / profile.numAngles;
        profile.sample(waist - drop + .016, theta, rim);
        const addedDepth = .013 * yoke * z * z;
        // The waist is pinned to the pelvis while the skin and jacket hem
        // also follow the spine. Leave room for opposing turns during dance.
        const edge = cut === 'blazer' ? .007 : .004;
        const radius = (rim.r + edge + .006 * back + addedDepth) / Math.hypot(dx, dz);
        out.set(lerp(rim.cx + dx * radius, hips.x + dx, blend), waist - drop,
          lerp(rim.cz + dz * radius, centre + dz, blend));
      } else {
        out.set(hips.x + dx, waist - drop - ruffle * .45, centre + dz);
      }
    },
  };
}

const fromRest = new THREE.Matrix4(), toRest = new THREE.Matrix4();
const knee = new THREE.Vector3(), pivot = new THREE.Vector3(), target = new THREE.Vector3();

// When a skirt is put on mid-run, the leading thigh can already be almost
// horizontal. Swing only the soft targets on the front panel out over the
// knee, in the pelvis frame. The rest lengths and collision solver still
// determine the actual folds. The rigid belt and back panel are untouched.
export function liftDressFront(
  garment: BuiltClothGarment,
  bones: Map<CanonicalBone, THREE.Bone>,
  targets: Float32Array,
) {
  const hips = bones.get('Hips'), left = bones.get('LeftLeg'), right = bones.get('RightLeg');
  if (!hips || !left || !right) return;
  fromRest.multiplyMatrices(hips.matrixWorld, garment.bindAnchorInvMatrix);
  toRest.copy(fromRest).invert();
  pivot.setFromMatrixPosition(hips.matrixWorld).applyMatrix4(toRest);
  function angle(joint: THREE.Bone) {
    knee.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(toRest).sub(pivot);
    return THREE.MathUtils.clamp(Math.atan2(knee.z, -knee.y - .05) - .10, 0, 1.45);
  }
  const a = angle(left), b = angle(right);
  if (a + b < .01) return;
  const rest = garment.topology.positions;
  for (let i = 0; i < rest.length; i += 3) {
    const x = rest[i] - pivot.x, y = rest[i + 1] - pivot.y, z = rest[i + 2] - pivot.z;
    if (y >= 0 || z <= -.045) continue;
    const swing = Math.max(a * smoothstep(x, -.18, .07), b * smoothstep(-x, -.18, .07))
      * smoothstep(-y, 0, .112) * smoothstep(z, -.045, .102);
    const c = Math.cos(swing), s = Math.sin(swing);
    target.set(x, c * y + s * (z - .113), .113 + c * (z - .113) - s * y)
      .add(pivot).applyMatrix4(fromRest).toArray(targets, i);
  }
}

type Brush = CanvasRenderingContext2D;

// Draw the trimmings in the flat pattern. Units are fractions of the cut
// (1024 around, 384 down), with the front centre at x = 512.
function flower(c: Brush, x: number, y: number, r: number, ink: string) {
  c.save();
  c.translate(x, y);
  c.fillStyle = ink;
  for (let i = 0; i < 6; i++) {
    c.beginPath();
    c.ellipse(0, .66 * r, .24 * r, .47 * r, 0, 0, tau);
    c.fill();
    c.rotate(tau / 6);
  }
  c.restore();
}

function metal(c: Brush, x: number, y: number, w: number) {
  const g = c.createLinearGradient(x - w / 2, y, x + w / 2, y + w * .35);
  ['#995a22', '#f6bd60', '#fff4c1', '#cd8845', '#ffe29d', '#ae6b31'].forEach((tone, i) =>
    g.addColorStop(i / 5, tone));
  return g;
}

function belt(c: Brush, color: string, buckle: boolean) {
  c.fillStyle = '#10091f42';
  c.fillRect(0, 0, 1024, 38);
  c.fillStyle = color;
  c.fillRect(0, 0, 1024, 34);
  c.fillStyle = '#ffffff38';
  for (const y of [2, 30]) c.fillRect(0, y, 1024, 1);
  if (!buckle) return;
  c.lineWidth = 5;
  c.strokeStyle = metal(c, 512, 15, 66);
  c.beginPath();
  c.roundRect(486, 3, 52, 27, 4);
  c.moveTo(509, 17);
  c.lineTo(539, 17);
  c.stroke();
  for (const x of [416, 596]) {
    c.fillStyle = '#09071660';
    c.fillRect(x - 2, 0, 16, 37);
    c.fillStyle = color;
    c.fillRect(x, 0, 12, 36);
    c.fillStyle = '#ffffff36';
    c.fillRect(x, 0, 2, 36);
  }
}

function lace(c: Brush) {
  const ink = '#812740';
  // A tonal ribbon joins the bodice to the bias-cut skirt.
  c.fillStyle = '#8e37531c';
  c.fillRect(0, 0, 1024, 384);
  c.fillStyle = '#8e375354';
  c.fillRect(0, 0, 1024, 10);
  c.fillStyle = '#ffe5e3';
  c.fillRect(0, 2, 1024, 2);
  c.fillStyle = '#a24e644d';
  c.fillRect(0, 345, 1024, 39);
  c.fillStyle = ink;
  for (const y of [347, 373, 381]) c.fillRect(0, y, 1024, 2);
  for (let i = 0; i < 32; i++) {
    const x = 16 + 32 * i;
    c.strokeStyle = ink;
    c.lineWidth = 1.8;
    c.beginPath();
    c.arc(x, 348, 16, Math.PI, tau);
    c.arc(x, 364, 16, 0, Math.PI);
    c.stroke();
    flower(c, x, 355, 12, ink);
    flower(c, x + 16, 367, 5, ink);
    flower(c, x + 16, 346, 4, ink);
  }
}

function court(c: Brush) {
  // Fluted velvet over a brocade centre panel. The gold vines mirror each
  // other across the two opening seams, then repeat along the entire border.
  const gold = metal(c, 512, 170, 522);
  c.fillStyle = '#390d21';
  c.beginPath();
  c.moveTo(452, 0); c.lineTo(572, 0); c.lineTo(640, 384); c.lineTo(384, 384);
  c.closePath(); c.fill();
  c.save(); c.clip();
  // Tone-on-tone damask in the inner gore.
  for (let row = 0; row < 13; row++) {
    for (let col = -4; col <= 4; col++) {
      const x = 512 + 34 * col + (row % 2) * 17;
      flower(c, x, 20 + 28 * row, 10, '#ed928f24');
    }
  }
  c.restore();
  for (const side of [-1, 1]) {
    c.save();
    c.translate(512, 0); c.scale(side, 1); c.transform(1, 0, .177, 1, 60, 0);
    c.fillStyle = gold;
    c.fillRect(0, 0, 5, 384); c.fillRect(10, 0, 1.5, 384);
    for (let j = 0; j < 8; j++) {
      const y = 36 + 40 * j;
      c.strokeStyle = gold;
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(-2, y);
      c.bezierCurveTo(-32, y + 20, 2, y + 25, -24, y + 39);
      c.moveTo(-12, y + 19);
      c.quadraticCurveTo(-36, y + 16, -27, y + 3);
      c.quadraticCurveTo(-18, y + 7, -12, y + 19);
      c.stroke();
      flower(c, -22, y + 35, 10, '#dda55f');
    }
    c.restore();
  }
  belt(c, '#35091b', false);
  c.fillStyle = gold;
  for (const y of [0, 31, 348, 373, 380]) c.fillRect(0, y, 1024, 3);
  for (let x = 16; x < 1024; x += 32) {
    flower(c, x, 17, 11, '#fcd58d');
    flower(c, x, 362, 10, '#dfaa57');
  }
}

function apron(c: Brush) {
  // Scalloped cotton bib, eyelet hem and gathered white flounce.
  const bib = new Path2D('M404 0 Q395 108 370 204 Q357 316 512 316 Q667 316 654 204 Q629 108 620 0 Z');
  c.save();
  c.lineWidth = 32;
  c.strokeStyle = '#090715aa';
  c.shadowColor = '#050413';
  c.shadowBlur = 13;
  c.shadowOffsetY = 8;
  c.stroke(bib);
  c.restore();
  c.setLineDash([7, 3]);
  c.lineWidth = 24;
  c.strokeStyle = '#c5bcc3';
  c.stroke(bib);
  c.setLineDash([]);
  c.lineWidth = 15;
  c.strokeStyle = '#f6f5f7';
  c.stroke(bib);
  c.fillStyle = '#fffefd'; c.fill(bib);
  c.strokeStyle = '#d4ccd4'; c.lineWidth = 2; c.stroke(bib);
  belt(c, '#f6f4f2', false);
  c.fillStyle = '#faf9f9';
  c.fillRect(0, 350, 1024, 34);
  c.fillRect(0, 339, 1024, 5);
  for (let x = 8; x < 1024; x += 16) {
    flower(c, x, 367, 6, '#a59fa6');
  }
}

function cheerSkirt(c: Brush) {
  const navy = '#15284e', white = '#fffaf6';
  // White pleat insets, revealed as the red skirt fans out.
  for (let i = 0; i < 20; i++) {
    const x = (i + .5) * 1024 / 20;
    c.fillStyle = '#9c0c2d';
    c.beginPath(); c.moveTo(x - 1, 58); c.lineTo(x - 14, 384); c.lineTo(x + 13, 384); c.fill();
    c.fillStyle = white;
    c.beginPath(); c.moveTo(x, 102); c.lineTo(x - 11, 384); c.lineTo(x + 7, 384); c.fill();
  }
  c.fillStyle = navy;
  c.fillRect(0, 0, 1024, 54);
  c.fillRect(0, 334, 1024, 38);
  c.fillStyle = white;
  for (const y of [6, 38, 330, 353]) c.fillRect(0, y, 1024, 9);
  c.fillStyle = '#e71839';
  c.fillRect(0, 15, 1024, 23);
}

function uniform(c: Brush, cut: Cut) {
  if (cut === 'nurse') {
    const red = '#c92244';
    c.fillStyle = red;
    c.fillRect(0, 366, 1024, 7);
    c.fillRect(510, 0, 4, 384);
    for (const x of [329, 609]) {
      c.fillStyle = '#dfced1';
      c.beginPath(); c.roundRect(x, 107, 86, 94, 14); c.fill();
      c.fillStyle = '#fff';
      c.beginPath(); c.roundRect(x + 1, 107, 84, 89, 14); c.fill();
      c.fillStyle = red;
      c.fillRect(x, 107, 86, 8);
    }
    belt(c, red, false);
  } else if (cut === 'police') {
    for (const side of [-1, 1]) {
      c.save();
      c.translate(512, 0); c.scale(side, 1);
      c.fillStyle = '#0d172b'; c.fillRect(192, 0, 132, 384);
      c.fillStyle = '#b0854a'; c.fillRect(192, 0, 3, 384);
      c.strokeStyle = '#0a1325'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(102, 0); c.quadraticCurveTo(89, 170, 111, 384); c.stroke();
      c.fillStyle = '#0b1120';
      c.beginPath(); c.roundRect(88, 60, 86, 110, 9); c.fill();
      c.fillStyle = '#243656';
      c.beginPath(); c.moveTo(89, 59); c.lineTo(173, 59); c.lineTo(173, 83);
      c.lineTo(131, 97); c.lineTo(89, 83); c.fill();
      c.fillStyle = metal(c, 131, 82, 12);
      c.beginPath(); c.arc(131, 82, 6, 0, tau); c.fill();
      c.restore();
    }
    belt(c, '#090c14', true);
  } else if (cut === 'attendant') {
    // A diagonal overlap with piping and two polished rivets.
    c.fillStyle = '#080e2155';
    c.beginPath(); c.moveTo(563, 0); c.lineTo(667, 384);
    c.lineTo(800, 384); c.lineTo(800, 0); c.fill();
    c.strokeStyle = '#cd9d5d'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(562, 0); c.lineTo(666, 384); c.stroke();
    for (const y of [68, 119]) {
      const x = 541 + .27 * y;
      c.fillStyle = metal(c, x, y, 15);
      c.beginPath(); c.arc(x, y, 7, 0, tau); c.fill();
    }
    belt(c, '#0d1d36', true);
  } else {
    c.fillStyle = '#c0bac249';
    for (let x = 0; x < 1024; x += 12.8) c.fillRect(x, 0, 1, 384);
    belt(c, '#16131b', true);
  }
  c.fillStyle = '#100c181e';
  c.fillRect(0, 376, 1024, 2);
}

export function dressMap(cut: Cut, color: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const height = 384;
  canvas.width = 2048; canvas.height = height * 2;
  const c = canvas.getContext('2d')!;
  c.scale(2, 2);
  c.fillStyle = color;
  c.fillRect(0, 0, 1024, height);
  if (cut === 'cheer') cheerSkirt(c);
  else if (cut === 'french-maid') frenchApron(c);
  else if (cut === 'blazer') blazerHem(c);
  else if (cut === 'slip') lace(c);
  else if (cut === 'queen') court(c);
  else if (cut === 'maid') apron(c);
  else uniform(c, cut);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}
