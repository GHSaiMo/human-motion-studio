import './styles.css';
import {
  APPEARANCE_PRESETS,
  CAMERA_FRAMING_PRESETS,
  CAMERA_VIEW_PRESETS,
  HOSIERY_PRESETS,
  MOTION_GROUPS,
  MOTION_PRESETS,
  OUTFIT_PRESETS,
  type CameraTrackMode,
} from './config/presets';
import { HumanMotionStudioEngine, type StudioTelemetry } from './engine/studioEngine';
import type { ChestConfig } from './engine/natupy/chestMotion';

type ThemePref = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';
const colorSchemeMeta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
const darkMediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

function readStoredTheme(): ThemePref {
  try {
    const val = localStorage.getItem(STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Ignore restricted storage access
  }
  return 'system';
}

function resolveIsDark(pref: ThemePref): boolean {
  if (pref === 'dark') return true;
  if (pref === 'light') return false;
  return darkMediaQuery.matches;
}

function syncSliderVars(input: HTMLInputElement, valueText: string): void {
  input.style.setProperty('--attr-min', input.min || '0');
  input.style.setProperty('--attr-max', input.max || '100');
  input.style.setProperty('--control-value', input.value);
  input.setAttribute('aria-valuetext', valueText);
}

function setPressedInGroup(container: HTMLElement, activeValue: string, attrName: string): void {
  container.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset[attrName] === activeValue));
  });
}

function bindChestControls(engine: HumanMotionStudioEngine) {
  const block = document.getElementById('chest-physics')!;
  const modes = document.getElementById('chest-modes')!;
  const note = document.getElementById('chest-note')!;
  const tuning = document.getElementById('chest-tuning')!;
  const labels: Record<ChestConfig['mode'], string> = {
    auto: '跟随服装', bra: '日常支撑', sports: '运动支撑',
    bikini: '轻支撑', none: '无支撑', off: '关闭',
  };
  const sync = () => {
    const state = engine.chestSettings;
    block.hidden = !state;
    if (!state) return;
    setPressedInGroup(modes, state.mode, 'support');
    tuning.hidden = !state.available;
    if (!state.support) note.textContent = '已关闭模拟。';
    else if (!state.available) note.textContent = '参数加载失败，请切换支撑方式或刷新页面。';
    else note.textContent = state.mode === 'auto'
      ? `当前服装采用${labels[state.support]}。`
      : '已手动指定支撑方式，换装后保持不变。';
    for (const key of ['softness', 'damping'] as const) {
      const slider = document.getElementById('chest-' + key) as HTMLInputElement;
      const label = key === 'softness' ? state[key].toFixed(2) + '×' : Math.round(state[key] * 100) + '%';
      slider.valueAsNumber = state[key];
      document.getElementById('out-chest-' + key)!.textContent = label;
      syncSliderVars(slider, label);
    }
  };
  for (const mode of Object.keys(labels) as ChestConfig['mode'][]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pill-btn';
    button.dataset.support = mode;
    button.textContent = labels[mode];
    button.addEventListener('click', () => {
      engine.setChestConfig({ mode });
      sync();
    });
    modes.appendChild(button);
  }
  for (const key of ['softness', 'damping'] as const) {
    const slider = document.getElementById('chest-' + key) as HTMLInputElement;
    slider.addEventListener('input', () => {
      engine.setChestConfig({ [key]: slider.valueAsNumber });
      sync();
    });
  }
  return sync;
}

