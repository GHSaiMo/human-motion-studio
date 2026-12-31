import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  APPEARANCE_PRESETS,
  CAMERA_FRAMING_PRESETS,
  CAMERA_VIEW_PRESETS,
  HOSIERY_PRESETS,
  MOTION_PRESETS,
  OUTFIT_PRESETS,
  type AppearancePreset,
  type CameraTrackMode,
  type HosieryPreset,
  type MotionPreset,
  type OutfitPreset,
} from '../config/presets';
import { normalizeCharacterGroundAndHeight, type CanonicalBone } from './retarget';
import { prepareStudioProps } from './studioProps';
import { PosePlayer } from './posePlayer';
import { ChestMotion, loadProfiles, type ChestConfig } from './natupy/chestMotion';
import { preparePortrait, type MusePortrait } from './portrait';
import { fitMuseFigure } from './museFigure';
import { prepareRunwayLegs } from './runwayLegs';
import { prepareRunwayOutfit } from './runwayOutfit';
import { prepareSailorUniform } from './sailorUniform';
import { prepareWardrobeTrims } from './wardrobeTrims';
import { prepareWardrobeBlouses } from './wardrobeBlouses';
import { prepareAtelierTops } from './atelierTops';
import { prepareWardrobeHeadwear } from './wardrobeHeadwear';
import { BodySurface, type FittedBodyCollider } from './bodySurface';
import { buildClothGarment, writeBodyCapsules, type BuiltClothGarment } from './garmentBuilder';
import { liftDressFront } from './dressSkirts';
import { createClothSolver, type ClothSolver, type PhysicsBackendKind } from './wasmCloth';
import {
  applyLegStockingShader,
  applySkinSubsurfaceShader,
  createFabricWeaveTextures,
  createStudioFloorTexture,
  type StockingShaderUniforms,
} from './textures';

// Seconds of motion played per real second at the slider's 1.00× setting.
const BASE_PLAYBACK_RATE = 0.75;

export interface StudioTelemetry {
  fps: number;
  physicsBackend: PhysicsBackendKind;
  physicsStepMs: number;
  clothVertices: number;
  clothConstraints: number;
  boneCount: number;
}

export interface StudioPhysicsConfig {
  stiffness: number;
  damping: number;
  wind: number;
}

interface LoadedCharacterRig {
  modelUrl: string;
  root: THREE.Group;
  bones: Map<CanonicalBone, THREE.Bone>;
  player: PosePlayer;
  chest?: ChestMotion;
  surface: BodySurface;
  colliders: FittedBodyCollider[];
  portrait?: MusePortrait;
  setRunwayLegs: ReturnType<typeof prepareRunwayLegs>;
  setRunwayOutfit: ReturnType<typeof prepareRunwayOutfit>;
  setSailorUniform: (enabled: boolean) => void;
  trims: ReturnType<typeof prepareWardrobeTrims>;
  setBlouse: ReturnType<typeof prepareWardrobeBlouses>;
  setCoat: ReturnType<typeof prepareAtelierTops>;
  setHeadwear: ReturnType<typeof prepareWardrobeHeadwear>;
  skinMaterials: THREE.MeshStandardMaterial[];
  legStockingUniforms: StockingShaderUniforms[];
  hairMaterials: THREE.MeshStandardMaterial[];
  topMaterials: THREE.MeshStandardMaterial[];
  bottomMaterials: THREE.MeshStandardMaterial[];
  footwearMaterials: THREE.MeshStandardMaterial[];
  footwearMeshes: THREE.Object3D[];
  headwearMeshes: THREE.Object3D[];
  beardMeshes: THREE.Object3D[];
  morphMeshes: THREE.Mesh[];
  originalColors: WeakMap<THREE.Material, THREE.Color>;
}

const _tmpPinWorld = new THREE.Vector3();
const _tmpHipWorld = new THREE.Vector3();
const _tmpDesiredPos = new THREE.Vector3();
const _tmpDesiredTarget = new THREE.Vector3();
const _tmpRigidAlign = new THREE.Matrix4();

export class HumanMotionStudioEngine {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly loader = new GLTFLoader();
  private readonly fabricTextures: {
    normalMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  };

  private readonly gltfCache = new Map<string, Promise<GLTF>>();
  private readonly rigCache = new Map<string, LoadedCharacterRig>();

  private readonly props: ReturnType<typeof prepareStudioProps>;
  private studioFloor!: THREE.Mesh;
  private keyLight!: THREE.DirectionalLight;
  private rimLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;

  private clothSolver!: ClothSolver;
  private activeGarment: BuiltClothGarment | null = null;
  private activeRig: LoadedCharacterRig | null = null;
  private appearanceRequest = 0;
  private motionRequest = 0;

  private appearance: AppearancePreset = APPEARANCE_PRESETS[0];
  private outfit: OutfitPreset = OUTFIT_PRESETS[0];
  private hosiery: HosieryPreset = HOSIERY_PRESETS.find(p => p.id === this.outfit.hosieryId)!;
  private showMask = true;
  private showFootwear = OUTFIT_PRESETS[0].showFootwear;
  private motion: MotionPreset = MOTION_PRESETS[0];
  private physicsConfig: StudioPhysicsConfig = { ...OUTFIT_PRESETS[0].physics };

  private isPlaying = true;
  private speed = 1.0;
  private sway = 0.45;
  private motionClock = 0;
  private cameraTrackMode: CameraTrackMode = 'orbit';

