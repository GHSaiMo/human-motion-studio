import type { ExerciseId } from '../engine/fitness';

export type ClothDrapeType =
  | 'none'
  | 'pleated_skirt'
  | 'dress_skirt'
  | 'wrap_skirt'
  | 'trench_cape'
  | 'waist_sash'
  | 'coat_tails';

export interface HosieryPreset {
  id: string;
  label: string;
  subtitle: string;
  /** Nylon optical density (0 = no nylon layer, 0.42 = 15D sheer, 1.55 = 55D velvet) */
  denier: number;
  color: string;
  sheen: number;
  /** 0 = plain, 1 = sheer diamond micro-net, 2 = ribbed knee socks, 3 = striped sports socks */
  pattern: 0 | 1 | 2 | 3;
}

export interface AppearancePreset {
  id: string;
  adult?: true;
  label: string;
  subtitle: string;
  /** Relative URL under public/assets/characters/ — drop your own rigged .glb here */
  modelUrl: string;
  /** Overall body scale multiplier (x = width, y = height, z = depth) */
  bodyScale: [number, number, number];
  /** Skin tint multiplier applied gracefully over base texture */
  skinTint: string;
  /** Subsurface scattering warm glow intensity (0..1) */
  skinSubsurface: number;
  /** Skin roughness adjustment (0.28..0.68) */
  skinRoughness: number;
  /** Optional headwear / hair color tint (null preserves original texture) */
  hairTint: string | null;
  /** Toggle modular headwear / beard meshes when present */
  showHeadwear: boolean;
  showBeard: boolean;
  /** Subtle expression morph defaults (0..1) */
  smileWeight: number;
}

export interface OutfitPreset {
  id: string;
  label: string;
  subtitle: string;
  /** Fitted panels replace the separate top. Dresses retain their lining. */
  bodysuit?: 'lace' | 'bunny' | 'slip' | 'queen' | 'feline' | 'agent' | 'french-maid' | 'yoga' | 'cheer' | 'devil' | 'police';
  dressCut?: 'slip' | 'queen' | 'maid' | 'attendant' | 'nurse' | 'secretary'
    | 'french-maid' | 'cheer' | 'police' | 'blazer';
  /** Additional clearance in metres for hats and ears in the preset camera views. */
  headroom?: number;
  footwear: 'pumps' | 'mary-janes' | 'tall-boots' | 'ankle-boots' | 'sneakers';
  /** Base garment palette applied to rig's Top / Bottom / Footwear materials */
  topColor: string;
  bottomColor: string;
  footwearColor: string;
  /** Whether footwear mesh is shown by default for this outfit */
  showFootwear: boolean;
  /** Default hosiery preset id paired with this outfit */
  hosieryId: string;
  /** Base garment fabric finish */
  fabricRoughness: number;
  fabricMetalness: number;
  fabricSheen: number;
  fabricSheenColor: string;
  /** Dynamic real-time WASM XPBD cloth garment layer */
  drapeType: ClothDrapeType;
  drapeColor: string;
  drapeAccentColor: string;
  drapeStripeColor?: string;
  showTwinStripes?: boolean;
  pleatCut?: 'uniform';
  drapeRoughness: number;
  drapeSheen: number;
  /** Default cloth physics parameters tuned for this garment */
  physics: {
    stiffness: number; // 0 (silk) .. 1 (heavy wool serge)
    damping: number; // 0 .. 1
    wind: number; // 0 .. 1
  };
}

export const MOTION_GROUPS = { basic: '基础', fitness: '健身', yoga: '瑜伽', pole: '钢管舞' } as const;
export type MotionGroup = keyof typeof MOTION_GROUPS;

export type MotionPreset = {
  group: MotionGroup;
  label: string;
  subtitle: string;
  defaultSpeed: number;
  lockHorizontalRoot: boolean;
  defaultSway: number;
  /** Extra framing clearance for movements above the head, in metres. */
  headroom?: number;
  /** Bounds of the complete motion in the full-body camera. */
  framing?: { halfWidth: number; distance: number; centerX?: number };
} & (
  | { kind: 'basic'; id: 'walk' | 'run' | 'idle' | 'dance' }
  | { kind: 'clip'; id: string; sourceUrl: string; clipName: string }
  | { kind: 'procedural'; id: 'squat' | ExerciseId }
);

