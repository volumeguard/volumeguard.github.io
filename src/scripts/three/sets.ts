import {
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  RingGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferAttribute,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createParticles, glowTexture, puffTexture } from './particles';
import { seeded } from './random';

/** A set dressing for one turntable plate. `raw` is 1 before levelling, 0 after. */
export interface SceneSet {
  update(time: number, raw: number): void;
}

const at = (values: Float32Array, i: number): number => values[i] ?? 0;
const smooth = (edge0: number, edge1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const mats = new Map<string, MeshStandardMaterial>();
/** Shared standard materials, keyed by their settings. */
const mat = (color: number, roughness = 0.7, metalness = 0): MeshStandardMaterial => {
  const key = `${color}/${roughness}/${metalness}`;
  let m = mats.get(key);
  if (!m) mats.set(key, (m = new MeshStandardMaterial({ color, roughness, metalness })));
  return m;
};
const glow = (color: number, intensity = 1.6): MeshStandardMaterial =>
  new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.4 });
const castAll = (object: Object3D, on: boolean): void => {
  if (on) object.traverse((o) => (o.castShadow = true));
};

// ---------- People: jointed low-poly figures ----------

interface FigureStyle {
  top: number;
  bottom: number;
  skin?: number;
  hair?: number;
  longHair?: boolean;
  skirt?: number;
  sequins?: boolean;
  shades?: boolean;
  shoes?: number;
  /** Bomb suit: bulky padding and a helmet with a visor. */
  suit?: boolean;
}

interface Figure {
  group: Group;
  body: Group;
  armL: Group;
  armR: Group;
  foreL: Group;
  foreR: Group;
  legL: Group;
  legR: Group;
  shinL: Group;
  shinR: Group;
}

const HIP = 0.53;

function capsule(radius: number, length: number, material: Material, y: number): Mesh {
  const mesh = new Mesh(new CapsuleGeometry(radius, length, 4, 10), material);
  mesh.position.y = y;
  return mesh;
}

