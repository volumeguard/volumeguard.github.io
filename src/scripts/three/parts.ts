// The toolbox's 3D objects: each part of the extension drawn as its real popup control.
import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  BoxGeometry,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { LUFS_AT_DEFAULT, PAUSE_MINUTES, PRESETS, TARGET_MAX, TARGET_MIN, gainDb, percentToLufs, ratioToLufs } from '../model/levels';
import { TARGET, colorWeights, envelope, texture, transient } from '../model/signal';
import { COLORS } from './orb';

/** What every part needs each frame. */
export interface Ctx {
  clock: number;
  follow: number;
  /** Target volume in percent (20–100). */
  target: number;
  targetLufs: number;
  bypass: boolean;
}

export interface Part {
  group: Group;
  update(c: Ctx): void;
}

const FLOOR_LUFS = -40;
const LUFS_RANGE = 26; // loudness span of one bar-scale unit
const MIN_BAR = 0.03;
const WAVE_SPEED = 0.9;
const WAVE_STEP = 0.5; // envelope units between neighbouring bars
const CRACK_HEIGHT = 1.6; // extra amplitude of the sudden peak
const LIMIT_HEADROOM_DB = 6; // limiter ceiling above the target
const LIMIT_KNEE_DB = 3;
const COMPAT_DELAY = 0.6; // envelope units the compatibility path lags behind
const METER_FLOOR = -40; // the popup meters span −40 to 0 dB
const CARD_TOP = 0.16;

const C = { card: 0x1b1e29, well: 0x0d0f16, track: 0x343a4d, plate: 0x252a3c, white: 0xf4f5fa, grey: 0x8a8fa8, red: 0xff4d5e };

// ---------- Small helpers ----------

const materials = new Map<string, MeshStandardMaterial>();
const mat = (color: number, roughness = 0.55, metalness = 0): MeshStandardMaterial => {
  const key = `${color}/${roughness}/${metalness}`;
  let m = materials.get(key);
  if (!m) materials.set(key, (m = new MeshStandardMaterial({ color, roughness, metalness })));
  return m;
};
const glowMat = (color: number, intensity = 1): MeshStandardMaterial =>
  // A darker base keeps the glow saturated under the bright scene lights and tone mapping.
  new MeshStandardMaterial({ color: new Color(color).multiplyScalar(0.55), emissive: color, emissiveIntensity: intensity * 0.7, roughness: 0.4 });

const rbox = (w: number, h: number, d: number, material: Material, radius = 0.06): Mesh =>
  new Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3)), material);

