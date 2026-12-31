import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MotionGroup } from '../config/presets';

const matHeight = 0.006;

function yogaMat() {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#547571';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(30, 52, 51, .12)';
  for (let i = 0; i < canvas.width; i += 4) ctx.fillRect(i, 0, 1.5, canvas.height);
  ctx.strokeStyle = '#a5beb3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(23, 23, 2002, 722, 18);
  ctx.stroke();
  // Alignment marks and a subtle mirrored leaf motif at each end.
  ctx.translate(1024, 384);
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.scale(sign, 1);
    ctx.beginPath();
    ctx.moveTo(38, 0);
    ctx.lineTo(767, 0);
    ctx.moveTo(638, -75);
    ctx.lineTo(638, 75);
    ctx.stroke();
    ctx.translate(866, 0);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(Math.PI / 4);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(40, 35, 81, 0);
      ctx.quadraticCurveTo(40, -35, 0, 0);
      ctx.stroke();
    }
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const geo = new RoundedBoxGeometry(1.92, 0.72, 0.06, 5, 0.028);
  geo.scale(1, 1, matHeight / 0.06);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.94 }));
  mat.position.y = matHeight / 2;
  mat.receiveShadow = true;
  mat.name = 'YogaMat';
  return mat;
}

function dancePole() {
  const pole = new THREE.Group();
  pole.name = 'DancePole';
  const steel = new THREE.MeshStandardMaterial({
    color: '#e2e6eb', metalness: 0.94, roughness: 0.19, envMapIntensity: 2.1,
  });
  const gunmetal = new THREE.MeshStandardMaterial({ color: '#41474f', roughness: 0.32, metalness: 0.7 });
  function cylinder(radius: number, height: number, base: number, material = steel) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 64), material);
    mesh.position.y = base + height / 2;
    mesh.castShadow = mesh.receiveShadow = true;
    pole.add(mesh);
    return mesh;
  }
  // The grip solver targets the centre line of a standard 45 mm pole.
  cylinder(0.0225, 3.6, 0);
  cylinder(0.098, 0.006, 0, gunmetal);
  cylinder(0.096, 0.007, 0.006);
  cylinder(0.039, 0.016, 0.013);
  cylinder(0.03, 0.005, 0.029, gunmetal);
  for (let i = 0; i < 6; i++) {
    const az = Math.PI * i / 3;
    const screw = cylinder(0.004, 0.001, 0.013, gunmetal);
    screw.position.x = 0.076 * Math.cos(az);
    screw.position.z = 0.076 * Math.sin(az);
  }
  return pole;
}

export function prepareStudioProps(scene: THREE.Scene) {
  let mat: ReturnType<typeof yogaMat> | undefined;
  let pole: THREE.Group | undefined;
  return {
    select(group: MotionGroup) {
      if (group === 'yoga' && !mat) scene.add(mat = yogaMat());
      if (group === 'pole' && !pole) scene.add(pole = dancePole());
      if (mat) mat.visible = group === 'yoga';
      if (pole) pole.visible = group === 'pole';
    },
    get floorHeight() { return mat?.visible ? matHeight : 0; },
    dispose() {
      const materials = new Set<THREE.Material>();
      for (const prop of [mat, pole]) {
        prop?.traverse(child => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            materials.add(child.material);
          }
        });
        prop?.removeFromParent();
      }
      mat?.material.map?.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