/** About 1.2 units tall, origin at the feet, facing +z. Limbs are pivots at shoulder, elbow, hip and knee. */
function createFigure(style: FigureStyle, shadows: boolean): Figure {
  const group = new Group();
  const body = new Group();
  body.position.y = HIP;
  group.add(body);
  const bulk = style.suit ? 1.5 : 1;
  const skin = mat(style.skin ?? 0xc68a64, 0.55);
  const top = mat(style.top, style.suit ? 0.9 : 0.6);
  const bottom = mat(style.bottom, 0.75);

  const torso = capsule(0.12 * bulk, 0.22, top, 0.27);
  torso.scale.set(1.18, 1, 0.78);
  const pelvis = capsule(0.1 * bulk, 0.08, bottom, 0.05);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(1, 1, 0.8);
  body.add(torso, pelvis);

  if (style.suit) {
    const helmet = new Mesh(new SphereGeometry(0.19, 20, 14), top);
    helmet.position.y = 0.66;
    const visor = new Mesh(new SphereGeometry(0.15, 18, 10, -0.9, 1.8, 0.9, 0.9), mat(0x111317, 0.08, 0.4));
    visor.position.set(0, 0.66, 0.06);
    const collar = new Mesh(new TorusGeometry(0.17, 0.08, 8, 20), top);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.48;
    const plate = new Mesh(new RoundedBoxGeometry(0.3, 0.3, 0.08, 2, 0.03), mat(0x4a4830, 0.85));
    plate.position.set(0, 0.25, 0.14);
    body.add(helmet, visor, collar, plate);
  } else {
    const neck = new Mesh(new CylinderGeometry(0.035, 0.04, 0.09, 8), skin);
    neck.position.y = 0.48;
    const head = new Mesh(new SphereGeometry(0.095, 18, 14), skin);
    head.scale.set(0.92, 1.1, 0.98);
    head.position.y = 0.6;
    body.add(neck, head);
    if (style.hair !== undefined) {
      const hairMat = mat(style.hair, 0.85);
      const cap = new Mesh(new SphereGeometry(0.102, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
      cap.position.set(0, 0.615, -0.012);
      cap.rotation.x = -0.25;
      body.add(cap);
      if (style.longHair) {
        const fall = capsule(0.085, 0.22, hairMat, 0.45);
        fall.position.z = -0.06;
        fall.scale.set(1.15, 1, 0.55);
        body.add(fall);
      }
    }
    if (style.shades) {
      const shades = new Mesh(new BoxGeometry(0.17, 0.035, 0.03), mat(0x0c0c0c, 0.15, 0.5));
      shades.position.set(0, 0.61, 0.085);
      body.add(shades);
    }
  }

  const sleeve = top;
  const hand = new SphereGeometry(0.038 * bulk, 10, 8);
  const arm = (side: number): [Group, Group] => {
    const upper = new Group();
    upper.position.set(side * 0.165 * bulk, 0.42, 0);
    upper.add(capsule(0.042 * bulk, 0.15, sleeve, -0.1));
    const fore = new Group();
    fore.position.y = -0.2;
    fore.add(capsule(0.036 * bulk, 0.14, style.suit ? top : sleeve, -0.09));
    const palm = new Mesh(hand, style.suit ? mat(0x3d3b28, 0.9) : skin);
    palm.position.y = -0.2;
    fore.add(palm);
    upper.add(fore);
    body.add(upper);
    return [upper, fore];
  };
  const [armL, foreL] = arm(-1);
  const [armR, foreR] = arm(1);

  const shoe = new RoundedBoxGeometry(0.09 * bulk, 0.06, 0.16, 2, 0.02);
  const leg = (side: number): [Group, Group] => {
    const thigh = new Group();
    thigh.position.set(side * 0.075 * bulk, HIP, 0);
    thigh.add(capsule(0.058 * bulk, 0.14, bottom, -0.12));
    const shin = new Group();
    shin.position.y = -0.24;
    shin.add(capsule(0.048 * bulk, 0.14, bottom, -0.11));
    const foot = new Mesh(shoe, mat(style.shoes ?? 0x1d1b19, 0.5));
    foot.position.set(0, -0.25, 0.03);
    shin.add(foot);
    thigh.add(shin);
    return [thigh, shin];
  };
  const [legL, shinL] = leg(-1);
  const [legR, shinR] = leg(1);

  if (style.skirt !== undefined) {
    const material = style.sequins
      ? new MeshStandardMaterial({ color: style.skirt, roughness: 0.3, metalness: 0.65 })
      : new MeshStandardMaterial({ color: style.skirt, roughness: 0.8, side: DoubleSide });
    material.side = DoubleSide; // the open hem is seen from below too
    const skirt = new Mesh(new CylinderGeometry(0.11, 0.3, HIP + 0.02, 24, 1, true), material);
    skirt.position.y = HIP / 2 + 0.02;
    group.add(skirt);
  } else group.add(legL, legR);

  castAll(group, shadows);
  return { group, body, armL, armR, foreL, foreR, legL, legR, shinL, shinR };
}

// ---------- The Song: a palace dance number ----------

export function buildSong(plate: Group, shadows: boolean): SceneSet {
  // Polished gold dance floor (it reflects the room) with red hearts of light.
  const floor = new Mesh(new CylinderGeometry(2.6, 2.6, 0.02, 64), mat(0xcfa75a, 0.22, 0.55));
  floor.position.y = 0.17;
  floor.receiveShadow = shadows;
  plate.add(floor);
  const spots = new InstancedMesh(new CircleGeometry(0.14, 20), new MeshStandardMaterial({ color: 0xd8323f, emissive: 0x8a0f1c, roughness: 0.4 }), 20);
  const h = new Object3D();
  const random = seeded(7);
  for (let i = 0; i < spots.count; i++) {
    const a = random() * Math.PI * 2;
    const r = 0.5 + random() * 1.9;
    h.position.set(Math.cos(a) * r, 0.185, Math.sin(a) * r);
    h.rotation.set(-Math.PI / 2, 0, 0);
    h.updateMatrix();
    spots.setMatrixAt(i, h.matrix);
  }
  plate.add(spots);

  // Arched hall: fluted pillars on plinths, a carved arch and a crystal chandelier that lights the floor.
  const stone = mat(0xf1e6cf, 0.45);
  const gilt = mat(0xd4a64a, 0.3, 0.8);
  for (const side of [-1, 1]) {
    const x = side * 1.6;
    const base = new Mesh(new BoxGeometry(0.5, 0.16, 0.5), stone);
    base.position.set(x, 0.26, -1.2);
    const pillar = new Mesh(new CylinderGeometry(0.15, 0.18, 1.8, 16), stone);
    pillar.position.set(x, 1.24, -1.2);
    const band = new Mesh(new TorusGeometry(0.17, 0.025, 6, 20), gilt);
    band.rotation.x = Math.PI / 2;
    band.position.set(x, 0.62, -1.2);
    const capital = new Mesh(new BoxGeometry(0.46, 0.14, 0.46), gilt);
    capital.position.set(x, 2.2, -1.2);
    plate.add(base, pillar, band, capital);
    castAll(pillar, shadows);
  }
  const arch = new Mesh(new TorusGeometry(1.6, 0.11, 10, 40, Math.PI), stone);
  arch.position.set(0, 2.2, -1.2);
  const archTrim = new Mesh(new TorusGeometry(1.48, 0.03, 6, 40, Math.PI), gilt);
  archTrim.position.set(0, 2.2, -1.16);
  plate.add(arch, archTrim);

  const chandelier = new Group();
  chandelier.position.set(0, 2.5, -1.2);
  const chain = new Mesh(new CylinderGeometry(0.01, 0.01, 0.6, 4), gilt);
  chain.position.y = 0.4;
  const crystal = glow(0xfff0c2, 2.4);
  const core = new Mesh(new SphereGeometry(0.14, 16, 12), crystal);
  const ring = new Mesh(new TorusGeometry(0.34, 0.015, 6, 32), gilt);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = -0.1;
  chandelier.add(chain, core, ring);
  const drop = new SphereGeometry(0.04, 8, 6);
  for (let i = 0; i < 12; i++) {
    const d = new Mesh(drop, crystal);
    const a = (i / 12) * Math.PI * 2;
    d.position.set(Math.cos(a) * 0.34, -0.17 - (i % 2) * 0.06, Math.sin(a) * 0.34);
    chandelier.add(d);
  }
  const light = new PointLight(0xffd9a0, 9, 7, 2);
  light.position.y = -0.2;
  chandelier.add(light);
  plate.add(chandelier);

  const glowMap = glowTexture();
  const halo = createParticles(1, glowMap, { additive: true, shade: 0 });
  halo.tint(0, 0xffd590);
  halo.set(0, 0, 2.4, -1.2, 1.6, 0.55);
  halo.commit();
  // Glitter drifting down through the light.
  const glitterCount = 60;
  const glitter = createParticles(glitterCount, glowMap, { additive: true, shade: 0 });
  const glitterSeed = new Float32Array(glitterCount * 4);
  for (let i = 0; i < glitterCount; i++) {
    glitterSeed.set([random() * 3 - 1.5, random() * 2 - 1.2, random(), 0.5 + random()], i * 4);
    glitter.tint(i, [0xffe39a, 0xfff6dc, 0xffb36b][i % 3] ?? 0xffe39a);
  }
  plate.add(halo.mesh, glitter.mesh);

  // The leads: two in leather jackets and shades, one in a red sequinned lehenga; dancers in white either side.
  const dancers: { f: Figure; phase: number; lead: boolean }[] = [];
  const add = (style: FigureStyle, x: number, z: number, phase: number, lead: boolean, scale = 1): void => {
    const f = createFigure(style, shadows);
    f.group.position.set(x, 0.18, z);
    f.group.scale.setScalar(scale);
    plate.add(f.group);
    dancers.push({ f, phase, lead });
  };
  add({ top: 0x2a1d18, bottom: 0x5c7fb0, hair: 0xd9d4cc, shades: true }, -0.62, 0.55, 0, true, 1.08);
  add({ top: 0x9e1f35, bottom: 0x9e1f35, skin: 0xd9a27e, hair: 0x2a170e, longHair: true, skirt: 0xb3243b, sequins: true }, 0, 0.7, 0.4, true);
  add({ top: 0x231a2e, bottom: 0x1c1a24, hair: 0x1a1412, shades: true }, 0.62, 0.55, 0.8, true, 1.08);
  for (const [x, z, p] of [
    [-1.45, 0.25, 1.2],
    [-1.05, -0.35, 1.6],
    [1.05, -0.35, 2],
    [1.45, 0.25, 2.4],
  ] as const) {
    add({ top: 0xd8a640, bottom: 0xf6f1ea, skin: 0xd09a72, hair: 0x2a1a12, longHair: true, skirt: 0xf6f1ea }, x, z, p, false, 0.92);
  }
  for (const [x, p, top] of [
    [-0.55, 0.3, 0x3b4a8a],
    [0, 0.9, 0x7a2e6a],
    [0.55, 1.5, 0x2e6a5a],
  ] as const) {
    add({ top, bottom: 0x25222c, hair: 0x15110e }, x, -0.75, p, false, 0.9);
  }

  return {
    update(time, raw) {
      for (const { f, phase, lead } of dancers) {
        const beat = time * 4 + phase;
        const s = Math.sin(beat);
        f.body.rotation.z = s * 0.1; // hip sway
        f.body.rotation.y = Math.sin(beat * 0.5) * 0.15;
        f.group.rotation.y = Math.sin(beat * 0.25) * (lead ? 0.2 : 0.35);
        f.armR.rotation.z = 2.5 + s * 0.3; // one hand up by the head
        f.foreR.rotation.z = 0.7 + s * 0.2;
        f.armL.rotation.z = lead ? -0.55 : -2.3 - s * 0.2; // the other on the hip, or up for the chorus
        f.foreL.rotation.z = lead ? 1.5 : -0.5;
        f.legL.rotation.x = -Math.max(0, s) * 0.35;
        f.shinL.rotation.x = Math.max(0, s) * 0.6;
        f.legR.rotation.x = -Math.max(0, -s) * 0.15;
      }
      chandelier.rotation.y = time * 0.25;
      light.intensity = 7 + raw * 4;
      for (let i = 0; i < glitterCount; i++) {
        const k = i * 4;
        const fall = (time * 0.12 * at(glitterSeed, k + 3) + at(glitterSeed, k + 2)) % 1;
        const twinkle = Math.abs(Math.sin(time * 3 + i * 1.7));
        glitter.set(
          i,
          at(glitterSeed, k) + Math.sin(time + i) * 0.05,
          2.3 - fall * 2.1,
          at(glitterSeed, k + 1),
          0.05 + twinkle * 0.04,
          twinkle * (0.5 + raw * 0.5),
        );
      }
      glitter.commit();
    },
  };
}

// ---------- The Blast: a bomb-suit soldier runs from a street explosion ----------

export function buildBlast(plate: Group, shadows: boolean): SceneSet {
  const random = seeded(11);
  const ground = new Mesh(new CylinderGeometry(2.6, 2.6, 0.02, 64), mat(0xc9b58f, 0.97));
  ground.position.y = 0.17;
  ground.receiveShadow = shadows;
  plate.add(ground);
  const road = new Mesh(new BoxGeometry(5, 0.01, 1.5), mat(0x8f8574, 0.95));
  road.position.set(0, 0.185, -0.3);
  road.receiveShadow = shadows;
  plate.add(road);

  // Rubble scattered over the street.
  const rubbleCount = 70;
  const rubble = new InstancedMesh(new DodecahedronGeometry(1, 0), mat(0xb0a083, 0.95), rubbleCount);
  const h = new Object3D();
  for (let i = 0; i < rubbleCount; i++) {
    const a = random() * Math.PI * 2;
    const r = 0.4 + Math.sqrt(random()) * 2;
    h.position.set(Math.cos(a) * r, 0.19, Math.sin(a) * r * 0.9);
    h.rotation.set(random() * 3, random() * 3, random() * 3);
    h.scale.setScalar(0.015 + random() * 0.035);
    h.updateMatrix();
    rubble.setMatrixAt(i, h.matrix);
  }
  rubble.receiveShadow = shadows;
  plate.add(rubble);

  // Concrete blocks with recessed windows, parapets, a balcony and a shop awning.
  const concrete = mat(0xc4ad88, 0.92);
  const trim = mat(0xa8936f, 0.9);
  const glass = mat(0x24262b, 0.25, 0.3);
  const building = (x: number, z: number, w: number, hgt: number, d: number, floors: number): void => {
    const block = new Mesh(new BoxGeometry(w, hgt, d), concrete);
    block.position.set(x, 0.18 + hgt / 2, z);
    const parapet = new Mesh(new BoxGeometry(w + 0.04, 0.06, d + 0.04), trim);
    parapet.position.set(x, 0.18 + hgt + 0.03, z);
    plate.add(block, parapet);
    castAll(block, shadows);
    block.receiveShadow = shadows;
    for (let row = 0; row < floors; row++) {
      const y = 0.5 + row * ((hgt - 0.45) / floors) + 0.12;
      for (const col of [-1, 0, 1]) {
        const win = new Mesh(new BoxGeometry(w * 0.18, 0.17, 0.02), glass);
        win.position.set(x + col * w * 0.3, y, z + d / 2 + 0.005);
        const sill = new Mesh(new BoxGeometry(w * 0.22, 0.02, 0.05), trim);
        sill.position.set(x + col * w * 0.3, y - 0.1, z + d / 2 + 0.02);
        plate.add(win, sill);
      }
    }
    const balcony = new Mesh(new BoxGeometry(w * 0.5, 0.03, 0.18), trim);
    balcony.position.set(x, 0.18 + hgt * 0.55, z + d / 2 + 0.09);
    const awning = new Mesh(new BoxGeometry(w * 0.8, 0.03, 0.26), mat(0x3f6d7a, 0.7));
    awning.position.set(x, 0.47, z + d / 2 + 0.12);
    awning.rotation.x = 0.25;
    plate.add(balcony, awning);
  };
  building(-1.75, -1.05, 0.95, 1.95, 0.9, 4);
  building(1.8, -0.95, 0.8, 1.5, 0.8, 3);

  const vehicle = (x: number, z: number, color: number, length: number, angle: number, armoured: boolean): void => {
    const car = new Group();
    const paint = mat(color, 0.55, 0.2);
    const hull = new Mesh(new RoundedBoxGeometry(length, armoured ? 0.3 : 0.22, 0.46, 3, 0.05), paint);
    hull.position.y = armoured ? 0.3 : 0.26;
    const cab = new Mesh(new RoundedBoxGeometry(length * (armoured ? 0.5 : 0.55), 0.2, 0.42, 3, 0.05), paint);
    cab.position.set(-length * 0.08, armoured ? 0.54 : 0.46, 0);
    const windows = new Mesh(new BoxGeometry(length * (armoured ? 0.3 : 0.5), 0.1, 0.43), glass);
    windows.position.set(-length * 0.08 + (armoured ? length * 0.08 : 0), armoured ? 0.57 : 0.48, 0);
    car.add(hull, cab, windows);
    if (armoured) {
      const turret = new Mesh(new CylinderGeometry(0.09, 0.11, 0.1, 12), paint);
      turret.position.set(-length * 0.1, 0.69, 0);
      car.add(turret);
    }
    const tyre = new CylinderGeometry(0.11, 0.11, 0.09, 16);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const wheel = new Mesh(tyre, mat(0x1b1a19, 0.8));
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(sx * length * 0.32, 0.13, sz * 0.24);
        car.add(wheel);
      }
    }
    car.position.set(x, 0.06, z);
    car.rotation.y = angle;
    castAll(car, shadows);
    plate.add(car);
  };
  vehicle(-1.6, 0.35, 0xb39b6c, 1.05, 0.3, true);
  vehicle(-0.95, -0.05, 0xa99060, 0.9, 0.15, true);
  vehicle(1.55, 0.05, 0x2d3646, 0.8, -0.4, false);
  vehicle(2.05, -0.55, 0xd8d4cc, 0.75, -0.6, false);

  // Y-shaped street lamp, as on a city boulevard.
  const lampMat = mat(0x6a7b70, 0.4, 0.5);
  const pole = new Mesh(new CylinderGeometry(0.025, 0.04, 2.1, 10), lampMat);
  pole.position.set(1.25, 1.24, 0.75);
  plate.add(pole);
  for (const side of [-1, 1]) {
    const armMesh = new Mesh(new CylinderGeometry(0.018, 0.018, 0.55, 8), lampMat);
    armMesh.position.set(1.25 + side * 0.2, 2.38, 0.75);
    armMesh.rotation.z = side * -1.05;
    const head = new Mesh(new BoxGeometry(0.16, 0.04, 0.08), lampMat);
    head.position.set(1.25 + side * 0.44, 2.5, 0.75);
    plate.add(armMesh, head);
  }

  // ----- The explosion -----
  const BLAST_SIZE = 1.6; // scales every jet, puff, flame and debris arc
  const origin = new Vector3(-0.15, 0.2, -0.6);
  const puff = puffTexture(5);
  const fireMap = glowTexture();

  // Dust jets: long streaks thrown outwards in a fan, like the plumes of a roadside blast.
  const JETS = 18;
  const PER_JET = 9;
  const jets = createParticles(JETS * PER_JET, puff, { shade: 0.45 });
  const jetDir = new Float32Array(JETS * 4);
  for (let j = 0; j < JETS; j++) {
    const fan = (j / (JETS - 1) - 0.5) * 2.7 + (random() - 0.5) * 0.2; // radians from vertical
    const dir = new Vector3(Math.sin(fan), Math.cos(fan) * 1.1, (random() - 0.5) * 0.7).normalize();
    jetDir.set([dir.x, dir.y, dir.z, 1.9 + random() * 1.4], j * 4);
    for (let k = 0; k < PER_JET; k++) jets.tint(j * PER_JET + k, [0xd6cab4, 0xc4b9a4, 0xb2a792, 0xe2d8c4][(j + k) % 4] ?? 0xd6cab4);
  }
  // Dark, dense core that boils up from the crater.
  const CORE = 30;
  const core = createParticles(CORE, puff, { shade: 0.55 });
  const coreSeed = new Float32Array(CORE * 4);
  for (let i = 0; i < CORE; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 0.5;
    coreSeed.set([Math.cos(a) * r * 1.4, random() * 1.5, Math.sin(a) * r * 0.6, 0.45 + random() * 0.5], i * 4);
    core.tint(i, [0xa1957f, 0xb3a790, 0x8e8371, 0xc2b69e][i % 4] ?? 0xa1957f);
  }
  // Dust rolling out along the ground.
  const DUST = 26;
  const dust = createParticles(DUST, puff, { shade: 0.3 });
  for (let i = 0; i < DUST; i++) dust.tint(i, i % 2 ? 0xcdbb9c : 0xbfae90);
  // Fireball: additive glow, white-hot in the middle.
  const FIRE = 22;
  const fire = createParticles(FIRE, fireMap, { additive: true, shade: 0 });
  const fireSeed = new Float32Array(FIRE * 4);
  for (let i = 0; i < FIRE; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 0.45;
    fireSeed.set([Math.cos(a) * r, 0.3 + random() * 0.8, Math.sin(a) * r * 0.5, 0.25 + random() * 0.5], i * 4);
    fire.tint(i, [0xff7a1f, 0xffb43a, 0xffe08a, 0xfff4d6][i % 4] ?? 0xff7a1f);
  }
  plate.add(dust.mesh, jets.mesh, core.mesh, fire.mesh);

  const flash = new PointLight(0xffa24a, 0, 13, 2);
  flash.position.set(origin.x, 0.9, origin.z);
  plate.add(flash);

  const DEBRIS = 44;
  const debris = new InstancedMesh(new DodecahedronGeometry(1, 0), mat(0x3d382f, 0.9), DEBRIS);
  const flight = new Float32Array(DEBRIS * 4);
  for (let i = 0; i < DEBRIS; i++) {
    const a = random() * Math.PI * 2;
    const speed = 0.8 + random() * 2;
    flight.set([Math.cos(a) * speed, 1.6 + random() * 2.6, Math.sin(a) * speed * 0.6, random()], i * 4);
  }
  debris.castShadow = shadows;
  plate.add(debris);

  // The soldier in the bomb suit, running towards us.
  const soldier = createFigure({ top: 0x5e5b3d, bottom: 0x56533a, suit: true, shoes: 0x2b2a22 }, shadows);
  soldier.group.position.set(0.4, 0.18, 0.95);
  soldier.group.scale.setScalar(1.05);
  soldier.body.rotation.x = 0.2; // leaning into the run
  plate.add(soldier.group);

  return {
    update(time, raw) {
      const p = (time * 0.45) % 1; // one blast per cycle, in step with the bars
      const e = 1 - (1 - Math.min(1, p * 1.3)) ** 3; // fast burst, then slows
      const fade = 1 - smooth(0.72, 1, p);
      const loud = (0.55 + 0.45 * raw) * BLAST_SIZE;

      for (let j = 0; j < JETS; j++) {
        const len = at(jetDir, j * 4 + 3) * loud;
        for (let k = 0; k < PER_JET; k++) {
          const f = (k + 1) / PER_JET;
          const d = len * f * e;
          jets.set(
            j * PER_JET + k,
            origin.x + at(jetDir, j * 4) * d,
            origin.y + at(jetDir, j * 4 + 1) * d + p * 0.25 * f,
            origin.z + at(jetDir, j * 4 + 2) * d,
            (0.24 + 0.7 * f) * (0.55 + 0.6 * e) * loud,
            (1 - f * 0.3) * fade,
          );
        }
      }
      jets.commit();
      for (let i = 0; i < CORE; i++) {
        const k = i * 4;
        const grow = 0.45 + 0.75 * e;
        core.set(
          i,
          origin.x + at(coreSeed, k) * grow,
          origin.y + 0.15 + at(coreSeed, k + 1) * grow * loud + p * 0.35,
          origin.z + at(coreSeed, k + 2) * grow,
          at(coreSeed, k + 3) * (0.55 + 0.75 * e) * loud,
          0.92 * fade,
        );
      }
      core.commit();
      for (let i = 0; i < DUST; i++) {
        const a = (i / DUST) * Math.PI * 2;
        const r = Math.min(2.3, 0.25 + 2 * e * loud); // the dust stays on the plate
        dust.set(i, origin.x + Math.cos(a) * r, 0.28 + e * 0.12, origin.z + Math.sin(a) * r * 0.75, (0.3 + 0.45 * e) * loud, 0.6 * fade);
      }
      dust.commit();
      const burn = Math.max(0, 1 - p * 2.4);
      for (let i = 0; i < FIRE; i++) {
        const k = i * 4;
        const spread = 0.6 + e * 0.8;
        fire.set(
          i,
          origin.x + at(fireSeed, k) * spread,
          origin.y + at(fireSeed, k + 1) * spread,
          origin.z + at(fireSeed, k + 2) * spread + 0.25,
          at(fireSeed, k + 3) * (0.6 + 0.8 * e) * loud,
          burn * (0.45 + 0.55 * raw),
        );
      }
      fire.commit();
      flash.intensity = 80 * Math.max(0, 1 - p * 3) * (0.3 + 0.7 * raw);

      for (let i = 0; i < DEBRIS; i++) {
        const k = i * 4;
        const t = (p + at(flight, k + 3) * 0.25) % 1;
        h.position.set(origin.x + at(flight, k) * t * loud, Math.max(0.2, 0.6 + at(flight, k + 1) * t * loud - 3.6 * t * t), origin.z + at(flight, k + 2) * t);
        h.rotation.set(t * 9 + i, t * 7, i);
        h.scale.setScalar((0.015 + (i % 5) * 0.008) * (0.6 + raw * 0.5));
        h.updateMatrix();
        debris.setMatrixAt(i, h.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;

      const s = Math.sin(time * 8);
      soldier.legL.rotation.x = -0.75 * s;
      soldier.legR.rotation.x = 0.75 * s;
      soldier.shinL.rotation.x = 0.25 + Math.max(0, -s) * 1.1;
      soldier.shinR.rotation.x = 0.25 + Math.max(0, s) * 1.1;
      soldier.armL.rotation.set(0.6 * s, 0, -0.45);
      soldier.armR.rotation.set(-0.6 * s, 0, 0.45);
      soldier.foreL.rotation.x = -0.9;
      soldier.foreR.rotation.x = -0.9;
      soldier.group.position.y = 0.18 + Math.abs(s) * 0.06;
    },
  };
}

// ---------- The Whisper: two survivors at a floating door as a great liner sinks behind them ----------

const WATER_Y = 0.2;
const wave = (x: number, z: number, t: number): number =>
  0.012 * (Math.sin(x * 3.1 + t * 1.3) + 0.6 * Math.sin(z * 4.3 - t * 1.7) + 0.4 * Math.sin((x + z) * 6 + t * 2.1));

/** A four-funnel ocean liner, about 3.6 long, bow towards +x, waterline at y = 0. */
function buildLiner(shadows: boolean): { ship: Group; funnelTops: Vector3[]; portholes: InstancedMesh } {
  const ship = new Group();
  const L = 3.6;
  const H = 0.46;
  const W = 0.42;
  // Side profile: counter stern on the left, raked bow on the right.
  const profile = new Shape();
  profile.moveTo(-L / 2 + 0.22, -H / 2);
  profile.lineTo(L / 2 - 0.12, -H / 2);
  profile.lineTo(L / 2, H / 2);
  profile.lineTo(-L / 2, H / 2);
  profile.quadraticCurveTo(-L / 2 + 0.02, -H / 2 + 0.05, -L / 2 + 0.22, -H / 2);
  const hullGeometry = new ExtrudeGeometry(profile, { depth: W, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.06, bevelSegments: 3, steps: 1 });
  hullGeometry.translate(0, 0, -W / 2);
  const hull = new Mesh(hullGeometry, mat(0x15161b, 0.45, 0.2));
  // Red anti-fouling below the waterline, white band along the top.
  const keel = new Mesh(new BoxGeometry(L - 0.36, 0.16, W + 0.1), mat(0x7a1d1a, 0.7));
  keel.position.set(0.02, -H / 2 + 0.07, 0);
  const band = new Mesh(new BoxGeometry(L - 0.05, 0.03, W + 0.125), mat(0xe9e4d8, 0.5));
  band.position.y = H / 2 - 0.02;
  ship.add(hull, keel, band);

  const white = mat(0xeee9de, 0.5);
  const deck = new Mesh(new BoxGeometry(L * 0.66, 0.16, W * 0.86), white);
  deck.position.set(0.05, H / 2 + 0.09, 0);
  const upper = new Mesh(new BoxGeometry(L * 0.5, 0.11, W * 0.7), white);
  upper.position.set(0.02, H / 2 + 0.22, 0);
  const bridge = new Mesh(new BoxGeometry(0.16, 0.14, W * 0.9), white);
  bridge.position.set(L * 0.3, H / 2 + 0.25, 0);
  const sternHouse = new Mesh(new BoxGeometry(0.4, 0.1, W * 0.8), white);
  sternHouse.position.set(-L * 0.4, H / 2 + 0.06, 0);
  ship.add(deck, upper, bridge, sternHouse);

  // Four buff funnels with black tops, raked back. The forward one has already gone.
  const buff = mat(0xd09a52, 0.55);
  const black = mat(0x141414, 0.6);
  const funnelTops: Vector3[] = [];
  for (const [i, fx] of [-0.62, -0.18, 0.26].entries()) {
    const funnel = new Group();
    funnel.position.set(fx, H / 2 + 0.26, 0);
    funnel.rotation.z = 0.14;
    const stack = new Mesh(new CylinderGeometry(0.085, 0.09, 0.46, 18), buff);
    stack.scale.z = 0.8;
    stack.position.y = 0.23;
    const cap = new Mesh(new CylinderGeometry(0.087, 0.087, 0.09, 18), black);
    cap.scale.z = 0.8;
    cap.position.y = 0.42;
    funnel.add(stack, cap);
    ship.add(funnel);
    if (i > 0) funnelTops.push(new Vector3(fx - 0.07, H / 2 + 0.74, 0)); // the dummy aft funnel never smoked
  }
  for (const mx of [-1.25, 1.3]) {
    const mast = new Mesh(new CylinderGeometry(0.012, 0.018, 1.05, 6), mat(0x5a4a3a, 0.7));
    mast.position.set(mx, H / 2 + 0.5, 0);
    mast.rotation.z = 0.12;
    ship.add(mast);
  }
  const rail = new Mesh(new BoxGeometry(L * 0.9, 0.015, W + 0.11), mat(0xd9d4c6, 0.5));
  rail.position.y = H / 2 + 0.03;
  ship.add(rail);

  // Lit portholes on the side facing us, and deck lights; a few cabins already dark.
  const rows = 3;
  const cols = 30;
  const portholes = new InstancedMesh(new CircleGeometry(0.017, 8), glow(0xffb85a, 1.2), rows * cols + 16);
  const h = new Object3D();
  const random = seeded(41);
  let n = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const on = random() > 0.12;
      h.position.set(-L / 2 + 0.3 + (c / (cols - 1)) * (L - 0.55), -0.04 + r * 0.1, W / 2 + 0.065);
      h.scale.setScalar(on ? 1 : 0);
      h.updateMatrix();
      portholes.setMatrixAt(n++, h.matrix);
    }
  }
  for (let i = 0; i < 16; i++) {
    h.position.set(-L * 0.32 + (i / 15) * L * 0.62, H / 2 + 0.1 + (i % 2) * 0.13, W * 0.43 + 0.01);
    h.scale.setScalar(1.4);
    h.updateMatrix();
    portholes.setMatrixAt(n++, h.matrix);
  }
  ship.add(portholes);
  // Propellers and rudder at the stern, lifted clear of the water.
  const bronze = mat(0x9c7a3e, 0.35, 0.8);
  for (const pz of [-0.14, 0.14]) {
    const prop = new Mesh(new CylinderGeometry(0.07, 0.07, 0.015, 3), bronze);
    prop.rotation.z = Math.PI / 2;
    prop.position.set(-L / 2 + 0.28, -H / 2 - 0.02, pz);
    ship.add(prop);
  }
  const rudder = new Mesh(new BoxGeometry(0.1, 0.2, 0.02), black);
  rudder.position.set(-L / 2 + 0.2, -H / 2 + 0.02, 0);
  ship.add(rudder);
  castAll(ship, shadows);
  return { ship, funnelTops, portholes };
}