const at = <T extends Object3D>(object: T, x: number, y: number, z: number): T => {
  object.position.set(x, y, z);
  return object;
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const db = (value: number): string => `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(1)}`;

/** The dark card every part sits on, like a popup panel. */
const card = (): Mesh => at(rbox(7.2, CARD_TOP, 3.9, mat(C.card)), 0, CARD_TOP / 2, 0);

/** Soft limiter in dB: transparent below the knee, never above the ceiling. */
function limit(lufs: number, ceiling: number): number {
  const knee = ceiling - LIMIT_KNEE_DB;
  return lufs <= knee ? lufs : ceiling - LIMIT_KNEE_DB * Math.exp(-(lufs - knee) / LIMIT_KNEE_DB);
}

/** Loudness in and out at waveform position u. `on` = the leveller is working. */
function signalAt(u: number, on: boolean, targetLufs: number, crack: boolean, compat = false): { input: number; output: number } {
  const peak = crack ? CRACK_HEIGHT * transient(u) : 0;
  const input = ratioToLufs((envelope(u) * texture(u)) / TARGET + peak / TARGET, LUFS_AT_DEFAULT);
  if (!on) return { input, output: input };
  // The leveller follows the scene's loudness, not single peaks; that is the limiter's job.
  const measuredAt = compat ? u - COMPAT_DELAY : u;
  const gain = gainDb(ratioToLufs(envelope(measuredAt) / TARGET, LUFS_AT_DEFAULT), targetLufs);
  return { input, output: limit(input + gain, targetLufs + LIMIT_HEADROOM_DB) };
}

interface Label {
  mesh: Mesh;
  draw(text: string, color?: string, align?: CanvasTextAlign): void;
}

const LABEL_PX = 150; // canvas pixels per world unit

/** Text on a flat plane, drawn with canvas 2D. Redraws only when the text changes. */
function createLabel(width: number, height: number, weight = 600): Label {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * LABEL_PX);
  canvas.height = Math.round(height * LABEL_PX);
  const ctx = canvas.getContext('2d');
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  const mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  let last = '';
  return {
    mesh,
    draw(text, color = '#fff', align = 'left') {
      const key = `${text}|${color}|${align}`;
      if (!ctx || key === last) return;
      last = key;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.font = `${weight} ${Math.round(canvas.height * 0.74)}px system-ui, "Segoe UI", sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.textAlign = align;
      ctx.fillStyle = color;
      ctx.fillText(text, align === 'left' ? 0 : align === 'right' ? canvas.width : canvas.width / 2, canvas.height / 2 + canvas.height * 0.04);
      map.needsUpdate = true;
    },
  };
}

/** A label placed on the card and drawn once. */
function addText(parent: Group, text: string, x: number, y: number, z: number, width: number, height: number, color = '#fff', align: CanvasTextAlign = 'left'): Label {
  const label = createLabel(width, height);
  label.draw(text, color, align);
  parent.add(at(label.mesh, x, y, z));
  return label;
}

interface Arc {
  mesh: InstancedMesh;
  /** Fills the arc clockwise from its start: 0 empty, 1 full. */
  set(fraction: number): void;
}

/** A ring or gauge arc lying flat, built from short pieces so any fraction can be shown. */
function createArc(radius: number, sweep: number, start: number, thickness: number, segments: number, material: Material): Arc {
  const step = sweep / segments;
  const mesh = new InstancedMesh(new RoundedBoxGeometry(radius * step * 1.3, thickness, thickness, 1, thickness * 0.4), material, segments);
  mesh.frustumCulled = false;
  const helper = new Object3D();
  let last = -1;
  const set = (fraction: number): void => {
    if (Math.abs(fraction - last) < 1e-4) return;
    last = fraction;
    const filled = clamp01(fraction) * segments;
    for (let i = 0; i < segments; i++) {
      const k = clamp01(filled - i);
      const a = start - (i + 0.5) * step;
      helper.position.set(Math.cos(a) * radius, 0, -Math.sin(a) * radius);
      helper.rotation.set(0, a + Math.PI / 2, 0);
      helper.scale.setScalar(k > 0 ? Math.max(k, 0.35) : 0);
      helper.updateMatrix();
      mesh.setMatrixAt(i, helper.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  set(1);
  return { mesh, set };
}

interface Toggle {
  group: Group;
  /** 1 = on (thumb right, teal track). Eases towards the goal. */
  update(goal: number, follow: number): void;
}

/** The popup's pill switch. `length` is the track length in world units. */
function createToggle(length: number): Toggle {
  const group = new Group();
  const depth = length * 0.42;
  const height = 0.22 + length * 0.06;
  const trackMat = new MeshStandardMaterial({ color: 0x4a5066, roughness: 0.5 });
  group.add(at(rbox(length, height, depth, trackMat, depth / 2), 0, height / 2, 0));
  const radius = depth * 0.4;
  const thumb = new Mesh(new CylinderGeometry(radius, radius, height * 1.2, 40), mat(C.white, 0.3));
  thumb.position.y = height * 0.6;
  group.add(thumb);
  const off = new Color(0x4a5066);
  const on = new Color(COLORS.teal);
  let t = -1;
  return {
    group,
    update(goal, follow) {
      t = t < 0 ? goal : t + (goal - t) * follow;
      trackMat.color.lerpColors(off, on, t);
      trackMat.emissive.copy(trackMat.color).multiplyScalar(0.25 * t);
      thumb.position.x = (t - 0.5) * (length - radius * 2 - depth * 0.2);
    },
  };
}

interface WaveRow {
  group: Group;
  update(clock: number, phase: number, on: boolean, targetLufs: number, crack?: boolean, compat?: boolean): void;
}

/** A scrolling row of loudness bars: tall and amber when loud, short and violet when quiet, teal on target. */
function createWaveRow(cols: number, width: number, depth: number, scale: number): WaveRow {
  const group = new Group();
  const pitch = width / cols;
  const bars = new InstancedMesh(new RoundedBoxGeometry(pitch * 0.7, 1, depth, 2, Math.min(0.05, depth / 2 - 1e-3)), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.45 }), cols);
  bars.frustumCulled = false;
  const lineGeometry = new RoundedBoxGeometry(width + 0.3, 0.04, 0.04, 1, 0.02);
  const targetLine = new Mesh(lineGeometry, new MeshBasicMaterial({ color: COLORS.teal }));
  targetLine.position.z = depth / 2 + 0.12;
  group.add(bars, targetLine);

  const helper = new Object3D();
  const amber = new Color(COLORS.amber);
  const teal = new Color(COLORS.teal);
  const violet = new Color(COLORS.violet);
  const grey = new Color(C.grey);
  const color = new Color();
  const height = (lufs: number): number => Math.max(MIN_BAR, ((lufs - FLOOR_LUFS) / LUFS_RANGE) * scale);

  return {
    group,
    update(clock, phase, on, targetLufs, crack = false, compat = false) {
      for (let col = 0; col < cols; col++) {
        const { output } = signalAt(col * WAVE_STEP + clock * WAVE_SPEED + phase, on, targetLufs, crack, compat);
        const h = height(output);
        helper.position.set(-width / 2 + (col + 0.5) * pitch, h / 2, 0);
        helper.scale.set(1, h, 1);
        helper.updateMatrix();
        bars.setMatrixAt(col, helper.matrix);
        const w = colorWeights(10 ** ((output - targetLufs) / 20));
        color.setRGB(
          amber.r * w.amber + teal.r * w.teal + violet.r * w.violet,
          amber.g * w.amber + teal.g * w.teal + violet.g * w.violet,
          amber.b * w.amber + teal.b * w.teal + violet.b * w.violet,
        );
        if (!on) color.lerp(grey, 0.35);
        bars.setColorAt(col, color);
      }
      bars.instanceMatrix.needsUpdate = true;
      if (bars.instanceColor) bars.instanceColor.needsUpdate = true;
      targetLine.position.y = height(targetLufs);
    },
  };
}

// ---------- 01 Target dial: the popup's ring, as a rotary knob ----------

function buildDial(): Part {
  const g = new Group();
  g.add(card());
  const kx = -2;
  const kz = -0.15;
  const R = 1.45;
  const SWEEP = Math.PI * 1.5;
  const START = Math.PI * 1.25;

  const knob = new Group();
  knob.position.set(kx, CARD_TOP, kz);
  const track = createArc(R, SWEEP, START, 0.1, 72, mat(C.track));
  const fill = createArc(R, SWEEP, START, 0.15, 72, glowMat(COLORS.violet, 0.6));
  track.mesh.position.y = 0.06;
  fill.mesh.position.y = 0.08;
  const dot = new Mesh(new SphereGeometry(0.17, 20, 14), mat(C.white, 0.3));
  const pointer = rbox(0.5, 0.05, 0.12, glowMat(COLORS.teal, 1.2), 0.02);
  knob.add(
    at(new Mesh(new CylinderGeometry(1, 1, 0.5, 56), mat(0x23273a, 0.35, 0.6)), 0, 0.25, 0),
    at(new Mesh(new CylinderGeometry(0.8, 0.8, 0.03, 56), mat(0x2f3550, 0.3, 0.7)), 0, 0.515, 0),
    track.mesh,
    fill.mesh,
    dot,
    pointer,
  );
  g.add(knob);

  const button = (x: number, plus: boolean): void => {
    g.add(at(new Mesh(new CylinderGeometry(0.3, 0.3, 0.18, 32), mat(C.track, 0.5)), x, CARD_TOP + 0.09, kz + 1.45));
    g.add(at(rbox(0.28, 0.04, 0.06, mat(C.white), 0.02), x, CARD_TOP + 0.2, kz + 1.45));
    if (plus) g.add(at(rbox(0.06, 0.04, 0.28, mat(C.white), 0.02), x, CARD_TOP + 0.2, kz + 1.45));
  };
  button(kx - 1.05, false);
  button(kx + 1.05, true);

  // Readout and slider on the right, like the popup's number and slider.
  const colX = 2.05;
  addText(g, 'TARGET VOLUME', colX, CARD_TOP + 0.01, -1.5, 2.9, 0.26, '#9aa0b8');
  const num = createLabel(2.9, 0.95);
  const lufs = createLabel(2.9, 0.32);
  g.add(at(num.mesh, colX, CARD_TOP + 0.01, -0.8), at(lufs.mesh, colX, CARD_TOP + 0.01, -0.05));
  const sx0 = 0.75;
  const sw = 2.6;
  g.add(at(rbox(sw, 0.1, 0.16, mat(C.track), 0.05), sx0 + sw / 2, CARD_TOP + 0.05, 0.85));
  const sliderFill = new Mesh(new BoxGeometry(1, 0.12, 0.14), glowMat(COLORS.violet, 0.7));
  const thumb = new Mesh(new SphereGeometry(0.17, 20, 14), mat(C.white, 0.3));
  g.add(sliderFill, thumb);
  addText(g, 'WHISPER', sx0 + 0.75, CARD_TOP + 0.01, 1.3, 1.5, 0.24, '#9aa0b8');
  addText(g, 'MAX CINEMA', sx0 + sw - 0.75, CARD_TOP + 0.01, 1.3, 1.5, 0.24, '#9aa0b8', 'right');

  let shown = Number.NaN;
  return {
    group: g,
    update(c) {
      shown = Number.isNaN(shown) ? c.target : shown + (c.target - shown) * c.follow;
      const f = (shown - TARGET_MIN) / (TARGET_MAX - TARGET_MIN);
      fill.set(f);
      const a = START - f * SWEEP;
      dot.position.set(Math.cos(a) * R, 0.1, -Math.sin(a) * R);
      pointer.position.set(Math.cos(a) * 0.6, 0.56, -Math.sin(a) * 0.6);
      pointer.rotation.y = a;
      sliderFill.scale.x = Math.max(0.02, f * sw);
      sliderFill.position.set(sx0 + (f * sw) / 2, CARD_TOP + 0.07, 0.85);
      thumb.position.set(sx0 + f * sw, CARD_TOP + 0.12, 0.85);
      num.draw(`${Math.round(shown)}%`, '#ffffff');
      lufs.draw(`${db(percentToLufs(shown))} LUFS`, '#2dd4bf');
    },
  };
}

// ---------- 02 Leveller: the popup's live loudness meters ----------

interface Meter {
  group: Group;
  set(fraction: number): void;
}

/** A horizontal meter bar like the popup's "Incoming" and "Balanced output". */
function createMeter(width: number, color: number): Meter {
  const group = new Group();
  group.add(at(rbox(width, 0.1, 0.3, mat(C.well), 0.04), 0, 0.05, 0));
  const fill = new Mesh(new BoxGeometry(1, 0.14, 0.24), glowMat(color, 0.25));
  group.add(fill);
  return {
    group,
    set(fraction) {
      const w = Math.max(0.03, clamp01(fraction) * width);
      fill.scale.x = w;
      fill.position.set(-width / 2 + w / 2, 0.07, 0);
    },
  };
}

function buildLeveller(small: boolean): Part {
  const g = new Group();
  g.add(card());
  const W = 6.2;
  const inMeter = createMeter(W, COLORS.amber);
  const outMeter = createMeter(W, COLORS.teal);
  g.add(at(inMeter.group, 0, CARD_TOP, -1.45), at(outMeter.group, 0, CARD_TOP, -0.7));
  addText(g, 'Incoming', -3.1 + 1.5, CARD_TOP + 0.01, -1.78, 3, 0.3, '#e9eaf2');
  addText(g, 'Balanced output', -3.1 + 1.5, CARD_TOP + 0.01, -1.03, 3, 0.3, '#e9eaf2');
  const inValue = createLabel(2, 0.3);
  const outValue = createLabel(2, 0.3);
  g.add(at(inValue.mesh, 3.1 - 1, CARD_TOP + 0.01, -1.78), at(outValue.mesh, 3.1 - 1, CARD_TOP + 0.01, -1.03));
  // The dashed target line across both meters.
  const marker = rbox(0.05, 0.3, 1.5, new MeshBasicMaterial({ color: 0xb6a4ff }), 0.02);
  g.add(at(marker, 0, CARD_TOP + 0.12, -1.1));

  const row = createWaveRow(small ? 20 : 28, W, 0.5, 0.9);
  g.add(at(row.group, 0, CARD_TOP, 1.1));

  let frame = 0;
  return {
    group: g,
    update(c) {
      const { input, output } = signalAt(c.clock * WAVE_SPEED, !c.bypass, c.targetLufs, false);
      const frac = (lufs: number): number => (lufs - METER_FLOOR) / -METER_FLOOR;
      inMeter.set(frac(input));
      outMeter.set(frac(output));
      marker.position.x = -W / 2 + clamp01(frac(c.targetLufs)) * W;
      if (frame++ % 4 === 0) {
        inValue.draw(`${db(input)} dB`, '#ffb020', 'right');
        outValue.draw(`${db(output)} dB`, '#2dd4bf', 'right');
      }
      row.update(c.clock, 0, !c.bypass, c.targetLufs);
    },
  };
}

// ---------- 03 Boost cap: the preset tiles, each with a gauge that stops at its cap ----------

function buildBoost(): Part {
  const g = new Group();
  g.add(card());
  const PER_DB = 0.24;
  const TOP_DB = 12;
  const tileTop = CARD_TOP + 0.2;
  const presets = [
    { name: 'Night', x: -2.4, cap: PRESETS.night.boostDb },
    { name: 'Normal', x: 0, cap: PRESETS.normal.boostDb },
    { name: 'Cinema', x: 2.4, cap: PRESETS.cinema.boostDb },
  ] as const;
  const gauges = presets.map(({ name, x, cap }) => {
    const selected = name === 'Normal';
    g.add(at(rbox(2, 0.2, 2.9, mat(selected ? 0x4a2fd0 : C.plate, 0.45)), x, CARD_TOP + 0.1, 0));
    g.add(at(rbox(0.6, TOP_DB * PER_DB, 0.6, new MeshStandardMaterial({ color: 0xaec4ff, transparent: true, opacity: 0.16, roughness: 0.1, depthWrite: false }), 0.04), x, tileTop + (TOP_DB * PER_DB) / 2, -0.5));
    addText(g, name, x, tileTop + 0.01, 0.75, 1.8, 0.36, '#ffffff', 'center');
    addText(g, `up to ${cap} dB`, x, tileTop + 0.01, 1.13, 1.8, 0.26, selected ? '#d9d0ff' : '#2dd4bf', 'center');
    const fill = new Mesh(new BoxGeometry(0.44, 1, 0.44), glowMat(COLORS.teal, 0.3));
    const refused = new Mesh(new BoxGeometry(0.44, 1, 0.44), new MeshBasicMaterial({ color: COLORS.amber, transparent: true, opacity: 0.4, depthWrite: false }));
    g.add(fill, refused, at(rbox(0.95, 0.05, 0.95, glowMat(COLORS.amber, 0.6), 0.02), x, tileTop + cap * PER_DB, -0.5));
    return { x, cap, fill, refused };
  });

  return {
    group: g,
    update(c) {
      const wanted = 6 + 6 * Math.sin(c.clock * 0.9); // how much boost the quiet scene asks for
      for (const { x, cap, fill, refused } of gauges) {
        const given = c.bypass ? 0.05 : Math.max(0.05, Math.min(cap, wanted));
        fill.scale.y = given * PER_DB;
        fill.position.set(x, tileTop + (given * PER_DB) / 2, -0.5);
        const over = c.bypass ? 0 : Math.max(0, wanted - cap);
        refused.visible = over > 0.05;
        refused.scale.y = Math.max(0.001, over * PER_DB);
        refused.position.set(x, tileTop + (cap + over / 2) * PER_DB, -0.5);
      }
    },
  };
}

// ---------- 04 Limiter: in and out peak meters with the ceiling across both ----------

function buildLimiter(): Part {
  const g = new Group();
  g.add(card());
  const N = 16;
  const SEG = 0.17;
  const TOP_LUFS = 6;
  const span = TOP_LUFS - METER_FLOOR;
  const stacks = [-2, 0.2];
  const segments = new InstancedMesh(new RoundedBoxGeometry(1.6, 0.13, 0.5, 2, 0.04), new MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }), N * stacks.length);
  segments.frustumCulled = false;
  const helper = new Object3D();
  stacks.forEach((x, s) => {
    for (let i = 0; i < N; i++) {
      helper.position.set(x, CARD_TOP + 0.1 + i * SEG, -0.3);
      helper.updateMatrix();
      segments.setMatrixAt(s * N + i, helper.matrix);
    }
  });
  g.add(segments);
  const levelY = (lufs: number): number => CARD_TOP + 0.1 - SEG / 2 + clamp01((lufs - METER_FLOOR) / span) * N * SEG;
  const ceilingBar = at(rbox(4.2, 0.05, 0.75, new MeshBasicMaterial({ color: COLORS.amber, transparent: true, opacity: 0.9 }), 0.02), -0.9, 0, -0.3);
  const targetBar = at(rbox(4.2, 0.04, 0.75, new MeshBasicMaterial({ color: COLORS.teal, transparent: true, opacity: 0.8 }), 0.02), -0.9, 0, -0.3);
  g.add(ceilingBar, targetBar);
  addText(g, 'In', -2, CARD_TOP + 0.01, 0.5, 1.6, 0.3, '#e9eaf2', 'center');
  addText(g, 'Out', 0.2, CARD_TOP + 0.01, 0.5, 1.6, 0.3, '#e9eaf2', 'center');
  addText(g, 'Peak limiter', 2.6, CARD_TOP + 0.01, -1.4, 2.2, 0.3, '#9aa0b8', 'center');
  const lampMat = glowMat(COLORS.amber, 0.1);
  g.add(at(new Mesh(new SphereGeometry(0.34, 24, 16), lampMat), 2.6, CARD_TOP + 0.3, -0.4));
  const state = createLabel(2.2, 0.36);
  g.add(at(state.mesh, 2.6, CARD_TOP + 0.01, 0.3));

  const lit = new Color();
  const off = new Color(0x2a2f40);
  const [teal, amber, red] = [new Color(COLORS.teal), new Color(COLORS.amber), new Color(C.red)];
  let peakIn = METER_FLOOR;
  let peakOut = METER_FLOOR;
  let last = 0;
  return {
    group: g,
    update(c) {
      const dt = Math.min(0.1, Math.max(0, c.clock - last));
      last = c.clock;
      // A sharp crack every few seconds; meters rise instantly and fall back smoothly, like real ones.
      const { input, output } = signalAt(c.clock * 2.2, !c.bypass, c.targetLufs, true);
      peakIn = Math.max(input, peakIn - 45 * dt);
      peakOut = Math.max(output, peakOut - 45 * dt);
      const ceiling = c.targetLufs + LIMIT_HEADROOM_DB;
      stacks.forEach((_, s) => {
        const value = s === 0 ? peakIn : peakOut;
        for (let i = 0; i < N; i++) {
          const segLufs = METER_FLOOR + ((i + 0.5) / N) * span;
          const on = segLufs <= value;
          lit.copy(off);
          if (on) lit.copy(segLufs > ceiling ? red : segLufs > c.targetLufs ? amber : teal);
          segments.setColorAt(s * N + i, lit);
        }
      });
      if (segments.instanceColor) segments.instanceColor.needsUpdate = true;
      ceilingBar.position.y = levelY(ceiling);
      targetBar.position.y = levelY(c.targetLufs);
      const limiting = !c.bypass && input > ceiling + 0.5;
      lampMat.emissiveIntensity = limiting ? 3 : 0.1;
      state.draw(limiting ? 'Limiting' : c.bypass ? 'Bypassed' : 'Clear', limiting ? '#ffb020' : '#9aa0b8', 'center');
    },
  };
}

// ---------- 05 Bypass: the popup's master switch over a raw-versus-levelled trace ----------

function buildBypass(small: boolean): Part {
  const g = new Group();
  g.add(card());
  const row = createWaveRow(small ? 20 : 28, 6.2, 0.5, 1.3);
  g.add(at(row.group, 0, CARD_TOP, -0.65));
  const toggle = createToggle(3.2);
  g.add(at(toggle.group, 0, CARD_TOP, 0.8));
  const status = createLabel(3, 0.3);
  g.add(at(status.mesh, 0, CARD_TOP + 0.01, 1.7));

  return {
    group: g,
    update(c) {
      toggle.update(c.bypass ? 0 : 1, c.follow);
      status.draw(c.bypass ? 'Bypassed: the original sound' : 'Volume Guard is on', c.bypass ? '#9aa0b8' : '#2dd4bf', 'center');
      row.update(c.clock, 0, !c.bypass, c.targetLufs);
    },
  };
}

// ---------- 06 Pause: the pause button with its 15-minute ring ----------

function buildPause(): Part {
  const g = new Group();
  g.add(card());
  const cx = -1.9;
  const R = 1.35;
  const button = new Group();
  button.position.set(cx, CARD_TOP, 0.1);
  const track = createArc(R, Math.PI * 2, Math.PI / 2, 0.1, 72, mat(C.track));
  const ring = createArc(R, Math.PI * 2, Math.PI / 2, 0.15, 72, glowMat(COLORS.amber, 0.45));
  track.mesh.position.y = 0.06;
  ring.mesh.position.y = 0.08;
  button.add(
    at(new Mesh(new CylinderGeometry(1, 1, 0.36, 56), mat(0x23273a, 0.35, 0.5)), 0, 0.18, 0),
    at(rbox(0.24, 0.1, 0.78, mat(C.white, 0.3), 0.04), -0.22, 0.41, 0),
    at(rbox(0.24, 0.1, 0.78, mat(C.white, 0.3), 0.04), 0.22, 0.41, 0),
    track.mesh,
    ring.mesh,
  );
  g.add(button);
  addText(g, 'PAUSED', 2.05, CARD_TOP + 0.01, -1.3, 2.9, 0.28, '#ffb020');
  const time = createLabel(2.9, 0.95);
  g.add(at(time.mesh, 2.05, CARD_TOP + 0.01, -0.5));
  addText(g, `Off for ${PAUSE_MINUTES} minutes`, 2.05, CARD_TOP + 0.01, 0.35, 2.9, 0.3, '#e9eaf2');
  addText(g, 'Turns back on by itself', 2.05, CARD_TOP + 0.01, 0.8, 2.9, 0.28, '#2dd4bf');

  return {
    group: g,
    update(c) {
      const remaining = 1 - ((c.clock % 9) / 9); // a nine-second loop stands in for fifteen minutes
      ring.set(remaining);
      const seconds = Math.round(remaining * PAUSE_MINUTES * 60);
      time.draw(`${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`, '#ffffff');
    },
  };
}

// ---------- 07 Per-site: two browser windows, one switched on ----------

function createWindow(host: string, note: string): { group: Group; row: WaveRow; toggle: Toggle } {
  const group = new Group();
  group.add(at(rbox(6.4, 0.14, 1.65, mat(C.plate, 0.5)), 0, 0.07, 0));
  group.add(at(rbox(6.2, 0.05, 0.32, mat(C.well, 0.5), 0.03), 0, 0.15, -0.62));
  [0x5b6180, 0x5b6180, 0x5b6180].forEach((color, i) => group.add(at(new Mesh(new CylinderGeometry(0.06, 0.06, 0.04, 16), mat(color, 0.5)), -2.95 + i * 0.2, 0.19, -0.62)));
  addText(group, host, -1.05 + 1.4, 0.2, -0.62, 3.2, 0.24, '#e9eaf2');
  group.add(at(rbox(6.0, 0.04, 1.0, mat(C.well, 0.6), 0.03), 0, 0.14, 0.22));
  const row = createWaveRow(16, 3.4, 0.3, 0.55);
  group.add(at(row.group, -1.1, 0.16, 0.22));
  const toggle = createToggle(1);
  group.add(at(toggle.group, 2.35, 0.16, 0.05));
  addText(group, note, 2.35, 0.2, 0.55, 1.6, 0.2, '#9aa0b8', 'center');
  return { group, row, toggle };
}

function buildSite(): Part {
  const g = new Group();
  g.add(card());
  const back = createWindow('other.site', 'Not turned on');
  const front = createWindow('watch.example', 'Always on here');
  g.add(at(back.group, 0, CARD_TOP, -0.95), at(front.group, 0, CARD_TOP, 1.0));
  return {
    group: g,
    update(c) {
      const on = !c.bypass;
      front.row.update(c.clock, 0, on, c.targetLufs);
      front.toggle.update(on ? 1 : 0, c.follow);
      back.row.update(c.clock, 3, false, c.targetLufs);
      back.toggle.update(0, c.follow);
    },
  };
}

// ---------- 08 Compatibility: a protected tab, the offscreen leveller, then your ears ----------

function buildCompat(): Part {
  const g = new Group();
  g.add(card());
  const y = CARD_TOP + 0.12;
  const tab = new Group();
  tab.add(at(rbox(1.9, 0.2, 1.5, mat(0x2a2f44, 0.5)), 0, 0.1, 0), at(rbox(0.8, 0.2, 0.26, mat(0x2a2f44, 0.5)), -0.55, 0.1, -0.86));
  const play = at(new Mesh(new CylinderGeometry(0.34, 0.34, 0.06, 3), mat(C.white, 0.3)), 0.05, 0.23, 0.05);
  play.rotation.y = Math.PI / 2;
  tab.add(play, at(rbox(0.4, 0.08, 0.28, glowMat(COLORS.amber, 0.45), 0.03), 0.55, 0.22, -0.5));
  g.add(at(tab, -2.55, CARD_TOP, 0));

  const processor = new Group();
  processor.add(at(rbox(1.6, 0.5, 1.5, mat(0x23273a, 0.4, 0.3)), 0, 0.25, 0));
  const dial = createArc(0.45, Math.PI * 1.5, Math.PI * 1.25, 0.07, 40, glowMat(COLORS.teal, 0.5));
  dial.mesh.position.y = 0.54;
  dial.set(0.68);
  processor.add(dial.mesh);
  g.add(at(processor, 0.1, CARD_TOP, 0));

  const speaker = new Group();
  speaker.add(at(new Mesh(new CylinderGeometry(0.7, 0.7, 0.3, 40), mat(0x23273a, 0.4, 0.3)), 0, 0.15, 0), at(new Mesh(new CylinderGeometry(0.22, 0.5, 0.18, 32), mat(0x343a4d, 0.4, 0.4)), 0, 0.37, 0), at(new Mesh(new SphereGeometry(0.14, 16, 10), mat(C.white, 0.3)), 0, 0.46, 0));
  const waves = [0.9, 1.1].map((r) => {
    const ring = new Mesh(new TorusGeometry(r, 0.025, 8, 48), new MeshBasicMaterial({ color: COLORS.teal, transparent: true, opacity: 0.5 }));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.05;
    speaker.add(ring);
    return ring;
  });
  g.add(at(speaker, 2.75, CARD_TOP, 0));

  const pipeMat = new MeshStandardMaterial({ color: 0x9fb3ff, transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false });
  g.add(at(rbox(0.9, 0.16, 0.22, pipeMat, 0.07), -1.15, y, 0), at(rbox(1.2, 0.16, 0.22, pipeMat, 0.07), 1.5, y, 0));
  const PULSES = 10;
  const sphere = new SphereGeometry(0.09, 12, 8);
  const rawPulses = new InstancedMesh(sphere, glowMat(COLORS.amber, 0.5), PULSES);
  const levelledPulses = new InstancedMesh(sphere, glowMat(COLORS.teal, 0.5), PULSES);
  rawPulses.frustumCulled = false;
  levelledPulses.frustumCulled = false;
  g.add(rawPulses, levelledPulses);
  addText(g, 'Protected tab', -2.55, CARD_TOP + 0.01, 1.2, 2.2, 0.28, '#e9eaf2', 'center');
  addText(g, 'Offscreen leveller', 0.1, CARD_TOP + 0.01, 1.2, 2.2, 0.28, '#e9eaf2', 'center');
  addText(g, 'You hear', 2.75, CARD_TOP + 0.01, 1.2, 2.2, 0.28, '#e9eaf2', 'center');

  const helper = new Object3D();
  return {
    group: g,
    update(c) {
      for (let i = 0; i < PULSES; i++) {
        const k = (c.clock * 0.45 + i / PULSES) % 1;
        const size = Math.sin(Math.PI * k) * 1.2 + 0.2;
        helper.scale.setScalar(size);
        helper.position.set(lerp(-1.6, -0.7, k), y, 0);
        helper.updateMatrix();
        rawPulses.setMatrixAt(i, helper.matrix);
        // The levelled sound leaves a beat later: the small delay compatibility mode adds.
        const k2 = (c.clock * 0.45 + i / PULSES - 0.12 + 1) % 1;
        helper.position.set(lerp(0.9, 2.05, k2), y, 0);
        helper.scale.setScalar(Math.sin(Math.PI * k2) * 0.9 + 0.2);
        helper.updateMatrix();
        levelledPulses.setMatrixAt(i, helper.matrix);
      }
      rawPulses.instanceMatrix.needsUpdate = true;
      levelledPulses.instanceMatrix.needsUpdate = true;
      waves.forEach((ring, i) => (ring.scale.setScalar(1 + 0.08 * Math.sin(c.clock * 4 - i))));
    },
  };
}

// ---------- 09 Shortcut: the three keys, pressed in turn (and by your own keyboard) ----------

const keysDown = new Set<string>();
let keysBound = false;
function bindKeys(): void {
  if (keysBound) return;
  keysBound = true;
  addEventListener('keydown', (event) => keysDown.add(event.key.toLowerCase()));
  addEventListener('keyup', (event) => keysDown.delete(event.key.toLowerCase()));
  addEventListener('blur', () => keysDown.clear());
}

function buildShortcut(): Part {
  bindKeys();
  const g = new Group();
  g.add(card());
  const keys = [
    { name: 'Alt', key: 'alt', width: 1.7, x: -2.35, press: 0.2 },
    { name: 'Shift', key: 'shift', width: 2.3, x: 0.1, press: 0.6 },
    { name: 'V', key: 'v', width: 1.5, x: 2.45, press: 1 },
  ] as const;
  const caps = keys.map(({ name, width, x }) => {
    const key = new Group();
    key.position.set(x, CARD_TOP, -0.2);
    key.add(at(rbox(width, 0.28, 1.5, mat(0x14161f, 0.5)), 0, 0.14, 0));
    const capMat = new MeshStandardMaterial({ color: 0x343a4d, roughness: 0.4 });
    const cap = at(rbox(width - 0.16, 0.22, 1.34, capMat, 0.1), 0, 0.4, 0);
    const label = createLabel(width - 0.3, 0.5, 700);
    label.draw(name, '#ffffff', 'center');
    cap.add(at(label.mesh, 0, 0.115, 0));
    key.add(cap);
    g.add(key);
    return { cap, capMat };
  });
  addText(g, 'Turns Volume Guard on or off', 0, CARD_TOP + 0.01, 1.5, 6, 0.32, '#9aa0b8', 'center');
  const glowColor = new Color(COLORS.teal);
  const baseColor = new Color(0x343a4d);

  return {
    group: g,
    update(c) {
      const t = c.clock % 4.2;
      const all = t > 1.5 && t < 3;
      keys.forEach(({ key, press }, i) => {
        const auto = t > press && t < 3.2;
        const down = auto || keysDown.has(key);
        const item = caps[i];
        if (!item) return;
        item.cap.position.y += ((down ? 0.3 : 0.4) - item.cap.position.y) * Math.min(1, c.follow * 2);
        item.capMat.color.lerp(all || (keysDown.has('alt') && keysDown.has('shift') && keysDown.has('v')) ? glowColor : baseColor, c.follow * 0.6);
      });
    },
  };
}

// ---------- The tray: all nine parts in miniature ----------

const BUILDERS: Record<string, (small: boolean) => Part> = {
  dial: buildDial,
  leveller: buildLeveller,
  boost: buildBoost,
  limiter: buildLimiter,
  bypass: buildBypass,
  pause: buildPause,
  site: buildSite,
  compat: buildCompat,
  shortcut: buildShortcut,
};
const TRAY_ORDER = ['dial', 'leveller', 'boost', 'limiter', 'bypass', 'pause', 'site', 'compat', 'shortcut'];
const MINI = 0.3;

function buildTray(small: boolean): Part {
  const group = new Group();
  const minis: Part[] = [];
  TRAY_ORDER.forEach((name, i) => {
    const part = BUILDERS[name]?.(small);
    if (!part) return;
    part.group.scale.setScalar(MINI);
    part.group.position.set(((i % 3) - 1) * 2.55, 0, (Math.floor(i / 3) - 1) * 1.38);
    group.add(part.group);
    minis.push(part);
  });
  return { group, update: (c) => minis.forEach((part) => part.update(c)) };
}

/** Builds the object for a part on first use. `tray` is the miniature of all nine. */
export function createPart(name: string, small: boolean): Part {
  if (name === 'tray') return buildTray(small);
  const build = BUILDERS[name] ?? buildTray;
  return build(small);
}