export type CameraTrackMode = 'orbit' | 'follow' | 'turntable';

export interface CameraViewPreset {
  id: string;
  label: string;
  azimuthDeg: number;
  elevationDeg: number;
}

export interface CameraFramingPreset {
  id: string;
  label: string;
  targetY: number;
  distance: number;
  fov: number;
}

/**
 * 0. HOSIERY / SHEER NYLON STOCKING PRESETS (Custom GLSL Fresnel Optical Attenuation)
 */
export const HOSIERY_PRESETS: readonly HosieryPreset[] = [
  {
    id: 'sheer-20d',
    label: '20D 烟黑',
    subtitle: '轻薄的烟黑色丝袜，隐约透出肤色。',
    denier: 0.56,
    color: '#17191f',
    sheen: 0.54,
    pattern: 0,
  },
  {
    id: 'sheer-15d',
    label: '15D 透黑',
    subtitle: '超薄黑丝，侧光下有细腻的丝光。',
    denier: 0.38,
    color: '#14151a',
    sheen: 0.62,
    pattern: 0,
  },
  {
    id: 'velvet-55d',
    label: '55D 丝绒',
    subtitle: '半透的深黑色丝袜，带有丝绒般的哑光质感。',
    denier: 1.48,
    color: '#131418',
    sheen: 0.32,
    pattern: 0,
  },
  {
    id: 'espresso-30d',
    label: '30D 咖色',
    subtitle: '深咖色丝袜，带有柔和的缎面光泽。',
    denier: 0.78,
    color: '#2d1e19',
    sheen: 0.5,
    pattern: 0,
  },
  {
    id: 'diamond-net',
    label: '菱格网袜',
    subtitle: '烟黑色薄袜上织有细密的菱形网纹。',
    denier: 0.66,
    color: '#15161b',
    sheen: 0.44,
    pattern: 1,
  },
  {
    id: 'navy-socks',
    label: '藏蓝及膝袜',
    subtitle: '哑光藏蓝棉袜，罗纹袜口贴合膝下。',
    denier: 0,
    color: '#273049',
    sheen: 0.30,
    pattern: 2,
  },
  {
    id: 'sport-socks',
    label: '条纹运动袜',
    subtitle: '白色罗纹运动袜，袜口配红色和藏蓝色条纹。',
    denier: 0,
    color: '#faf9f7',
    sheen: .25,
    pattern: 3,
  },
  {
    id: 'bare-0d',
    label: '不穿袜',
    subtitle: '露出自然肤色。',
    denier: 0.0,
    color: '#15161b',
    sheen: 0.0,
    pattern: 0,
  },
];

/**
 * 1. APPEARANCE PRESETS
 *
 * Default character (`studio-muse.glb`) is built clean-room from CC0 MakeHuman / MPFB2
 * with Mixamo 52-bone rigging and separate `Skin_Upper`, `Skin_Legs`, `Outfit_Top`,
 * `Under_Shorts`, `Hair_Studio`, `Eye_Iris`, and `Outfit_Footwear` slots.
 */
export const APPEARANCE_PRESETS: readonly AppearancePreset[] = [
  {
    id: 'studio-muse',
    adult: true,
    label: '缪斯',
    subtitle: '肩颈放松，台步轻稳。',
    modelUrl: './assets/characters/studio-muse.glb',
    bodyScale: [1.0, 1.0, 1.0],
    skinTint: '#fffaf7',
    skinSubsurface: 0.42,
    skinRoughness: 0.46,
    hairTint: null,
    showHeadwear: true,
    showBeard: false,
    smileWeight: 0.0,
  },
];

/**
 * 2. OUTFIT & REAL-TIME WASM CLOTH PRESETS
 */
type DressCut = NonNullable<OutfitPreset['dressCut']>;