  // Camera transition state
  private cameraLerpActive = false;
  private manualFraming = false;
  private cameraTargetGoal = new THREE.Vector3(0, 0.88, 0);
  private cameraPosGoal = new THREE.Vector3(1.4, 1.28, 2.65);
  private cameraFovGoal = 35;
  private currentAzimuthDeg = CAMERA_VIEW_PRESETS[0].azimuthDeg;
  private currentElevationDeg = CAMERA_VIEW_PRESETS[0].elevationDeg;
  private currentFraming = CAMERA_FRAMING_PRESETS[0];

  // Loop & telemetry
  private rafId = 0;
  private lastFrameMs = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private lastTelemetryPush = 0;
  private onTelemetry?: (t: StudioTelemetry) => void;
  private onStatus?: (msg: string) => void;
  private resizeObserver: ResizeObserver;
  private disposed = false;

  constructor(
    container: HTMLElement,
    callbacks: {
      onTelemetry?: (t: StudioTelemetry) => void;
      onStatus?: (msg: string) => void;
    } = {},
  ) {
    this.container = container;
    this.onTelemetry = callbacks.onTelemetry;
    this.onStatus = callbacks.onStatus;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.props = prepareStudioProps(this.scene);
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.08, 45);
    this.camera.position.copy(this.cameraPosGoal);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.minDistance = 0.65;
    this.controls.maxDistance = 7.5;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    this.controls.target.copy(this.cameraTargetGoal);
    this.controls.addEventListener('start', () => {
      this.cameraLerpActive = false;
      this.manualFraming = true;
    });