export function buildWhisper(plate: Group, shadows: boolean): SceneSet {
  // Rolling night sea: a disc of small waves, dark and only faintly reflective.
  const waterGeometry = new RingGeometry(0.001, 2.62, 72, 14);
  waterGeometry.rotateX(-Math.PI / 2);
  const waterPos = waterGeometry.getAttribute('position') as BufferAttribute;
  const base = Float32Array.from(waterPos.array as Float32Array);
  const water = new Mesh(waterGeometry, new MeshStandardMaterial({ color: 0x081426, roughness: 0.78, metalness: 0, envMapIntensity: 0.05 }));
  water.position.y = WATER_Y;
  water.receiveShadow = shadows;
  plate.add(water);

  // The liner, bow under, stern rising: centred behind the survivors.
  const { ship, funnelTops } = buildLiner(shadows);
  ship.position.set(0.15, WATER_Y + 0.16, -1.55);
  ship.rotation.set(0, -0.12, -0.3);
  plate.add(ship);
  ship.updateMatrix();
  const shipLight = new PointLight(0xffc77a, 5, 4.5, 2);
  shipLight.position.set(-0.2, 0.9, -1.1);
  plate.add(shipLight);

  // A funnel that has broken away and fallen into the sea by the bow.
  const fallen = new Group();
  const fallenStack = new Mesh(new CylinderGeometry(0.085, 0.09, 0.46, 18), mat(0xd09a52, 0.55));
  const fallenCap = new Mesh(new CylinderGeometry(0.087, 0.087, 0.09, 18), mat(0x141414, 0.6));
  fallenCap.position.y = 0.2;
  fallen.add(fallenStack, fallenCap);
  fallen.position.set(1.95, WATER_Y + 0.02, -0.95);
  fallen.rotation.set(0.3, 0, -1.2);
  plate.add(fallen);

  const puff = puffTexture(9);
  const glowMap = glowTexture();
  // Smoke still leaking from the funnels, drifting aft.
  const SMOKE_PER = 12;
  const smoke = createParticles(funnelTops.length * SMOKE_PER, puff, { shade: 0.4 });
  const tops = funnelTops.map((v) => v.applyMatrix4(ship.matrix));
  for (let i = 0; i < smoke.count; i++) smoke.tint(i, i % 2 ? 0x3c3d44 : 0x55565e);
  // Foam where the bow is going under, and the glow of the lights on the water.
  const FOAM = 22;
  const foam = createParticles(FOAM, puff, { shade: 0.1 });
  const bow = new Vector3(1.05, -0.1, 0.25).applyMatrix4(ship.matrix);
  for (let i = 0; i < FOAM; i++) foam.tint(i, i % 3 ? 0xdbe8ef : 0xa9c7d6);
  const sheen = createParticles(14, glowMap, { additive: true, shade: 0 });
  for (let i = 0; i < sheen.count; i++) {
    sheen.tint(i, 0xffb760);
    sheen.set(i, -1.2 + i * 0.17, WATER_Y + 0.02, -1.05 + (i % 3) * 0.06, 0.16 + (i % 4) * 0.04, 0.18);
  }
  sheen.commit();
  plate.add(smoke.mesh, foam.mesh, sheen.mesh);

  // A lifeboat with a lantern in the distance.
  const boat = new Mesh(new CapsuleGeometry(0.16, 0.5, 4, 12), mat(0xe8e2d4, 0.7));
  boat.rotation.set(0, 0.4, Math.PI / 2);
  boat.scale.set(1, 1, 0.55);
  boat.position.set(-1.75, WATER_Y, -0.9);
  const lantern = new Mesh(new SphereGeometry(0.04, 10, 8), glow(0xffcf7a, 3));
  lantern.position.set(-1.75, WATER_Y + 0.28, -0.9);
  const lanternPost = new Mesh(new CylinderGeometry(0.008, 0.008, 0.22, 4), mat(0x3a3028));
  lanternPost.position.set(-1.75, WATER_Y + 0.15, -0.9);
  const lanternGlow = createParticles(1, glowMap, { additive: true, shade: 0 });
  lanternGlow.tint(0, 0xffcf7a);
  lanternGlow.set(0, -1.75, WATER_Y + 0.28, -0.9, 0.5, 0.5);
  lanternGlow.commit();
  plate.add(boat, lantern, lanternPost, lanternGlow.mesh);

  // Floating wreckage: planks and deck chairs.
  const random = seeded(23);
  const plankCount = 12;
  const planks = new InstancedMesh(new BoxGeometry(0.34, 0.035, 0.09), mat(0x5a4130, 0.85), plankCount);
  const drift = new Float32Array(plankCount * 3);
  for (let i = 0; i < plankCount; i++) {
    const a = random() * Math.PI * 2;
    const r = 1 + random() * 1.4;
    drift.set([Math.cos(a) * r, Math.sin(a) * r * 0.8 + 0.4, random() * Math.PI], i * 3);
  }
  plate.add(planks);

  // The carved door, her lying on it in a life vest, him in the water holding on.
  const raft = new Group();
  const wood = mat(0x6e4b31, 0.7);
  const door = new Mesh(new RoundedBoxGeometry(1.5, 0.08, 0.72, 2, 0.02), wood);
  door.receiveShadow = shadows;
  raft.add(door);
  for (const [x, z, w, d] of [
    [-0.4, 0, 0.5, 0.5],
    [0.32, 0, 0.6, 0.5],
  ] as const) {
    const panel = new Mesh(new RoundedBoxGeometry(w, 0.02, d, 2, 0.01), mat(0x5c3d26, 0.75));
    panel.position.set(x, 0.045, z);
    raft.add(panel);
  }
  castAll(door, shadows);
  raft.position.set(0.25, WATER_Y + 0.02, 0.35);
  plate.add(raft);

  const her = createFigure({ top: 0xe9dfc4, bottom: 0x1e2340, hair: 0x8a3a1e, longHair: true, skin: 0xe6c3a8, shoes: 0x1e2340 }, shadows);
  her.group.rotation.z = Math.PI / 2; // lying along the door, head towards him
  her.group.position.set(0.62, 0.15, 0);
  her.group.scale.setScalar(0.85);
  her.armR.rotation.z = Math.PI - 0.15; // reaching past her head to hold his hand
  her.armL.rotation.z = Math.PI - 0.45;
  her.foreL.rotation.z = 0.4;
  raft.add(her.group);
  const vest = new Mesh(new RoundedBoxGeometry(0.28, 0.3, 0.24, 2, 0.06), mat(0xe6dcc0, 0.9));
  vest.position.y = HIP + 0.28;
  her.body.add(vest);

  const him = createFigure({ top: 0xe8e4da, bottom: 0x2b2a30, hair: 0x6b4a2a, skin: 0xe2bda0 }, shadows);
  him.group.rotation.y = Math.PI / 2; // facing the door
  him.group.position.set(-0.85, -0.74, 0.4);
  him.armL.rotation.x = -1.35;
  him.armR.rotation.x = -1.35;
  him.foreL.rotation.x = -0.25;
  him.foreR.rotation.x = -0.25;
  plate.add(him.group);

  const h = new Object3D();
  return {
    update(time) {
      for (let i = 0; i < waterPos.count; i++) {
        const x = at(base, i * 3);
        const z = at(base, i * 3 + 2);
        waterPos.setY(i, wave(x, z, time));
      }
      waterPos.needsUpdate = true;
      waterGeometry.computeVertexNormals();

      raft.position.y = WATER_Y + 0.03 + wave(0.25, 0.35, time);
      raft.rotation.z = Math.sin(time * 0.8) * 0.03;
      raft.rotation.x = Math.sin(time * 0.6) * 0.02;
      him.group.position.y = -0.74 + wave(-0.85, 0.4, time);
      for (let i = 0; i < plankCount; i++) {
        const x = at(drift, i * 3);
        const z = at(drift, i * 3 + 1);
        h.position.set(x, WATER_Y + 0.01 + wave(x, z, time), z);
        h.rotation.set(0, at(drift, i * 3 + 2) + time * 0.03, 0);
        h.updateMatrix();
        planks.setMatrixAt(i, h.matrix);
      }
      planks.instanceMatrix.needsUpdate = true;

      tops.forEach((top, f) => {
        for (let k = 0; k < SMOKE_PER; k++) {
          const t = (time * 0.12 + k / SMOKE_PER + f * 0.37) % 1;
          smoke.set(f * SMOKE_PER + k, top.x - t * 0.7, top.y + t * 0.9, top.z - t * 0.1, 0.1 + t * 0.4, 0.55 * (1 - t) * Math.min(1, t * 6));
        }
      });
      smoke.commit();
      for (let i = 0; i < FOAM; i++) {
        const t = (time * 0.35 + i / FOAM) % 1;
        const a = (i / FOAM) * Math.PI * 2;
        foam.set(i, bow.x + Math.cos(a) * (0.15 + t * 0.35), WATER_Y + 0.04 + t * 0.06, bow.z + Math.sin(a) * 0.25 + 0.15, 0.12 + t * 0.18, 0.7 * (1 - t));
      }
      foam.commit();
      shipLight.intensity = 4.5 + Math.sin(time * 7) * 0.3 * Math.sin(time * 1.3); // flickering power
    },
  };
}
