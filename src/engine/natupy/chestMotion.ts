import type { Object3D } from 'three';
import type { PosePlayer } from '../posePlayer';
import { ThoraxDrive } from './drive';
import { SwayModel, type Coefficients } from './model';
import { ChestSurface } from './surface';

type Support = Coefficients['condition'];
export type ChestConfig = {
  mode: 'auto' | 'off' | Support;
  softness: number;
  damping: number;
};

const supportByOutfit: Record<string, Support> = {
  yoga: 'sports', cheer: 'sports', agent: 'sports',
  'noir-pleats': 'bikini', devil: 'bikini', feline: 'bikini',
  slip: 'none',
};

type Pair = { left: SwayModel; right: SwayModel };

// Load alongside the GLB. A missing profile should not break the other
// settings, the animation player or the separate skirt simulation.
export async function loadProfiles(adult: true) {
  const profiles = new Map<Support, Pair>();
  await Promise.all((['none', 'bra', 'bikini', 'sports'] as const).map(async support => {
    try {
      const response = await fetch(`./assets/natupy/400_${support}.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const coefficients: Coefficients = await response.json();
      if (coefficients.condition !== support) throw new Error('支撑参数不匹配');
      profiles.set(support, {
        left: new SwayModel(coefficients, 'L', adult),
        right: new SwayModel(coefficients, 'R', adult),
      });
    } catch (error) {
      console.warn(`无法加载 NatuPy 模型 (${support})`, error);
    }
  }));
  return profiles;
}

export class ChestMotion {
  private readonly drive: ThoraxDrive;
  private readonly surface = new ChestSurface();
  private readonly left: SwayModel['rest'] = {};
  private readonly right: SwayModel['rest'] = {};
  private pair?: Pair;
  private outfit = '';
  private support?: Support;
  private config: ChestConfig = { mode: 'auto', softness: 1, damping: 1 };

  constructor(player: PosePlayer, private readonly profiles: Map<Support, Pair>) {
    this.drive = new ThoraxDrive(player.bones, player.rest);
  }

  attach(root: Object3D, outfit: string) {
    this.surface.attach(root);
    this.outfit = outfit;
    this.configure(this.config);
  }

  get settings() {
    return { ...this.config, support: this.support, available: !!this.pair };
  }

  configure(config: Partial<ChestConfig>) {
    const next = { ...this.config, ...config };
    const mode = next.mode === 'auto' ? supportByOutfit[this.outfit] ?? 'bra' : next.mode;
    const support = mode === 'off' ? undefined : mode;
    const pair = support && this.profiles.get(support);
    if (pair) {
      pair.left.tune(next.softness, next.damping);
      pair.right.tune(next.softness, next.damping);
    }
    if (pair !== this.pair) {
      this.pair = pair;
      if (pair) this.surface.fit(pair.left.rest, pair.right.rest);
      this.reset();
    }
    this.support = support;
    this.config = next;
  }

  reset(blend = false) {
    this.drive.reset(this.pair?.left.rest.N3);
    // During a pose crossfade keep the visible deflection and let it settle.
    // A cut or an explicit replay must also clear the solver's memory.
    if (blend) return;
    this.pair?.left.reset();
    this.pair?.right.reset();
    this.surface.clear();
  }

  update(dt: number) {
    if (!this.pair || dt <= 0) return;
    const { drive, arm } = this.drive.sample(dt);
    this.pair.left.step(dt, drive, arm, this.left);
    this.pair.right.step(dt, drive, arm, this.right);
    this.surface.write(this.left, this.right, this.drive.rotation);
  }

  dispose() {
    this.surface.dispose();
  }
}