async function bootstrap(): Promise<void> {
  const stageEl = document.getElementById('stage')!;
  const statEl = document.getElementById('stat')!;
  const loadingOverlay = document.getElementById('loading-overlay')!;
  const loadingText = document.getElementById('loading-text')!;
  const activeCaption = document.getElementById('active-caption')!;

  const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
  const btnRestart = document.getElementById('btn-reset-pose') as HTMLButtonElement;
  const sliderSpeed = document.getElementById('slider-speed') as HTMLInputElement;
  const outSpeed = document.getElementById('out-speed') as HTMLOutputElement;
  const sliderSway = document.getElementById('slider-sway') as HTMLInputElement;
  const outSway = document.getElementById('out-sway') as HTMLOutputElement;

  const sliderStiffness = document.getElementById('slider-stiffness') as HTMLInputElement;
  const outStiffness = document.getElementById('out-stiffness') as HTMLOutputElement;
  const sliderDamping = document.getElementById('slider-damping') as HTMLInputElement;
  const outDamping = document.getElementById('out-damping') as HTMLOutputElement;
  const sliderWind = document.getElementById('slider-wind') as HTMLInputElement;
  const outWind = document.getElementById('out-wind') as HTMLOutputElement;

  const motionGrid = document.getElementById('motion-grid')!;
  const motionDesc = document.getElementById('motion-desc')!;
  const outfitGrid = document.getElementById('outfit-grid')!;
  const outfitDesc = document.getElementById('outfit-desc')!;
  const hosieryGrid = document.getElementById('hosiery-grid')!;
  const hosieryDesc = document.getElementById('hosiery-desc')!;
  const footwearGrid = document.getElementById('footwear-grid')!;
  const trackGrid = document.getElementById('track-grid')!;
  const viewGrid = document.getElementById('view-grid')!;
  const framingGrid = document.getElementById('framing-grid')!;
  const themeGrid = document.getElementById('theme-grid')!;

  const appearance = APPEARANCE_PRESETS[0];
  let activeOutfitId = OUTFIT_PRESETS[0].id;
  let activeHosieryId = OUTFIT_PRESETS[0].hosieryId;
  let activeMotionId = MOTION_PRESETS[0].id;
  let isPlaying = true;
  let currentThemePref: ThemePref = readStoredTheme();

  const backendLabels: Record<StudioTelemetry['physicsBackend'], string> = {
    'WASM SIMD128': '向量解算',
    'WASM Scalar': '标量解算',
    'JS Fallback': '兼容解算',
  };

  const renderTelemetry = (t: StudioTelemetry) => {
    const clothInfo =
      t.clothVertices > 0
        ? `${t.physicsStepMs.toFixed(2)} 毫秒`
        : '未启用';
    statEl.innerHTML = `
      <div class="stat-item"><span class="stat-label">帧率</span><span class="stat-val">${t.fps} 帧/秒</span></div>
      <div class="stat-item"><span class="stat-label">${backendLabels[t.physicsBackend]}</span><span class="stat-val">${clothInfo}</span></div>
      <div class="stat-item"><span class="stat-label">布料顶点</span><span class="stat-val">${t.clothVertices}</span></div>
    `;
  };

  const engine = new HumanMotionStudioEngine(stageEl, {
    onTelemetry: renderTelemetry,
    onStatus: (msg) => {
      if (msg) {
        loadingText.textContent = msg;
        loadingOverlay.classList.remove('is-hidden');
      } else {
        loadingOverlay.classList.add('is-hidden');
      }
    },
  });

  const refreshCaption = () => {
    const out = OUTFIT_PRESETS.find((p) => p.id === activeOutfitId);
    const mot = MOTION_PRESETS.find((p) => p.id === activeMotionId);
    activeCaption.replaceChildren(...[appearance.label, out?.label, mot?.label].map(label => {
      const item = document.createElement('span');
      item.textContent = label ?? '';
      return item;
    }));
  };

  const applyTheme = (pref: ThemePref, persist: boolean) => {
    currentThemePref = pref;
    if (colorSchemeMeta) {
      colorSchemeMeta.content = pref === 'system' ? 'light dark' : pref;
    }
    if (persist) {
      try {
        if (pref === 'system') {
          localStorage.removeItem(STORAGE_KEY);
        } else {
          localStorage.setItem(STORAGE_KEY, pref);
        }
      } catch {
        // Still apply visually even if storage is blocked
      }
    }
    setPressedInGroup(themeGrid, pref, 'theme');
    engine.setDarkBackdrop(resolveIsDark(pref));
  };

  // Keep three-state theme in sync with OS changes (without mutating stored override) and cross-tab updates
  darkMediaQuery.addEventListener('change', () => {
    if (currentThemePref === 'system') {
      engine.setDarkBackdrop(resolveIsDark('system'));
    }
  });
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      applyTheme(readStoredTheme(), false);
    }
  });

  const syncPhysicsSlidersFromEngine = () => {
    const p = engine.getPhysicsConfig();
    sliderStiffness.value = p.stiffness.toFixed(2);
    sliderDamping.value = p.damping.toFixed(2);
    sliderWind.value = p.wind.toFixed(2);

    const sTxt = `${Math.round(p.stiffness * 100)}%`;
    const dTxt = `${Math.round(p.damping * 100)}%`;
    const wTxt = `${Math.round(p.wind * 100)}%`;
    outStiffness.textContent = sTxt;
    outDamping.textContent = dTxt;
    outWind.textContent = wTxt;
    syncSliderVars(sliderStiffness, sTxt);
    syncSliderVars(sliderDamping, dTxt);
    syncSliderVars(sliderWind, wTxt);
  };

  const motionGroups = new Map<string, HTMLElement>();
  for (const [id, title] of Object.entries(MOTION_GROUPS)) {
    const group = document.createElement('div');
    group.className = 'pill-grid pill-grid-4';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', title);
    const label = document.createElement('div');
    label.className = 'motion-group-label';
    label.textContent = title;
    group.appendChild(label);
    motionGrid.appendChild(group);
    motionGroups.set(id, group);
  }
  for (const preset of MOTION_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn';
    btn.textContent = preset.label;
    btn.dataset.motion = preset.id;
    btn.setAttribute('aria-pressed', String(preset.id === activeMotionId));
    btn.addEventListener('click', async () => {
      activeMotionId = preset.id;
      setPressedInGroup(motionGrid, preset.id, 'motion');
      motionDesc.textContent = preset.subtitle;
      sliderSpeed.value = preset.defaultSpeed.toFixed(2);
      sliderSway.value = preset.defaultSway.toFixed(2);
      outSpeed.textContent = `${preset.defaultSpeed.toFixed(2)}×`;
      outSway.textContent = `${Math.round(preset.defaultSway * 100)}%`;
      syncSliderVars(sliderSpeed, outSpeed.textContent);
      syncSliderVars(sliderSway, outSway.textContent);
      await engine.setMotionPreset(preset.id);
      refreshCaption();
    });
    motionGroups.get(preset.group)!.appendChild(btn);
  }
  motionDesc.textContent = MOTION_PRESETS[0].subtitle;

  const maskGrid = document.getElementById('mask-grid')!;
  maskGrid.querySelectorAll<HTMLButtonElement>('button').forEach(btn => {
    btn.addEventListener('click', () => {
      const show = btn.dataset.mask === 'on';
      setPressedInGroup(maskGrid, show ? 'on' : 'off', 'mask');
      engine.setShowMask(show);
    });
  });

  const shoeLabels = {
    pumps: '高跟鞋', 'mary-janes': '玛丽珍鞋', 'tall-boots': '高跟长靴', 'ankle-boots': '高跟短靴', sneakers: '运动鞋',
  };
  const syncChestControls = bindChestControls(engine);
  const syncLookControls = () => {
    syncChestControls();
    const outfit = OUTFIT_PRESETS.find(p => p.id === activeOutfitId)!;
    document.getElementById('cloth-physics')!.hidden = outfit.drapeType === 'none';
    footwearGrid.querySelector('[data-footwear="on"]')!.textContent = shoeLabels[outfit.footwear];
    activeHosieryId = engine.getActiveHosieryId();
    setPressedInGroup(hosieryGrid, activeHosieryId, 'hosiery');
    const hp = HOSIERY_PRESETS.find((h) => h.id === activeHosieryId);
    hosieryDesc.textContent = hp?.subtitle ?? '';
    setPressedInGroup(footwearGrid, engine.getShowFootwear() ? 'on' : 'off', 'footwear');
  };

  // Build Outfit buttons
  for (const preset of OUTFIT_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn';
    btn.textContent = preset.label;
    btn.dataset.outfit = preset.id;
    btn.setAttribute('aria-pressed', String(preset.id === activeOutfitId));
    btn.addEventListener('click', () => {
      activeOutfitId = preset.id;
      setPressedInGroup(outfitGrid, preset.id, 'outfit');
      outfitDesc.textContent = preset.subtitle;
      engine.setOutfitPreset(preset.id);
      syncPhysicsSlidersFromEngine();
      syncLookControls();
      refreshCaption();
    });
    outfitGrid.appendChild(btn);
  }
  outfitDesc.textContent = OUTFIT_PRESETS[0].subtitle;

  // Build Hosiery / Stocking preset buttons
  for (const preset of HOSIERY_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn';
    btn.textContent = preset.label;
    btn.dataset.hosiery = preset.id;
    btn.setAttribute('aria-pressed', String(preset.id === activeHosieryId));
    btn.addEventListener('click', () => {
      activeHosieryId = preset.id;
      setPressedInGroup(hosieryGrid, preset.id, 'hosiery');
      hosieryDesc.textContent = preset.subtitle;
      engine.setHosieryPreset(preset.id);
    });
    hosieryGrid.appendChild(btn);
  }
  hosieryDesc.textContent =
    HOSIERY_PRESETS.find((h) => h.id === activeHosieryId)?.subtitle ?? '';

  // Footwear toggle
  footwearGrid.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const show = btn.dataset.footwear === 'on';
      setPressedInGroup(footwearGrid, show ? 'on' : 'off', 'footwear');
      engine.setShowFootwear(show);
    });
  });

  // Build Camera view & framing buttons
  let activeViewId = CAMERA_VIEW_PRESETS[0].id;
  for (const view of CAMERA_VIEW_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn';
    btn.textContent = view.label;
    btn.dataset.view = view.id;
    btn.setAttribute('aria-pressed', String(view.id === activeViewId));
    btn.addEventListener('click', () => {
      activeViewId = view.id;
      setPressedInGroup(viewGrid, view.id, 'view');
      engine.setCameraView(view.id);
    });
    viewGrid.appendChild(btn);
  }

  let activeFramingId = CAMERA_FRAMING_PRESETS[0].id;
  for (const framing of CAMERA_FRAMING_PRESETS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pill-btn';
    btn.textContent = framing.label;
    btn.dataset.framing = framing.id;
    btn.setAttribute('aria-pressed', String(framing.id === activeFramingId));
    btn.addEventListener('click', () => {
      activeFramingId = framing.id;
      setPressedInGroup(framingGrid, framing.id, 'framing');
      engine.setCameraFraming(framing.id);
    });
    framingGrid.appendChild(btn);
  }

  // Camera tracking mode buttons
  trackGrid.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.track as CameraTrackMode;
      setPressedInGroup(trackGrid, mode, 'track');
      engine.setCameraTrackMode(mode);
    });
  });

  // Theme buttons
  themeGrid.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pref = btn.dataset.theme as ThemePref;
      applyTheme(pref, true);
    });
  });

  // Mobile sheet tabs
  const tabButtons = document.querySelectorAll<HTMLButtonElement>('.mobile-tabs button');
  const panelGroups = document.querySelectorAll<HTMLElement>('.panel-group');
  tabButtons.forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      tabButtons.forEach((b) => b.setAttribute('aria-selected', String(b === tab)));
      panelGroups.forEach((p) => p.classList.toggle('is-active', p.dataset.panel === target));
    });
  });

  // Transport & Motion sliders
  btnPlay.addEventListener('click', () => {
    isPlaying = !isPlaying;
    btnPlay.setAttribute('aria-pressed', String(isPlaying));
    btnPlay.textContent = isPlaying ? '暂停' : '继续播放';
    engine.setPlaying(isPlaying);
  });

  btnRestart.addEventListener('click', async () => {
    await engine.setMotionPreset(activeMotionId, true);
  });

  sliderSpeed.addEventListener('input', () => {
    const val = Number(sliderSpeed.value);
    const txt = `${val.toFixed(2)}×`;
    outSpeed.textContent = txt;
    syncSliderVars(sliderSpeed, txt);
    engine.setSpeed(val);
  });

  sliderSway.addEventListener('input', () => {
    const val = Number(sliderSway.value);
    const txt = `${Math.round(val * 100)}%`;
    outSway.textContent = txt;
    syncSliderVars(sliderSway, txt);
    engine.setSway(val);
  });

  // Physics sliders
  sliderStiffness.addEventListener('input', () => {
    const val = Number(sliderStiffness.value);
    const txt = `${Math.round(val * 100)}%`;
    outStiffness.textContent = txt;
    syncSliderVars(sliderStiffness, txt);
    engine.setPhysicsConfig({ stiffness: val });
  });

  sliderDamping.addEventListener('input', () => {
    const val = Number(sliderDamping.value);
    const txt = `${Math.round(val * 100)}%`;
    outDamping.textContent = txt;
    syncSliderVars(sliderDamping, txt);
    engine.setPhysicsConfig({ damping: val });
  });

  sliderWind.addEventListener('input', () => {
    const val = Number(sliderWind.value);
    const txt = `${Math.round(val * 100)}%`;
    outWind.textContent = txt;
    syncSliderVars(sliderWind, txt);
    engine.setPhysicsConfig({ wind: val });
  });

  // Sync initial slider visuals
  syncSliderVars(sliderSpeed, '1.00×');
  syncSliderVars(sliderSway, '45%');
  syncPhysicsSlidersFromEngine();

  // Apply initial theme and boot 3D studio
  applyTheme(currentThemePref, false);
  refreshCaption();

  await engine.init({
    appearanceId: appearance.id,
    outfitId: activeOutfitId,
    motionId: activeMotionId,
    isDark: resolveIsDark(currentThemePref),
  });
  syncLookControls();
}

bootstrap().catch((err) => {
  const el = document.getElementById('loading-text');
  if (el) el.textContent = '工作室加载失败，请刷新页面重试。';
  console.error(err);
});
