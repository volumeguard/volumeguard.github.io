import {
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PointLight,
  RepeatWrapping,
  RingGeometry,
  Shape,
  SRGBColorSpace,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferAttribute,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { billowTexture, createParticles, glowTexture, puffTexture } from './particles';
import { seeded } from './random';

/** Explosions per second in The Blast; the bars use the same rate to stay in step with the picture. */
export const BLAST_RATE = 0.3;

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
  const skin = mat(style.skin ?? 0xc68a64, 0.55);
  const top = mat(style.top, 0.6);
  const bottom = mat(style.bottom, 0.75);

  const torso = capsule(0.12, 0.22, top, 0.27);
  torso.scale.set(1.18, 1, 0.78);
  const pelvis = capsule(0.1, 0.08, bottom, 0.05);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(1, 1, 0.8);
  body.add(torso, pelvis);

  {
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
  const hand = new SphereGeometry(0.038, 10, 8);
  const arm = (side: number): [Group, Group] => {
    const upper = new Group();
    upper.position.set(side * 0.165, 0.42, 0);
    upper.add(capsule(0.042, 0.15, sleeve, -0.1));
    const fore = new Group();
    fore.position.y = -0.2;
    fore.add(capsule(0.036, 0.14, sleeve, -0.09));
    const palm = new Mesh(hand, skin);
    palm.position.y = -0.2;
    fore.add(palm);
    upper.add(fore);
    body.add(upper);
    return [upper, fore];
  };
  const [armL, foreL] = arm(-1);
  const [armR, foreR] = arm(1);

  const shoe = new RoundedBoxGeometry(0.09, 0.06, 0.16, 2, 0.02);
  const leg = (side: number): [Group, Group] => {
    const thigh = new Group();
    thigh.position.set(side * 0.075, HIP, 0);
    thigh.add(capsule(0.058, 0.14, bottom, -0.12));
    const shin = new Group();
    shin.position.y = -0.24;
    shin.add(capsule(0.048, 0.14, bottom, -0.11));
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

// ---------- The EOD bomb suit: olive quilted padding, black plates, a flared collar and a visored helmet ----------

let fabricMaterial: MeshStandardMaterial | undefined;

/** Olive padded fabric: puffy quilted bands with stitched seams, a ripstop speckle and a little dirt. */
function suitFabric(): MeshStandardMaterial {
  if (fabricMaterial) return fabricMaterial;
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const g = canvas.getContext('2d');
  if (g) {
    g.fillStyle = '#464f2f';
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 128) {
      const band = g.createLinearGradient(0, y, 0, y + 128); // each quilted band is lit in the middle, dark at the seams
      band.addColorStop(0, 'rgba(0,0,0,0.5)');
      band.addColorStop(0.16, 'rgba(0,0,0,0)');
      band.addColorStop(0.55, 'rgba(255,255,225,0.16)');
      band.addColorStop(0.9, 'rgba(0,0,0,0.06)');
      band.addColorStop(1, 'rgba(0,0,0,0.5)');
      g.fillStyle = band;
      g.fillRect(0, y, s, 128);
    }
    g.strokeStyle = 'rgba(18,20,8,0.75)';
    g.lineWidth = 2;
    g.setLineDash([7, 4]);
    for (let y = 0; y < s; y += 128) {
      g.beginPath();
      g.moveTo(0, y + 1);
      g.lineTo(s, y + 1);
      g.stroke();
    }
    g.setLineDash([]);
    const random = seeded(9);
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = random() > 0.5 ? `rgba(0,0,0,${0.05 + random() * 0.08})` : `rgba(255,255,235,${0.04 + random() * 0.07})`;
      g.fillRect(random() * s, random() * s, 1 + random() * 2, 1);
    }
    for (let i = 0; i < 9; i++) {
      const x = random() * s;
      const y = random() * s;
      const smudge = g.createRadialGradient(x, y, 0, x, y, 20 + random() * 30);
      smudge.addColorStop(0, 'rgba(96,78,50,0.22)');
      smudge.addColorStop(1, 'rgba(96,78,50,0)');
      g.fillStyle = smudge;
      g.fillRect(0, 0, s, s);
    }
  }
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.wrapS = map.wrapT = RepeatWrapping;
  map.anisotropy = 4;
  fabricMaterial = new MeshStandardMaterial({ color: 0xa0a0a0, map, bumpMap: map, bumpScale: 1, roughness: 0.93 });
  return fabricMaterial;
}

/** About 1.4 units tall, origin at the feet, facing +z. Limbs are pivots, like `createFigure`. */
function createBombSuit(shadows: boolean): Figure {
  const group = new Group();
  const body = new Group();
  body.position.y = HIP;
  group.add(body);
  const fabric = suitFabric();
  const padding = mat(0x2f3523, 0.92);
  const black = mat(0x15171b, 0.55, 0.15);
  const glove = mat(0xa8935f, 0.85);
  const boot = mat(0x6c7175, 0.8);
  const navy = new MeshStandardMaterial({ color: 0x141a2c, roughness: 0.22, metalness: 0.35, side: DoubleSide });
  const glass = new MeshStandardMaterial({ color: 0x1a2744, roughness: 0.05, metalness: 0.6, transparent: true, opacity: 0.42 });
  const band = new TorusGeometry(1, 0.14, 6, 20); // a quilting ring, scaled to each limb
  const put = <T extends Object3D>(object: T, x: number, y: number, z: number): T => {
    object.position.set(x, y, z);
    return object;
  };

  const rings = (parent: Group, radius: number, ys: readonly number[]): void => {
    for (const y of ys) {
      const ring = new Mesh(band, padding);
      ring.rotation.x = Math.PI / 2;
      ring.scale.setScalar(radius);
      ring.position.y = y;
      parent.add(ring);
    }
  };

  // Torso, belt and the black front and back plates with their pouches.
  const rounded = (w: number, h: number, d: number, material: Material, r = 0.04): Mesh => new Mesh(new RoundedBoxGeometry(w, h, d, 3, r), material);
  const torso = rounded(0.4, 0.44, 0.27, fabric, 0.07);
  torso.position.y = 0.27;
  const pelvis = rounded(0.38, 0.16, 0.26, fabric, 0.06);
  pelvis.position.y = 0.02;
  const belt = rounded(0.42, 0.05, 0.29, padding, 0.02);
  belt.position.y = 0.1;
  const flap = rounded(0.2, 0.22, 0.04, fabric, 0.02);
  flap.position.set(0, -0.05, 0.14);
  flap.rotation.x = 0.1;
  const chest = rounded(0.3, 0.27, 0.05, black, 0.03);
  chest.position.set(0, 0.32, 0.16);
  const backPlate = rounded(0.3, 0.3, 0.05, black, 0.03);
  backPlate.position.set(0, 0.31, -0.16);
  body.add(torso, pelvis, belt, flap, chest, backPlate);
  for (const x of [-0.09, 0, 0.09]) {
    const pouch = rounded(0.08, 0.07, 0.04, padding, 0.015);
    pouch.position.set(x, 0.24, 0.2);
    body.add(pouch);
  }
  for (const x of [-0.12, 0.12]) {
    const strap = rounded(0.03, 0.3, 0.02, padding, 0.01);
    strap.position.set(x, 0.42, 0.14);
    strap.rotation.z = x > 0 ? -0.2 : 0.2;
    body.add(strap);
  }

  // Shoulders and the big flared collar that stands round the helmet.
  for (const side of [-1, 1]) {
    const shoulder = new Mesh(new SphereGeometry(0.115, 20, 14), fabric);
    shoulder.scale.set(1, 0.9, 1);
    shoulder.position.set(side * 0.235, 0.44, 0);
    body.add(shoulder);
  }
  const collar = new Mesh(
    new LatheGeometry([new Vector2(0.15, 0), new Vector2(0.19, 0.05), new Vector2(0.26, 0.15), new Vector2(0.3, 0.2)], 36),
    new MeshStandardMaterial({ color: 0xa0a0a0, map: fabric.map, bumpMap: fabric.bumpMap, bumpScale: 1, roughness: 0.93, side: DoubleSide }),
  );
  collar.position.set(0, 0.47, 0.02);
  collar.rotation.x = -0.14;
  collar.scale.z = 1.12;
  const collarRim = new Mesh(new TorusGeometry(0.3, 0.022, 8, 40), padding);
  collarRim.rotation.x = Math.PI / 2;
  collarRim.position.y = 0.2;
  collar.add(collarRim);
  body.add(collar);

  // Helmet: a glossy navy shell with an open window, smoky glass over a face, and goggles on top.
  const helmet = new Group();
  helmet.position.set(0, 0.66, 0.0);
  helmet.scale.set(1, 1.05, 1.08);
  const R = 0.17;
  helmet.add(
    new Mesh(new SphereGeometry(R, 40, 28, Math.PI / 2 + 0.85, Math.PI * 2 - 1.7), navy),
    new Mesh(new SphereGeometry(R, 40, 12, 0, Math.PI * 2, 0, 0.95), navy),
    new Mesh(new SphereGeometry(R, 40, 12, 0, Math.PI * 2, 2.2, Math.PI - 2.2), navy),
    new Mesh(new SphereGeometry(R * 1.01, 28, 16, Math.PI / 2 - 0.85, 1.7, 0.95, 1.25), glass),
  );
  const face = new Mesh(new SphereGeometry(0.082, 20, 14), mat(0xd2a07c, 0.55));
  face.scale.set(0.95, 1.12, 0.9);
  face.position.set(0, -0.005, 0.045);
  const brow = rounded(0.15, 0.025, 0.05, black, 0.01);
  brow.position.set(0, 0.035, 0.1);
  helmet.add(face, brow);
  for (const side of [-1, 1]) {
    const lens = new Mesh(new CylinderGeometry(0.043, 0.043, 0.045, 20), mat(0x0c0d10, 0.15, 0.6));
    lens.position.set(side * 0.058, 0.158, 0.085);
    lens.rotation.x = 0.95;
    const ear = new Mesh(new CylinderGeometry(0.05, 0.05, 0.04, 16), black);
    ear.rotation.z = Math.PI / 2;
    ear.position.set(side * 0.172, 0, 0);
    helmet.add(lens, ear);
  }
  const strap = rounded(0.17, 0.028, 0.055, black, 0.01);
  strap.position.set(0, 0.16, 0.085);
  strap.rotation.x = 0.95;
  helmet.add(strap);
  body.add(helmet);

  // Arms: thick quilted sleeves with ringed padding and tan gloves.
  const arm = (side: number): [Group, Group] => {
    const upper = new Group();
    upper.position.set(side * 0.235, 0.43, 0);
    upper.add(put(new Mesh(new CapsuleGeometry(0.08, 0.14, 4, 12), fabric), 0, -0.12, 0));
    rings(upper, 0.083, [-0.2]);
    const fore = new Group();
    fore.position.y = -0.27;
    fore.add(put(new Mesh(new CapsuleGeometry(0.07, 0.12, 4, 12), fabric), 0, -0.1, 0));
    rings(fore, 0.073, [-0.18]);
    const hand = rounded(0.1, 0.1, 0.085, glove, 0.035);
    hand.position.y = -0.24;
    const thumb = new Mesh(new CapsuleGeometry(0.02, 0.04, 3, 8), glove);
    thumb.position.set(-side * 0.05, -0.22, 0.03);
    fore.add(hand, thumb);
    upper.add(fore);
    body.add(upper);
    return [upper, fore];
  };
  const [armL, foreL] = arm(-1);
  const [armR, foreR] = arm(1);

  // Legs: padded trousers with dark knee guards and grey overshoes.
  const leg = (side: number): [Group, Group] => {
    const thigh = new Group();
    thigh.position.set(side * 0.1, HIP, 0);
    thigh.add(put(new Mesh(new CapsuleGeometry(0.105, 0.1, 4, 12), fabric), 0, -0.14, 0));
    rings(thigh, 0.108, [-0.24]);
    const shin = new Group();
    shin.position.y = -0.27;
    shin.add(put(new Mesh(new CapsuleGeometry(0.09, 0.08, 4, 12), fabric), 0, -0.1, 0));
    rings(shin, 0.093, [-0.16]);
    const knee = rounded(0.17, 0.15, 0.09, padding, 0.04);
    knee.position.set(0, 0.0, 0.085);
    const shoe = rounded(0.15, 0.1, 0.27, boot, 0.04);
    shoe.position.set(0, -0.21, 0.045);
    const sole = rounded(0.16, 0.03, 0.28, black, 0.012);
    sole.position.set(0, -0.245, 0.045);
    shin.add(knee, shoe, sole);
    thigh.add(shin);
    group.add(thigh);
    return [thigh, shin];
  };
  const [legL, shinL] = leg(-1);
  const [legR, shinR] = leg(1);

  castAll(group, shadows);
  return { group, body, armL, armR, foreL, foreR, legL, legR, shinL, shinR };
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

  // ----- The explosion: a fast burst of dust fingers, then a slow billow -----
  const BLAST_SIZE = 1.15; // scales every plume, puff, flame and debris arc
  const origin = new Vector3(-0.3, 0.2, -0.55);
  const billowA = billowTexture(5);
  const billowB = billowTexture(17);
  const fireMap = glowTexture();
  const tone = (dark: number, light: number, k: number): Color => new Color(dark).lerp(new Color(light), Math.min(1, Math.max(0, k)));

  // Plumes: tall fingers of dust thrown up and out in a fan, each a chain of lit puffs, dark at the root.
  const JETS = 26;
  const PER_JET = 16;
  const plumes = createParticles(JETS * PER_JET, billowA, { shade: 0.15 });
  const jetDir = new Float32Array(JETS * 4);
  for (let j = 0; j < JETS; j++) {
    const fan = ((j + random() * 0.6) / (JETS - 1) - 0.5) * 2.7; // radians from vertical
    const dir = new Vector3(Math.sin(fan), Math.cos(fan), (random() - 0.75) * 0.8).normalize(); // mostly away from the camera
    const reach = (1.1 + random() * 1.9) * (1.15 - (0.4 * Math.abs(fan)) / 1.35); // central fingers are the tallest
    jetDir.set([dir.x, dir.y, dir.z, reach], j * 4);
    for (let k = 0; k < PER_JET; k++) plumes.tint(j * PER_JET + k, tone(0xa59a82, 0xf6eedd, ((k + 1) / PER_JET) * 0.7 + random() * 0.3));
  }
  // The dense dark column boiling up from the crater.
  const CORE = 44;
  const core = createParticles(CORE, billowB, { shade: 0.2 });
  const coreSeed = new Float32Array(CORE * 4);
  for (let i = 0; i < CORE; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 0.55;
    coreSeed.set([Math.cos(a) * r, random(), Math.sin(a) * r * 0.7, 0.55 + random() * 0.5], i * 4);
    core.tint(i, tone(0xa89e88, 0xeee5d2, random()));
  }
  // Dust rolling out along the ground.
  const GROUND = 36;
  const rolling = createParticles(GROUND, billowB, { shade: 0.1 });
  const rollSeed = new Float32Array(GROUND * 3);
  for (let i = 0; i < GROUND; i++) {
    rollSeed.set([(i / GROUND) * Math.PI * 2 + random() * 0.3, 0.75 + random() * 0.25, random()], i * 3);
    rolling.tint(i, i % 2 ? 0xcfbfa3 : 0xbdae93);
  }
  // Fire: additive glow, white-hot in the middle, brief.
  const FIRE = 24;
  const fire = createParticles(FIRE, fireMap, { additive: true, shade: 0 });
  const fireSeed = new Float32Array(FIRE * 4);
  for (let i = 0; i < FIRE; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * 0.4;
    fireSeed.set([Math.cos(a) * r, 0.1 + random() * 1.2, Math.sin(a) * r * 0.5, 0.3 + random() * 0.6], i * 4);
    fire.tint(i, [0xff7a1f, 0xffb43a, 0xffe08a, 0xfff4d6][i % 4] ?? 0xff7a1f);
  }
  plate.add(rolling.mesh, plumes.mesh, core.mesh, fire.mesh);

  // Scorched crater and the shockwave ring that races out of it.
  const scorch = new Mesh(new CircleGeometry(1.2, 40), new MeshBasicMaterial({ color: 0x4a3f2e, transparent: true, opacity: 0.35, depthWrite: false }));
  scorch.rotation.x = -Math.PI / 2;
  scorch.position.set(origin.x, 0.192, origin.z);
  const shock = new Mesh(new RingGeometry(0.92, 1, 72), new MeshBasicMaterial({ color: 0xf1e6d0, transparent: true, opacity: 0, depthWrite: false }));
  shock.rotation.x = -Math.PI / 2;
  shock.position.set(origin.x, 0.23, origin.z);
  plate.add(scorch, shock);

  const flash = new PointLight(0xffa24a, 0, 14, 2);
  flash.position.set(origin.x, 1, origin.z);
  plate.add(flash);

  // Debris: dirt, stones and splinters thrown up and out, landing on the street.
  const DEBRIS = 110;
  const debris = new InstancedMesh(new DodecahedronGeometry(1, 0), mat(0xffffff, 0.9), DEBRIS);
  const flight = new Float32Array(DEBRIS * 4);
  const chunkColors = [0x34402a, 0x4a3b2c, 0x1d1c1a, 0x6a5d48];
  for (let i = 0; i < DEBRIS; i++) {
    const a = random() * Math.PI * 2;
    const speed = 0.5 + random() * 1.4;
    flight.set([Math.cos(a) * speed, 2 + random() * 3.2, Math.sin(a) * speed * 0.7, random()], i * 4);
    debris.setColorAt(i, new Color(chunkColors[i % chunkColors.length] ?? 0x34402a));
  }
  debris.frustumCulled = false;
  debris.castShadow = shadows;
  plate.add(debris);

  // The soldier in the bomb suit, running towards us.
  const soldier = createBombSuit(shadows);
  soldier.group.position.set(0.55, 0.18, 1.15);
  soldier.group.scale.setScalar(0.92);
  soldier.body.rotation.x = 0.16; // leaning into the run
  plate.add(soldier.group);

  return {
    update(time, raw) {
      const p = (time * BLAST_RATE) % 1; // one blast per cycle, in step with the bars
      const e = 1 - (1 - Math.min(1, p * 4)) ** 3; // fast burst, then it settles
      const rise = smooth(0, 1, p); // the slow billow
      const fade = 1 - smooth(0.62, 1, p);
      const loud = (0.55 + 0.45 * raw) * BLAST_SIZE;

      for (let j = 0; j < JETS; j++) {
        const dx = at(jetDir, j * 4);
        const dy = at(jetDir, j * 4 + 1);
        const dz = at(jetDir, j * 4 + 2);
        const reach = at(jetDir, j * 4 + 3) * loud;
        for (let k = 0; k < PER_JET; k++) {
          const f = (k + 1) / PER_JET;
          const d = reach * f * e;
          const sway = Math.sin(f * 6 + j) * 0.05 * f * e;
          plumes.set(
            j * PER_JET + k,
            origin.x + dx * d + sway,
            origin.y + dy * d - (1 - dy) * 0.5 * f * f * rise + rise * 0.3 * f,
            origin.z + dz * d,
            (0.7 - 0.36 * f) * (0.5 + 0.55 * e + 0.5 * rise) * loud,
            (0.9 - 0.3 * f) * fade * Math.min(1, e * 6),
          );
        }
      }
      plumes.commit();
      for (let i = 0; i < CORE; i++) {
        const k = i * 4;
        core.set(
          i,
          origin.x + at(coreSeed, k) * (0.5 + 0.8 * e),
          origin.y + 0.15 + at(coreSeed, k + 1) * (0.35 + 0.9 * rise + 0.3 * e) * loud + rise * 0.5,
          origin.z + at(coreSeed, k + 2) * (0.5 + 0.8 * e),
          at(coreSeed, k + 3) * (0.5 + 0.6 * e) * loud,
          0.7 * fade * Math.min(1, e * 6),
        );
      }
      core.commit();
      for (let i = 0; i < GROUND; i++) {
        const k = i * 3;
        const a = at(rollSeed, k);
        const r = Math.min(2.3, 0.2 + 2.1 * e * loud) * at(rollSeed, k + 1);
        rolling.set(i, origin.x + Math.cos(a) * r, 0.27 + (0.1 + 0.2 * rise) * at(rollSeed, k + 2), origin.z + Math.sin(a) * r * (Math.sin(a) > 0 ? 0.3 : 0.75), (0.35 + 0.55 * e) * loud * 0.8, 0.6 * fade * (1 - rise * 0.4));
      }
      rolling.commit();
      const burn = Math.max(0, 1 - p * 5);
      for (let i = 0; i < FIRE; i++) {
        const k = i * 4;
        const spread = 0.5 + e * 0.9;
        fire.set(
          i,
          origin.x + at(fireSeed, k) * spread,
          origin.y + at(fireSeed, k + 1) * spread * loud * 0.8,
          origin.z + at(fireSeed, k + 2) * spread + 0.2,
          at(fireSeed, k + 3) * (0.5 + e) * loud,
          burn * (0.4 + 0.6 * raw),
        );
      }
      fire.commit();
      flash.intensity = 160 * Math.max(0, 1 - p * 8) * (0.3 + 0.7 * raw);
      scorch.scale.setScalar(0.2 + 0.8 * e);
      (scorch.material as MeshBasicMaterial).opacity = 0.38 * (1 - smooth(0.85, 1, p));
      shock.scale.setScalar(0.3 + 2.6 * e);
      (shock.material as MeshBasicMaterial).opacity = (1 - e) ** 1.5 * 0.55 * (0.4 + 0.6 * raw);

      for (let i = 0; i < DEBRIS; i++) {
        const k = i * 4;
        const t = Math.max(0, p - at(flight, k + 3) * 0.05) * 3;
        const airborne = (2 * at(flight, k + 1)) / 3.4; // how long it stays in the air
        const tx = Math.min(t, airborne);
        h.position.set(
          origin.x + at(flight, k) * tx * loud * 0.7,
          Math.max(0.2, 0.4 + at(flight, k + 1) * t - 1.7 * t * t),
          origin.z + at(flight, k + 2) * tx * loud * 0.7,
        );
        h.rotation.set(tx * 9 + i, tx * 7, i);
        h.scale.setScalar((0.012 + (i % 6) * 0.008) * (0.6 + raw * 0.5) * (1 - smooth(0.7, 0.95, p)) * (p < 0.001 ? 0 : 1));
        h.updateMatrix();
        debris.setMatrixAt(i, h.matrix);
      }
      debris.instanceMatrix.needsUpdate = true;

      // A heavy run in a padded suit: long strides, arms out for balance.
      const s = Math.sin(time * 6.5);
      soldier.legL.rotation.x = -0.7 * s;
      soldier.legR.rotation.x = 0.7 * s;
      soldier.shinL.rotation.x = 0.3 + Math.max(0, -s) * 1.0;
      soldier.shinR.rotation.x = 0.3 + Math.max(0, s) * 1.0;
      soldier.armL.rotation.set(0.5 * s, 0, -0.62);
      soldier.armR.rotation.set(-0.5 * s, 0, 0.62);
      soldier.foreL.rotation.x = -0.55;
      soldier.foreR.rotation.x = -0.55;
      soldier.group.position.y = 0.18 + Math.abs(s) * 0.05;
      soldier.group.rotation.z = s * 0.03;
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