// Keep each dress's lining, cloth, blouse and matching accessories on a
// single cut identifier, including when it is selected mid-animation.
function dress(cut: DressCut, label: string, subtitle: string, options: {
  color: string; accent: string; hosieryId: string; shoe?: string; blouse?: string;
  footwear?: OutfitPreset['footwear']; roughness: number; sheen: number; headroom?: number; physics: OutfitPreset['physics'];
}): OutfitPreset {
  return {
    id: cut, label, subtitle, dressCut: cut, drapeType: 'dress_skirt',
    bodysuit: cut === 'slip' || cut === 'queen' || cut === 'french-maid' || cut === 'cheer' || cut === 'police'
      ? cut : undefined,
    headroom: options.headroom, footwear: options.footwear ?? 'pumps', showFootwear: cut !== 'slip',
    topColor: options.blouse ?? options.color, bottomColor: options.color,
    footwearColor: options.shoe ?? '#17151b', hosieryId: options.hosieryId,
    fabricRoughness: options.roughness, fabricMetalness: .02,
    fabricSheen: options.sheen, fabricSheenColor: options.accent,
    drapeColor: options.color, drapeAccentColor: options.accent,
    drapeRoughness: options.roughness, drapeSheen: options.sheen, physics: options.physics,
  };
}

export const OUTFIT_PRESETS: readonly OutfitPreset[] = [
  {
    id: 'yoga', label: '瑜伽服', bodysuit: 'yoga', headroom: .06,
    subtitle: '雾紫色运动背心搭配高腰拼接瑜伽裤，束高马尾，默认赤足。',
    topColor: '#b198c5', bottomColor: '#574764', footwearColor: '#766284',
    footwear: 'mary-janes', showFootwear: false, hosieryId: 'bare-0d',
    fabricRoughness: .78, fabricMetalness: 0, fabricSheen: .13, fabricSheenColor: '#aa98c3',
    drapeType: 'none', drapeColor: '#584865', drapeAccentColor: '#9481a2', drapeRoughness: .76, drapeSheen: .15,
    physics: { stiffness: .75, damping: .4, wind: .1 },
  },
  {
    id: 'runway-noir',
    label: '黑色连体衣',
    bodysuit: 'lace',
    footwear: 'pumps',
    subtitle: '交叉挂颈蕾丝连体衣，搭配过膝袜和尖头高跟鞋。',
    topColor: '#16151a',
    bottomColor: '#17161d',
    footwearColor: '#17151b',
    showFootwear: true,
    hosieryId: 'sheer-20d',
    fabricRoughness: 0.64,
    fabricMetalness: 0.02,
    fabricSheen: 0.32,
    fabricSheenColor: '#423c46',
    drapeType: 'none',
    drapeColor: '#17161d',
    drapeAccentColor: '#282731',
    drapeRoughness: 0.65,
    drapeSheen: 0.3,
    physics: { stiffness: 0.6, damping: 0.4, wind: 0.1 },
  },
  {
    id: 'noir-pleats',
    label: '经典兔女郎',
    bodysuit: 'bunny',
    footwear: 'pumps',
    headroom: .20,
    subtitle: '黑缎兔耳与抹胸连体衣，配白色翻领、黑领结、袖扣、绒尾和菱格网袜。',
    topColor: '#17151c',
    bottomColor: '#17151c',
    footwearColor: '#17151b',
    showFootwear: true,
    hosieryId: 'diamond-net',
    fabricRoughness: 0.42,
    fabricMetalness: 0.02,
    fabricSheen: 0.4,
    fabricSheenColor: '#5c6270',
    drapeType: 'none',
    drapeColor: '#17151c',
    drapeAccentColor: '#48424f',
    drapeRoughness: 0.42,
    drapeSheen: 0.4,
    physics: { stiffness: 0.6, damping: 0.4, wind: 0.1 },
  },
  {
    id: 'navy-pleats',
    footwear: 'mary-janes',
    label: '日系水手服',
    subtitle: '白色短袖水手服配双线藏蓝领、红色领结、藏蓝百褶短裙和及膝袜。',
    topColor: '#faf9f5',
    bottomColor: '#1c2333',
    footwearColor: '#191a20',
    showFootwear: true,
    hosieryId: 'navy-socks',
    fabricRoughness: 0.8,
    fabricMetalness: 0.02,
    fabricSheen: 0.38,
    fabricSheenColor: '#f8f3eb',
    drapeType: 'pleated_skirt',
    drapeColor: '#192642',
    drapeAccentColor: '#3e5178',
    showTwinStripes: false,
    pleatCut: 'uniform',
    drapeRoughness: 0.88,
    drapeSheen: 0.30,
    physics: { stiffness: 0.82, damping: 0.43, wind: 0.12 },
  },
  dress('slip', '法式睡裙', '玫瑰粉缎面吊带睡裙，配酒红花边和蝴蝶结，默认赤足。', {
    color: '#e9aeb3', accent: '#ffc8ca', hosieryId: 'bare-0d', shoe: '#bf8388',
    roughness: .44, sheen: .38, physics: { stiffness: .37, damping: .36, wind: .12 },
  }),
  dress('queen', '女王', '红宝石冠冕与金线刺绣束身裙，配黑色长手套和酒红高跟鞋。', {
    color: '#620e2a', accent: '#bd5363', hosieryId: 'sheer-15d', shoe: '#4a0a21',
    headroom: .085, roughness: .67, sheen: .55, physics: { stiffness: .71, damping: .43, wind: .10 },
  }),
  dress('maid', '女仆', '黑白泡袖短裙，配荷叶边围裙、发箍和酒红蝴蝶结。', {
    color: '#191820', accent: '#6d6478', hosieryId: 'velvet-55d', headroom: .075,
    roughness: .77, sheen: .23, physics: { stiffness: .68, damping: .38, wind: .14 },
  }),
  {
    id: 'feline', label: '猫女', bodysuit: 'feline', headroom: .085,
    subtitle: '猫耳与弧形长尾，搭配午夜黑亮面连体衣、铃铛颈圈和长靴。',
    topColor: '#17141e', bottomColor: '#17141e', footwearColor: '#17141e',
    footwear: 'tall-boots', showFootwear: true, hosieryId: 'sheer-15d',
    fabricRoughness: .29, fabricMetalness: .08, fabricSheen: .36, fabricSheenColor: '#65577d',
    drapeType: 'none', drapeColor: '#17141e', drapeAccentColor: '#65577d', drapeRoughness: .36, drapeSheen: .32,
    physics: { stiffness: .72, damping: .4, wind: .1 },
  },
  dress('attendant', '空姐', '藏蓝修身制服裙，配斜戴金边礼帽、红色丝巾和金色翼章。', {
    color: '#172e53', accent: '#516792', hosieryId: 'espresso-30d', shoe: '#131d36', headroom: .085,
    roughness: .69, sheen: .21, physics: { stiffness: .87, damping: .51, wind: .06 },
  }),
  dress('nurse', '护士', '珍珠白收腰短裙，配红色滚边、心形护士帽和白色高跟鞋。', {
    color: '#fff7f4', accent: '#efe8e9', hosieryId: 'bare-0d', shoe: '#f5efea', headroom: .075,
    roughness: .73, sheen: .17, physics: { stiffness: .82, damping: .48, wind: .07 },
  }),
  dress('secretary', 'OL秘书', '收腰白衬衫配细领带、炭灰细条纹短裙和深色细框眼镜。', {
    color: '#30303b', blouse: '#faf8f6', accent: '#646581', hosieryId: 'sheer-20d',
    roughness: .78, sheen: .19, physics: { stiffness: .88, damping: .52, wind: .05 },
  }),
  {
    id: 'agent', label: '女特工', bodysuit: 'agent',
    subtitle: '石墨黑拼接连身战术服，配斜肩背带、金属搭扣和腿包。',
    topColor: '#282a31', bottomColor: '#17181e', footwearColor: '#151619',
    footwear: 'ankle-boots', showFootwear: true, hosieryId: 'bare-0d',
    fabricRoughness: .5, fabricMetalness: .09, fabricSheen: .25, fabricSheenColor: '#465056',
    drapeType: 'none', drapeColor: '#17181e', drapeAccentColor: '#465056', drapeRoughness: .55, drapeSheen: .3,
    physics: { stiffness: .78, damping: .44, wind: .1 },
  },
  dress('french-maid', '法式女仆', '午夜蓝束腰蓬裙，配蕾丝小帽、白围裙和藕粉缎带。', {
    color: '#202037', accent: '#796989', hosieryId: 'sheer-20d', shoe: '#1a182a', headroom: .11,
    roughness: .54, sheen: .32, physics: { stiffness: .71, damping: .42, wind: .11 },
  }),
  dress('cheer', '拉拉队员', '红白星纹短上衣、撞色百褶短裙与运动鞋，配高马尾和亮丝花球。', {
    color: '#ce1238', accent: '#fff7ef', hosieryId: 'sport-socks', footwear: 'sneakers', shoe: '#faf9f7',
    headroom: .09, roughness: .62, sheen: .22, physics: { stiffness: .78, damping: .42, wind: .14 },
  }),
  {
    id: 'devil', label: '小恶魔', bodysuit: 'devil', headroom: .125,
    subtitle: '黑红系带束身连体衣配弯角、蝠翼、尖心尾和菱格网袜。',
    topColor: '#a20d2b', bottomColor: '#190e19', footwearColor: '#790f26',
    footwear: 'pumps', showFootwear: true, hosieryId: 'diamond-net',
    fabricRoughness: .33, fabricMetalness: .08, fabricSheen: .36, fabricSheenColor: '#ed2044',
    drapeType: 'none', drapeColor: '#190e19', drapeAccentColor: '#bb1538', drapeRoughness: .38, drapeSheen: .3,
    physics: { stiffness: .72, damping: .4, wind: .1 },
  },
  dress('police', '女警', '藏蓝翻领短制服与包臀短裙，配大檐帽、金色盾徽、肩章和黑色高筒靴。', {
    color: '#192844', accent: '#435579', blouse: '#294771', hosieryId: 'sheer-15d',
    footwear: 'tall-boots', shoe: '#10111a', headroom: .085,
    roughness: .64, sheen: .18, physics: { stiffness: .88, damping: .5, wind: .075 },
  }),
  dress('blazer', '西装外套＋吊带', '象牙白翻领西装敞开穿，内搭黑色蕾丝吊带和修身短裙。', {
    color: '#171922', blouse: '#eee8de', accent: '#595868', hosieryId: 'sheer-15d',
    roughness: .73, sheen: .18, physics: { stiffness: .86, damping: .52, wind: .06 },
  }),
];