    this.fabricTextures = createFabricWeaveTextures();
    this.setupStudioLightingAndEnvironment();
    this.resize();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
  }

  private setupStudioLightingAndEnvironment(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    this.hemiLight = new THREE.HemisphereLight('#fffaf5', '#b9b2a8', 0.68);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight('#fff6ec', 2.35);
    this.keyLight.position.set(2.4, 4.2, 2.8);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(2048, 2048);
    this.keyLight.shadow.camera.near = 0.5;
    this.keyLight.shadow.camera.far = 12;
    this.keyLight.shadow.camera.left = -2.2;
    this.keyLight.shadow.camera.right = 2.2;
    this.keyLight.shadow.camera.top = 2.6;
    this.keyLight.shadow.camera.bottom = -1.2;
    this.keyLight.shadow.bias = -0.00035;
    this.keyLight.shadow.normalBias = 0.005;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight('#d7e6ff', 1.15);
    this.rimLight.position.set(-2.5, 2.8, -2.6);
    this.scene.add(this.rimLight);

    const floorGeo = new THREE.CircleGeometry(14, 64);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: createStudioFloorTexture(false),
      roughness: 0.94,
      metalness: 0.0,
    });
    this.studioFloor = new THREE.Mesh(floorGeo, floorMat);
    this.studioFloor.receiveShadow = true;
    this.scene.add(this.studioFloor);

    this.setDarkBackdrop(false);
  }

  public setDarkBackdrop(isDark: boolean): void {
    const bgHex = isDark ? '#14171c' : '#dad4cc';
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.Fog(bgHex, 6.2, 14.2);

    const floorMat = this.studioFloor.material as THREE.MeshStandardMaterial;
    floorMat.map?.dispose();
    floorMat.map = createStudioFloorTexture(isDark);
    floorMat.needsUpdate = true;

    this.hemiLight.intensity = isDark ? 0.42 : 0.54;
    this.keyLight.intensity = isDark ? 2.05 : 1.85;
    this.rimLight.intensity = isDark ? 1.65 : 1.1;
  }

  public async init(initialState: {
    appearanceId?: string;
    outfitId?: string;
    motionId?: string;
    isDark?: boolean;
  }): Promise<void> {
    this.onStatus?.('正在初始化布料模拟引擎…');
    this.clothSolver = await createClothSolver();

    if (initialState.isDark !== undefined) {
      this.setDarkBackdrop(initialState.isDark);
    }

    const appPreset =
      APPEARANCE_PRESETS.find((p) => p.id === initialState.appearanceId) ?? APPEARANCE_PRESETS[0];
    const outfitPreset =
      OUTFIT_PRESETS.find((p) => p.id === initialState.outfitId) ?? OUTFIT_PRESETS[0];
    const motionPreset =
      MOTION_PRESETS.find((p) => p.id === initialState.motionId) ?? MOTION_PRESETS[0];

    this.outfit = outfitPreset;
    this.hosiery =
      HOSIERY_PRESETS.find((h) => h.id === outfitPreset.hosieryId) ?? HOSIERY_PRESETS[0];
    this.showFootwear = outfitPreset.showFootwear;
    this.physicsConfig = { ...outfitPreset.physics };
    this.motion = motionPreset;
    this.props.select(motionPreset.group);
    this.speed = motionPreset.defaultSpeed;
    this.sway = motionPreset.defaultSway;

    this.onStatus?.('正在加载人物模型和动作预设…');
    await this.setAppearancePreset(appPreset.id);

    this.applyCameraGoal(this.currentAzimuthDeg, this.currentElevationDeg, this.currentFraming, true);
    this.onStatus?.('');

    this.lastFrameMs = performance.now();
    this.loop();
  }

  private loadGLTF(url: string): Promise<GLTF> {
    let promise = this.gltfCache.get(url);
    if (!promise) {
      promise = this.loader.loadAsync(url);
      this.gltfCache.set(url, promise);
    }
    return promise;
  }

  private async ensureCharacterRig(preset: AppearancePreset): Promise<LoadedCharacterRig> {
    const { modelUrl } = preset;
    const existing = this.rigCache.get(preset.id);
    if (existing) return existing;

    const [gltf, profiles] = await Promise.all([
      this.loadGLTF(modelUrl),
      preset.adult && preset.id === 'studio-muse' ? loadProfiles(preset.adult) : undefined,
    ]);
    const cloned = SkeletonUtils.clone(gltf.scene);
    const root = new THREE.Group();
    root.name = `RigContainer_${modelUrl}`;
    root.add(cloned);

    normalizeCharacterGroundAndHeight(cloned, 1.72);

    const skinMaterials: THREE.MeshStandardMaterial[] = [];
    const legStockingUniforms: StockingShaderUniforms[] = [];
    const hairMaterials: THREE.MeshStandardMaterial[] = [];
    const topMaterials: THREE.MeshStandardMaterial[] = [];
    const bottomMaterials: THREE.MeshStandardMaterial[] = [];
    const footwearMaterials: THREE.MeshStandardMaterial[] = [];
    const footwearMeshes: THREE.Object3D[] = [];
    const headwearMeshes: THREE.Object3D[] = [];
    const beardMeshes: THREE.Object3D[] = [];
    const morphMeshes: THREE.Mesh[] = [];
    const originalColors = new WeakMap<THREE.Material, THREE.Color>();

    cloned.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const meshName = mesh.name.toLowerCase();
      if (mesh.morphTargetDictionary && mesh.morphTargetInfluences) {
        morphMeshes.push(mesh);
      }
      if (meshName.includes('headwear') || meshName.includes('glasses')) {
        headwearMeshes.push(mesh);
      }
      if (meshName.includes('beard')) {
        beardMeshes.push(mesh);
      }
      if (meshName.includes('footwear') || meshName.includes('shoe')) {
        footwearMeshes.push(mesh);
      }

      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const upgraded = mats.map((rawMat) => {
        const clonedMat = rawMat.clone();
        if ((clonedMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = clonedMat as THREE.MeshStandardMaterial;
          originalColors.set(sm, sm.color.clone());
          const matName = sm.name.toLowerCase();
          const combinedName = `${matName} ${meshName}`;

          if (matName.includes('skin_legs')) {
            // Dedicated lower-body skin slot: receives real-time sheer nylon stocking optics!
            const uniforms = applyLegStockingShader(sm, {
              sssIntensity: 0.38,
              denier: this.hosiery.denier,
              color: this.hosiery.color,
              sheen: this.hosiery.sheen,
              pattern: this.hosiery.pattern,
            });
            legStockingUniforms.push(uniforms);
            skinMaterials.push(sm);
          } else if (
            matName.includes('skin') ||
            (combinedName.includes('body') && !combinedName.includes('ch03'))
          ) {
            applySkinSubsurfaceShader(sm, 0.4);
            skinMaterials.push(sm);
          } else if (combinedName.includes('ch03_body')) {
            applySkinSubsurfaceShader(sm, 0.25);
            skinMaterials.push(sm);
          } else if (
            combinedName.includes('headwear') ||
            combinedName.includes('hair') ||
            combinedName.includes('beard')
          ) {
            if (matName === 'hair_studio' && sm instanceof THREE.MeshPhysicalMaterial) {
              sm.sheen = 0.14;
              sm.sheenColor.set('#936956');
              sm.roughness = .52;
              sm.specularIntensity = .47;
            }
            hairMaterials.push(sm);
          } else if (matName.includes('outfit_top') || combinedName.includes('garment_top')) {
            sm.normalMap = sm.normalMap ?? this.fabricTextures.normalMap;
            sm.normalScale = new THREE.Vector2(0.08, 0.08);
            if (sm instanceof THREE.MeshPhysicalMaterial) sm.specularIntensity = 0.32;
            topMaterials.push(sm);
          } else if (matName.includes('outfit_bottom') || matName.includes('under_shorts')) {
            sm.normalMap = sm.normalMap ?? this.fabricTextures.normalMap;
            sm.normalScale = new THREE.Vector2(0.18, 0.18);
            bottomMaterials.push(sm);
          } else if (combinedName.includes('footwear') || combinedName.includes('shoe')) {
            footwearMaterials.push(sm);
          }
        }
        return clonedMat;
      });
      mesh.material = Array.isArray(mesh.material) ? upgraded : upgraded[0];
    });

    root.updateMatrixWorld(true);
    const portrait = await preparePortrait(root);
    if (portrait) fitMuseFigure(root);
    const setRunwayLegs = prepareRunwayLegs(root);
    root.updateMatrixWorld(true);
    const player = new PosePlayer(root);
    const surface = new BodySurface(root);
    const colliders = surface.fitBodyColliders(player.bones);
    const rig: LoadedCharacterRig = {
      modelUrl,
      root,
      bones: player.bones,
      player,
      chest: profiles && new ChestMotion(player, profiles),
      portrait,
      setRunwayLegs,
      setRunwayOutfit: prepareRunwayOutfit(root),
      setSailorUniform: prepareSailorUniform(root),
      setBlouse: prepareWardrobeBlouses(root),
      setCoat: prepareAtelierTops(root),
      trims: prepareWardrobeTrims(root),
      setHeadwear: prepareWardrobeHeadwear(root),
      surface,
      colliders,
      skinMaterials,
      legStockingUniforms,
      hairMaterials,
      topMaterials,
      bottomMaterials,
      footwearMaterials,
      footwearMeshes,
      headwearMeshes,
      beardMeshes,
      morphMeshes,
      originalColors,
    };

    this.rigCache.set(preset.id, rig);
    return rig;
  }

  public async setAppearancePreset(presetId: string): Promise<void> {
    const preset = APPEARANCE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const request = ++this.appearanceRequest;
    const rig = await this.ensureCharacterRig(preset);
    if (request !== this.appearanceRequest || this.disposed) return;
    let requestedMotion = this.motion;
    let source = await this.loadMotion(requestedMotion, rig);
    while (this.motion !== requestedMotion) {
      requestedMotion = this.motion;
      source = await this.loadMotion(requestedMotion, rig);
    }
    if (request !== this.appearanceRequest || this.disposed) return;
    const prevRig = this.activeRig;
    this.appearance = preset;
    if (prevRig && prevRig !== rig) this.scene.remove(prevRig.root);
    if (rig.root.parent !== this.scene) {
      this.scene.add(rig.root);
    }
    this.activeRig = rig;
    if (rig.portrait) rig.portrait.mask.visible = this.showMask;

    rig.root.scale.set(preset.bodyScale[0], preset.bodyScale[1], preset.bodyScale[2]);
    rig.root.position.set(0, 0, 0);
    rig.root.updateMatrixWorld(true);

    const skinTintColor = new THREE.Color(preset.skinTint);
    for (const sm of rig.skinMaterials) {
      const orig = rig.originalColors.get(sm) ?? new THREE.Color('#ffffff');
      sm.color.copy(orig).multiply(skinTintColor);
      if (rig.portrait) sm.color.multiply(new THREE.Color(0.78, 0.69, 0.65));
      sm.roughness = preset.skinRoughness;
      if (sm.userData.sssIntensity) {
        sm.userData.sssIntensity.value = preset.skinSubsurface;
      }
      sm.needsUpdate = true;
    }

    if (preset.hairTint) {
      const hairTintColor = new THREE.Color(preset.hairTint);
      for (const hm of rig.hairMaterials) {
        const orig = rig.originalColors.get(hm) ?? new THREE.Color('#ffffff');
        hm.color.copy(orig).multiply(hairTintColor);
        hm.needsUpdate = true;
      }
    } else {
      for (const hm of rig.hairMaterials) {
        const orig = rig.originalColors.get(hm);
        if (orig) {
          hm.color.copy(orig);
          hm.needsUpdate = true;
        }
      }
    }

    for (const m of rig.headwearMeshes) m.visible = preset.showHeadwear;
    for (const m of rig.beardMeshes) m.visible = preset.showBeard;

    for (const m of rig.morphMeshes) {
      const smileIdx = m.morphTargetDictionary?.mouthSmile;
      if (smileIdx !== undefined && m.morphTargetInfluences) {
        m.morphTargetInfluences[smileIdx] = preset.smileWeight;
      }
    }

    this.applyOutfitMaterialsToRig(rig, this.outfit);
    this.applyHosieryToRig(rig, this.hosiery);
    this.applyFootwearVisibilityToRig(rig, this.showFootwear);
    rig.chest?.attach(rig.root, this.outfit.id);
    if (prevRig !== rig) rig.player.play(this.motion, false, source?.root, source?.clip);
    this.poseRig(rig, 0);
    if (this.currentFraming.id === 'portrait' || this.currentFraming.id === 'full') {
      this.applyCameraGoal(this.currentAzimuthDeg, this.currentElevationDeg, this.currentFraming, false);
    }
    this.rebuildClothGarment();
  }

  public setOutfitPreset(presetId: string): void {
    const preset = OUTFIT_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const headroomChanged = this.outfit.headroom !== preset.headroom;
    this.outfit = preset;
    this.physicsConfig = { ...preset.physics };
    this.showFootwear = preset.showFootwear;

    const pairedHosiery = HOSIERY_PRESETS.find((h) => h.id === preset.hosieryId);
    if (pairedHosiery) {
      this.hosiery = pairedHosiery;
    }

    if (this.activeRig) {
      this.applyOutfitMaterialsToRig(this.activeRig, preset);
      this.applyHosieryToRig(this.activeRig, this.hosiery);
      this.applyFootwearVisibilityToRig(this.activeRig, this.showFootwear);
      this.activeRig.chest?.attach(this.activeRig.root, preset.id);
      this.poseRig(this.activeRig, 0);
      if (headroomChanged) this.refreshFraming();
    }
    this.rebuildClothGarment();
  }

  public setHosieryPreset(hosieryId: string): void {
    const preset = HOSIERY_PRESETS.find((h) => h.id === hosieryId);
    if (!preset) return;
    this.hosiery = preset;
    if (this.activeRig) {
      this.applyHosieryToRig(this.activeRig, preset);
    }
  }

  public getActiveHosieryId(): string {
    return this.hosiery.id;
  }

  public get hasMusePortrait(): boolean {
    return !!this.activeRig?.portrait;
  }

  public setShowMask(visible: boolean): void {
    this.showMask = visible;
    if (this.activeRig?.portrait) this.activeRig.portrait.mask.visible = visible;
  }

  public setShowFootwear(visible: boolean): void {
    this.showFootwear = visible;
    if (this.activeRig) {
      this.applyFootwearVisibilityToRig(this.activeRig, visible);
      this.poseRig(this.activeRig, 0);
      if (!this.isPlaying) this.syncPinsAndCapsules(true);
    }
  }

  public getShowFootwear(): boolean {
    return this.showFootwear;
  }

  public get chestSettings() {
    return this.activeRig?.chest?.settings;
  }

  public setChestConfig(config: Partial<ChestConfig>): void {
    this.activeRig?.chest?.configure(config);
  }

  private applyHosieryToRig(rig: LoadedCharacterRig, h: HosieryPreset): void {
    for (const u of rig.legStockingUniforms) {
      u.uStockingDenier.value = h.denier;
      u.uStockingColor.value.set(h.color);
      u.uStockingSheen.value = h.sheen;
      u.uStockingPattern.value = h.pattern;
    }
  }

  private applyFootwearVisibilityToRig(rig: LoadedCharacterRig, visible: boolean): void {
    for (const m of rig.footwearMeshes) m.visible = visible;
    rig.setRunwayLegs(this.outfit, visible);
    rig.setRunwayOutfit(this.outfit, visible);
  }

  private applyOutfitMaterialsToRig(rig: LoadedCharacterRig, outfit: OutfitPreset): void {
    // The tailored tops share Garment_Top. Release the previous cut first.
    rig.setBlouse();
    rig.setCoat();
    rig.setSailorUniform(outfit.pleatCut === 'uniform');
    if (outfit.dressCut) {
      rig.setBlouse(outfit.dressCut);
      rig.setCoat(outfit.dressCut);
    }
    rig.setHeadwear(outfit.id);
    rig.trims.select(outfit.bodysuit);
    const tintGroup = (mats: THREE.MeshStandardMaterial[], hex: string, rough?: number, metal?: number) => {
      const target = new THREE.Color(hex);
      for (const m of mats) {
        m.color.copy(target);
        if (rough !== undefined) m.roughness = rough;
        if (metal !== undefined) m.metalness = metal;
        m.needsUpdate = true;
      }
    };
    tintGroup(rig.topMaterials, outfit.topColor, outfit.fabricRoughness, outfit.fabricMetalness);
    for (const top of rig.topMaterials) {
      if (top instanceof THREE.MeshPhysicalMaterial) {
        top.sheen = outfit.fabricSheen;
        top.sheenColor.set(outfit.fabricSheenColor);
      }
    }
    tintGroup(rig.bottomMaterials, outfit.bottomColor, outfit.fabricRoughness, outfit.fabricMetalness);
    tintGroup(rig.footwearMaterials, outfit.footwearColor, 0.22, 0.06);
  }

  private rebuildClothGarment(): void {
    if (this.activeGarment) {
      this.scene.remove(this.activeGarment.mesh);
      this.activeGarment.geometry.dispose();
      this.activeGarment.customAlbedoMap?.dispose();
      this.activeGarment.material.dispose();
      this.activeGarment = null;
    }
    if (!this.activeRig || !this.clothSolver) return;
    if (this.outfit.drapeType === 'none') {
      this.clothSolver.loadTopology({
        positions: new Float32Array(0),
        invMasses: new Float32Array(0),
        constraintA: new Uint32Array(0),
        constraintB: new Uint32Array(0),
        constraintRest: new Float32Array(0),
        constraintKind: new Uint8Array(0),
        triIndices: new Uint32Array(0),
      });
      return;
    }

    const rig = this.activeRig;
    const widthScale = (this.appearance.bodyScale[0] + this.appearance.bodyScale[2]) * 0.5;
    const built = rig.player.inBindPose(true, () =>
      buildClothGarment(
        this.outfit.drapeType,
        rig.bones,
        {
          color: this.outfit.drapeColor,
          accentColor: this.outfit.drapeAccentColor,
          stripeColor: this.outfit.drapeStripeColor,
          showTwinStripes: this.outfit.showTwinStripes,
          pleatCut: this.outfit.pleatCut,
          dressCut: this.outfit.dressCut,
          roughness: this.outfit.drapeRoughness,
          sheen: this.outfit.drapeSheen,
          normalMap: this.fabricTextures.normalMap,
          roughnessMap: this.fabricTextures.roughnessMap,
        },
        widthScale,
        rig.surface,
      ),
    );

    if (!built) return;
    this.activeGarment = built;
    this.scene.add(built.mesh);

    this.clothSolver.loadTopology(built.topology);
    this.syncPinsAndCapsules(true);
  }

  private async loadMotion(preset: MotionPreset, rig: LoadedCharacterRig | null) {
    if (rig?.player.usesRunwayWalk(preset)) return;
    if (preset.kind !== 'clip') return;
    const gltf = await this.loadGLTF(preset.sourceUrl);
    const clip = gltf.animations.find(a => a.name.toLowerCase() === preset.clipName.toLowerCase());
    if (!clip) throw new Error('找不到动作「' + preset.label + '」');
    const root = SkeletonUtils.clone(gltf.scene);
    normalizeCharacterGroundAndHeight(root, 1.72);
    return {root, clip};
  }

  private poseRig(rig: LoadedCharacterRig, dt: number): void {
    rig.player.evaluate(this.motionClock, dt, this.sway);
    rig.portrait?.animate(this.motionClock, rig.player.usesRunwayWalk(this.motion));
    rig.trims.animate(this.motionClock, this.motion.group === 'pole' || this.motion.group === 'yoga');
    rig.surface.ground(rig.root, rig.player.runWeight, rig.player.clearance, this.props.floorHeight);
    rig.chest?.update(dt);
  }

  public async setMotionPreset(presetId: string, restart = false): Promise<void> {
    const preset = MOTION_PRESETS.find(p => p.id === presetId);
    if (!preset) return;
    const request = ++this.motionRequest;
    const source = await this.loadMotion(preset, this.activeRig);
    if (request !== this.motionRequest || this.disposed || !this.activeRig) return;
    const rig = this.activeRig;
    // Crossing the pole with a linear root blend would pull the dancer
    // through the shaft. Start these routines at their own planted entrance.
    const blend = this.isPlaying && !restart && this.motion !== preset
      && this.motion.group !== 'pole' && preset.group !== 'pole';
    rig.player.play(preset, blend, source?.root, source?.clip);
    rig.chest?.reset(blend);
    const framingChanged = (this.motion.headroom ?? 0) !== (preset.headroom ?? 0)
      || this.motion.framing !== preset.framing;
    this.motion = preset;
    this.props.select(preset.group);
    if (framingChanged && this.currentFraming.id === 'full') this.refreshFraming();
    if (!restart) {
      this.sway = preset.defaultSway;
      this.speed = preset.defaultSpeed;
    }
    this.motionClock = 0;
    this.poseRig(rig, 0);
    if (!blend) this.syncPinsAndCapsules(true);
  }

  public setPlaying(playing: boolean): void {
    this.isPlaying = playing;
  }

  public setSpeed(speed: number): void {
    this.speed = Math.max(0.1, Math.min(2.0, speed));
  }

  public setSway(sway: number): void {
    this.sway = Math.max(0, Math.min(1, sway));
  }

  public setPhysicsConfig(partial: Partial<StudioPhysicsConfig>): void {
    this.physicsConfig = { ...this.physicsConfig, ...partial };
  }

  public getPhysicsConfig(): StudioPhysicsConfig {
    return { ...this.physicsConfig };
  }

  public setCameraTrackMode(mode: CameraTrackMode): void {
    this.cameraTrackMode = mode;
  }

  public setCameraView(viewId: string): void {
    const view = CAMERA_VIEW_PRESETS.find((v) => v.id === viewId);
    if (!view) return;
    this.currentAzimuthDeg = view.azimuthDeg;
    this.currentElevationDeg = view.elevationDeg;
    this.applyCameraGoal(view.azimuthDeg, view.elevationDeg, this.currentFraming, false);
  }

  public setCameraFraming(framingId: string): void {
    const framing = CAMERA_FRAMING_PRESETS.find((f) => f.id === framingId);
    if (!framing) return;
    this.currentFraming = framing;
    this.applyCameraGoal(this.currentAzimuthDeg, this.currentElevationDeg, framing, false);
  }

  // Muse's head joint is just below the jaw. Keep a little room for the
  // shoulders and the crown even when the pose changes the character's height.
  private portraitTarget(out: THREE.Vector3): boolean {
    if (this.currentFraming.id !== 'portrait' || !this.activeRig?.portrait) return false;
    const head = this.activeRig.bones.get('Head');
    if (!head) return false;
    head.getWorldPosition(out);
    out.y += (.043 + .495 * (this.outfit.headroom ?? 0)) * this.appearance.bodyScale[1];
    return true;
  }

  private refreshFraming(): void {
    if (this.manualFraming || !['full', 'upper', 'portrait'].includes(this.currentFraming.id)) return;
    const azimuth = this.cameraTrackMode === 'turntable'
      ? THREE.MathUtils.radToDeg(this.controls.getAzimuthalAngle())
      : this.currentAzimuthDeg;
    this.applyCameraGoal(azimuth, this.currentElevationDeg, this.currentFraming, false);
  }

  private applyCameraGoal(
    azimuthDeg: number,
    elevationDeg: number,
    framing: { targetY: number; distance: number; fov: number },
    immediate: boolean,
  ): void {
    this.manualFraming = false;
    const az = THREE.MathUtils.degToRad(azimuthDeg);
    const portrait = this.portraitTarget(this.cameraTargetGoal);
    if (!portrait) this.cameraTargetGoal.set(0, framing.targetY * this.appearance.bodyScale[1], 0);
    const full = this.currentFraming.id === 'full' && this.hasMusePortrait;
    const el = THREE.MathUtils.degToRad(portrait ? 3 : full ? 2 : elevationDeg);
    // Overhead gestures need room for both the hands and any held props.
    const reach = full ? this.motion.headroom ?? 0 : 0;
    const pom = this.outfit.bodysuit === 'cheer' && this.motion.group !== 'pole' && this.motion.group !== 'yoga' ? 0.12 : 0;
    const clearance = reach ? reach + pom : this.outfit.headroom ?? 0;
    const upper = this.currentFraming.id === 'upper';
    let distance = full ? 4.32 * this.appearance.bodyScale[1] : framing.distance;
    if (full) this.cameraTargetGoal.y = 0.892 * this.appearance.bodyScale[1];
    if (!portrait) this.cameraTargetGoal.y += clearance * (full ? .5 : upper ? 1.05 : 0);
    if (reach) {
      // Keep the feet in view as the target rises. On narrow screens the
      // horizontal span of both arms can determine the required distance.
      const halfFov = Math.tan(THREE.MathUtils.degToRad(27 / 2));
      const bounds = this.motion.framing;
      this.cameraTargetGoal.x = bounds?.centerX ?? 0;
      distance = Math.max(
        distance + 0.5 * clearance / halfFov,
        bounds?.distance ?? 0,
        (bounds?.halfWidth ?? (0.88 + pom)) / (halfFov * this.camera.aspect),
      );
    } else {
      distance += clearance * (full ? 1.3 : upper ? 1.45 : portrait ? 1.15 : 0);
    }
    this.controls.maxDistance = Math.max(7.5, distance);
    const horiz = Math.cos(el) * distance;

    this.cameraPosGoal.set(
      Math.sin(az) * horiz,
      Math.sin(el) * distance,
      Math.cos(az) * horiz,
    ).add(this.cameraTargetGoal);
    this.cameraFovGoal = full ? 27 : framing.fov;

    if (immediate) {
      this.camera.fov = this.cameraFovGoal;
      this.camera.updateProjectionMatrix();
      this.camera.position.copy(this.cameraPosGoal);
      this.controls.target.copy(this.cameraTargetGoal);
      this.controls.update();
      this.cameraLerpActive = false;
    } else {
      this.cameraLerpActive = true;
    }
  }

  private syncPinsAndCapsules(snapAllVertices: boolean): void {
    if (!this.activeRig || !this.activeGarment || !this.clothSolver) return;
    const rig = this.activeRig;
    const garment = this.activeGarment;

    const pinTargets = this.clothSolver.getPinTargetsView();
    for (const pin of garment.pins) {
      const bone = rig.bones.get(pin.bone) ?? rig.bones.get('Hips');
      if (!bone) continue;
      _tmpPinWorld.copy(pin.localOffset).applyMatrix4(bone.matrixWorld);
      const b = pin.particleIndex * 3;
      pinTargets[b] = _tmpPinWorld.x;
      pinTargets[b + 1] = _tmpPinWorld.y;
      pinTargets[b + 2] = _tmpPinWorld.z;
    }
    const liftFront = garment.drapeType === 'dress_skirt' ||
      (garment.drapeType === 'pleated_skirt' && this.motion.group === 'pole');
    if (liftFront) liftDressFront(garment, rig.bones, pinTargets);

    const widthScale = (this.appearance.bodyScale[0] + this.appearance.bodyScale[2]) * 0.5;
    const isSkirtOrWrap = garment.anchorBone === 'Hips';
    const capsules = this.clothSolver.getCapsulesView();
    const capCount = writeBodyCapsules(
      rig.bones,
      capsules,
      widthScale,
      rig.colliders,
      isSkirtOrWrap,
    );
    this.clothSolver.setCapsuleCount(capCount);

    if (snapAllVertices) {
      // Rigidly align all unpinned cloth particles from bind pose into the live anchor bone frame
      // before settling so mid-Squat / mid-Dance outfit swaps never teleport-snap through thighs.
      const anchor = rig.bones.get(garment.anchorBone) ?? rig.bones.get('Hips');
      if (anchor) {
        _tmpRigidAlign.multiplyMatrices(anchor.matrixWorld, garment.bindAnchorInvMatrix);
        anchor.getWorldPosition(_tmpHipWorld);
        const pos = this.clothSolver.getPositionsView();
        const bindPos = garment.topology.positions;
        const invMass = garment.topology.invMasses;
        const nP = invMass.length;
        for (let i = 0; i < nP; i++) {
          const b = i * 3;
          if (liftFront) {
            _tmpPinWorld.fromArray(pinTargets, b);
          } else {
            _tmpPinWorld.fromArray(bindPos, b).applyMatrix4(_tmpRigidAlign);
          }
          let px = _tmpPinWorld.x;
          const py = _tmpPinWorld.y;
          let pz = _tmpPinWorld.z;

          // For skirts/wraps, radially pre-clear unpinned vertices outside all core body
          // capsules (lifted running thighs / crouched legs) so warm-start never splits a leg!
          if (isSkirtOrWrap && invMass[i] > 0) {
            let rx = px - _tmpHipWorld.x;
            let rz = pz - _tmpHipWorld.z;
            const rLen = Math.hypot(rx, rz);
            if (rLen > 1e-4) {
              rx /= rLen;
              rz /= rLen;
              for (let pass = 0; pass < 3; pass++) {
                let pushed = false;
                for (let k = 0; k < capCount; k++) {
                  const cb = k * 8;
                  if (capsules[cb + 7] < 0) continue; // skip outer-limb hand deflectors during core pre-clear
                  const ax = capsules[cb];
                  const ay = capsules[cb + 1];
                  const az = capsules[cb + 2];
                  const abx = capsules[cb + 3] - ax;
                  const aby = capsules[cb + 4] - ay;
                  const abz = capsules[cb + 5] - az;
                  const ab2 = abx * abx + aby * aby + abz * abz;
                  const tSeg =
                    ab2 > 1e-8
                      ? Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / ab2))
                      : 0;
                  const cx = ax + abx * tSeg;
                  const cy = ay + aby * tSeg;
                  const cz = az + abz * tSeg;
                  const ra = capsules[cb + 6];
                  const rb = capsules[cb + 7] > 1e-6 ? capsules[cb + 7] : ra;
                  const r = ra + (rb - ra) * tSeg + 0.015;
                  const dx = px - cx;
                  const dy = py - cy;
                  const dz = pz - cz;
                  const d2 = dx * dx + dy * dy + dz * dz;
                  if (d2 < r * r) {
                    const need = r - Math.sqrt(Math.max(0, d2)) + 0.008;
                    px += rx * need;
                    pz += rz * need;
                    pushed = true;
                  }
                }
                if (!pushed) break;
              }
            }
          }

          pos[b] = px;
          pos[b + 1] = py;
          pos[b + 2] = pz;
        }
        // Keep exact target coordinates on hard-pinned rim vertices
        for (const pin of garment.pins) {
          if (pin.weight < 1.0) continue;
          const b = pin.particleIndex * 3;
          pos[b] = pinTargets[b];
          pos[b + 1] = pinTargets[b + 1];
          pos[b + 2] = pinTargets[b + 2];
        }
      }
      this.clothSolver.resetVelocities();
      this.clothSolver.syncPrevState();
      for (let k = 0; k < 18; k++) {
        this.clothSolver.step({
          dt: 1 / 60,
          substeps: 4,
          stiffness: this.physicsConfig.stiffness,
          damping: Math.min(0.92, this.physicsConfig.damping + 0.5),
          windStrength: 0.0,
          floorY: 0.018,
        });
      }
      this.clothSolver.resetVelocities();
      this.clothSolver.syncPrevState();
      this.uploadClothBuffersToGeometry();
    }
  }

  private uploadClothBuffersToGeometry(): void {
    if (!this.activeGarment || !this.clothSolver) return;
    const geo = this.activeGarment.geometry;
    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
    const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute;
    const physPos = this.clothSolver.getPositionsView();
    const physNorm = this.clothSolver.getNormalsView();
    const dstPos = posAttr.array as Float32Array;
    const dstNorm = normAttr.array as Float32Array;
    const map = this.activeGarment.renderToPhysics;

    if (map) {
      for (let i = 0; i < map.length; i++) {
        const s = map[i] * 3;
        const d = i * 3;
        dstPos[d] = physPos[s];
        dstPos[d + 1] = physPos[s + 1];
        dstPos[d + 2] = physPos[s + 2];
        dstNorm[d] = physNorm[s];
        dstNorm[d + 1] = physNorm[s + 1];
        dstNorm[d + 2] = physNorm[s + 2];
      }
    } else {
      dstPos.set(physPos);
      dstNorm.set(physNorm);
    }
    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameMs) / 1000));
    this.lastFrameMs = now;

    if (this.activeRig && this.isPlaying) {
      this.motionClock += rawDt * this.speed * BASE_PLAYBACK_RATE;
      this.poseRig(this.activeRig, rawDt);
    }

    if (this.isPlaying && this.activeRig && this.activeGarment && this.clothSolver) {
      this.syncPinsAndCapsules(false);
      this.clothSolver.step({
        dt: rawDt,
        substeps: 4,
        stiffness: this.physicsConfig.stiffness,
        damping: this.physicsConfig.damping,
        windStrength: this.physicsConfig.wind,
        floorY: 0.018,
      });
      this.uploadClothBuffersToGeometry();
    }

    const portrait = this.portraitTarget(_tmpDesiredTarget);
    if (portrait) {
      // Translate both ends of the orbit by the same amount. This preserves
      // user zoom, pan and rotation, and does not restart the view transition.
      const delta = _tmpDesiredTarget.sub(this.cameraTargetGoal).multiplyScalar(1 - Math.exp(-rawDt * 10));
      this.cameraTargetGoal.add(delta);
      this.cameraPosGoal.add(delta);
      this.controls.target.add(delta);
      this.camera.position.add(delta);
    }
    if (this.cameraLerpActive) {
      const alpha = 1 - Math.exp(-rawDt * 7.5);
      this.camera.position.lerp(this.cameraPosGoal, alpha);
      this.controls.target.lerp(this.cameraTargetGoal, alpha);
      if (Math.abs(this.camera.fov - this.cameraFovGoal) > 0.05) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, this.cameraFovGoal, alpha);
        this.camera.updateProjectionMatrix();
      }
      if (
        this.camera.position.distanceTo(this.cameraPosGoal) < 0.008 &&
        this.controls.target.distanceTo(this.cameraTargetGoal) < 0.008
      ) {
        this.cameraLerpActive = false;
      }
    } else if (this.cameraTrackMode === 'follow' && this.activeRig && !portrait) {
      const hips = this.activeRig.bones.get('Hips');
      if (hips) {
        hips.getWorldPosition(_tmpHipWorld);
        _tmpDesiredTarget.set(_tmpHipWorld.x * 0.65, this.controls.target.y, _tmpHipWorld.z * 0.65);
        this.controls.target.lerp(_tmpDesiredTarget, 1 - Math.exp(-rawDt * 6));
      }
    } else if (this.cameraTrackMode === 'turntable') {
      const offset = _tmpDesiredPos.copy(this.camera.position).sub(this.controls.target);
      offset.applyAxisAngle(THREE.Object3D.DEFAULT_UP, rawDt * 0.28);
      this.camera.position.copy(this.controls.target).add(offset);
    }

    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    this.fpsAccum += 1 / rawDt;
    this.fpsFrames++;
    if (this.onTelemetry && now - this.lastTelemetryPush > 350) {
      this.onTelemetry({
        fps: Math.round(this.fpsAccum / Math.max(1, this.fpsFrames)),
        physicsBackend: this.clothSolver?.backend ?? 'JS Fallback',
        physicsStepMs: this.clothSolver?.lastStepMs ?? 0,
        clothVertices: this.clothSolver?.particleCount ?? 0,
        clothConstraints: this.clothSolver?.constraintCount ?? 0,
        boneCount: this.activeRig?.bones.size ?? 0,
      });
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      this.lastTelemetryPush = now;
    }
  };

  public resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.motion.headroom && this.currentFraming.id === 'full') this.refreshFraming();
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.props.dispose();
    for (const rig of this.rigCache.values()) {
      rig.chest?.dispose();
      rig.portrait?.dispose();
    }
    this.controls.dispose();
    this.renderer.dispose();
  }
}