/**
 * 3. PRESET MOTIONS
 */
function exercise(
  id: ExerciseId, label: string, subtitle: string, headroom = 0,
  group: MotionGroup = 'fitness', framing?: MotionPreset['framing'],
): MotionPreset {
  return {
    id, group, label, subtitle, headroom, framing, kind: 'procedural',
    defaultSpeed: 1, defaultSway: 0.35, lockHorizontalRoot: true,
  };
}

export const MOTION_PRESETS: readonly MotionPreset[] = [
  {
    id: 'walk',
    label: '台步',
    subtitle: '放松肩颈，双脚沿中线交替迈步。',
    group: 'basic',
    kind: 'basic',
    defaultSpeed: 1.0,
    lockHorizontalRoot: true,
    defaultSway: 0.45,
  },
  {
    id: 'run',
    label: '跑步',
    subtitle: '加快步频，双臂随步伐前后摆动。',
    group: 'basic',
    kind: 'basic',
    defaultSpeed: 1.0,
    lockHorizontalRoot: true,
    defaultSway: 0.35,
  },
  {
    id: 'idle',
    label: '站立',
    subtitle: '自然站立，观察身形和面料光泽。',
    group: 'basic',
    kind: 'basic',
    defaultSpeed: 1.0,
    lockHorizontalRoot: true,
    defaultSway: 0.25,
  },
  {
    id: 'dance',
    label: '舞蹈',
    subtitle: '随八拍左右并步，交替点地、展臂和转胯。',
    group: 'basic',
    kind: 'basic',
    headroom: .08,
    framing: { halfWidth: 1.06, distance: 4.5 },
    defaultSpeed: 1.0,
    lockHorizontalRoot: true,
    defaultSway: 0.5,
  },
  exercise('jumping-jack', '开合跳', '双脚跳开时双臂上举，收腿时落臂，屈膝缓冲。', 0.32),
  exercise('high-knees', '高抬腿', '左右交替提膝至髋部附近，配合对侧手臂前摆。'),
  exercise('butt-kicks', '后踢腿', '原地交替屈膝，脚跟向臀部回勾，双臂自然摆动。'),
  exercise('straight-punch', '交替直拳', '双脚前后错开，转髋送肩，左右交替出拳并收回。'),
  {
    id: 'squat',
    label: '深蹲',
    subtitle: '屈膝下蹲，再伸腿起身，循环往复。',
    group: 'fitness',
    kind: 'procedural',
    defaultSpeed: 1.0,
    lockHorizontalRoot: true,
    defaultSway: 0.15,
  },
  exercise('reverse-lunge', '后撤弓步', '单脚后撤，双膝弯曲下沉，回到站姿后换腿。'),
  exercise('lateral-lunge', '侧弓步', '双脚宽站，屈膝向一侧坐髋，左右交替转移重心。'),
  exercise('side-bend', '站姿侧屈', '一臂向上延伸，上身向对侧弯曲，回正后换边。', 0.39),
  exercise('yoga-tree', '树式', '重心移到一脚，另一脚贴近小腿内侧，双臂舒展上举，回正后换边。', 0.39, 'yoga'),
  exercise('yoga-chair', '幻椅式', '屈膝向后坐髋，双臂顺着背部向前上方延伸，停留后起身。', 0.29, 'yoga'),
  exercise('yoga-warrior', '战士二式', '宽步展开双臂，屈前膝、伸后腿，目光看向前手指尖。', 0.12, 'yoga', { halfWidth: 1.04, distance: 4.94 }),
  exercise('yoga-triangle', '三角式', '两腿伸展，上身向一侧倾斜，双臂上下展开，回正后换边。', 0.26, 'yoga', { halfWidth: 0.96, distance: 5.14 }),
  exercise('pole-walk', '绕杆步', '单手高握，沿圆弧交替迈步，外侧手臂随步伐舒展。', 0.18, 'pole', { halfWidth: 1.39, distance: 4.98 }),
  exercise('pole-fan', '扶杆侧展', '单手扶杆，外侧腿向侧方划弧伸展，脚尖落回原位。', 0.16, 'pole', { halfWidth: 1.02, distance: 4.72, centerX: -0.46 }),
  exercise('pole-chair', '椅式旋转', '双手上下握杆，屈膝收腿绕杆旋转一周，缓缓落地。', 0.15, 'pole', { halfWidth: 0.76, distance: 4.86 }),
  exercise('pole-swan', '飞燕旋转', '双手握杆借力，一腿向后延伸，另一腿屈膝，旋转后落地。', 0.2, 'pole', { halfWidth: 1.46, distance: 5.07 }),
];

export const CAMERA_VIEW_PRESETS: readonly CameraViewPreset[] = [
  { id: 'front', label: '正面', azimuthDeg: 0, elevationDeg: 8 },
  { id: 'three_quarter', label: '斜侧', azimuthDeg: 28, elevationDeg: 10 },
  { id: 'side', label: '侧面', azimuthDeg: 86, elevationDeg: 8 },
  { id: 'back', label: '背面', azimuthDeg: 180, elevationDeg: 10 },
];

export const CAMERA_FRAMING_PRESETS: readonly CameraFramingPreset[] = [
  { id: 'full', label: '全身', targetY: 0.88, distance: 3.05, fov: 35 },
  { id: 'lower', label: '裙摆与腿部', targetY: 0.58, distance: 1.92, fov: 34 },
  { id: 'upper', label: '上半身', targetY: 1.3, distance: 1.72, fov: 34 },
  { id: 'portrait', label: '面部特写', targetY: 1.54, distance: 1.05, fov: 30 },
  { id: 'footwear', label: '足部特写', targetY: 0.22, distance: 1.45, fov: 34 },
];
