import { Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { easeInOut, reducedMotion } from '../core/dom';
import { percentToLufs } from '../model/levels';
import { COLORS } from './orb';
import { createPart, type Part } from './parts';
import { createStage } from './stage';

/** Shared with the page script. */
export interface BoardState {
  /** The part whose chapter is on screen (`dial`, `leveller`, `bypass`, ...). */
  part: string;
  /** Target volume in percent (20–100). */
  target: number;
  bypass: boolean;
  changed: () => void;
}

const BOARD_WIDTH = 8;
const BOARD_DEPTH = 4.2;
const SLAB_HEIGHT = 0.3;
const FLIP_MS = 900;
const LEAN = 0.12; // radians of horizontal turn towards the pointer
const DAMPING = 5;
const TILT_X = 0.42; // fixed viewing angle
const TILT_Y = -0.3;

/** Scene background per part group, matched to the page's gradients. */
const BACKDROPS: Record<string, string> = {
  calm: '#2c2672',
  loud: '#6e2a10',
  teal: '#0d4a5e',
  slate: '#22273a',
};
const GROUP_OF: Record<string, string> = {
  intro: 'calm',
  dial: 'teal',
  leveller: 'loud',
  boost: 'teal',
  limiter: 'loud',
  bypass: 'slate',
  pause: 'slate',
  site: 'teal',
  compat: 'calm',
  shortcut: 'calm',
  end: 'calm',
};

/** The hero and closing screens show all nine parts at once. */
const objectFor = (part: string): string => (part === 'intro' || part === 'end' ? 'tray' : part);

export function startBoard(canvas: HTMLCanvasElement, state: BoardState): void {
  const stage = createStage(canvas, { fov: 34, smallFov: 48, background: BACKDROPS.calm ?? '#2c2672' });
  if (!stage) return;
  const { scene, camera, small } = stage;
  const sky = scene.background as Color;
  const backdrops = new Map(Object.entries(BACKDROPS).map(([key, hex]) => [key, new Color(hex)]));

  scene.add(new HemisphereLight(0xf0eeff, 0x2a2350, 1.3));
  const sun = new DirectionalLight(0xfff1dc, 2.2);
  sun.position.set(4, 10, 6);
  sun.castShadow = !small;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
  scene.add(sun);

  const rig = new Group(); // placement on the page
  const lean = new Group(); // follows the pointer
  const board = new Group(); // spins horizontally between parts
  rig.add(lean);
  lean.add(board);
  lean.rotation.set(TILT_X, TILT_Y, 0);
  scene.add(rig);

  const slab = new Mesh(new RoundedBoxGeometry(BOARD_WIDTH, SLAB_HEIGHT, BOARD_DEPTH, 3, 0.12), new MeshStandardMaterial({ color: COLORS.paper, roughness: 0.75 }));
  slab.receiveShadow = !small;
  slab.castShadow = !small;
  board.add(slab);
  const stand = new Group();
  stand.position.y = SLAB_HEIGHT / 2;
  board.add(stand);

  // Each part's object is built the first time it is needed.
  const objects = new Map<string, Part>();
  let current: Part | undefined;
  let shownKey = '';
  const show = (key: string): void => {
    let next = objects.get(key);
    if (!next) {
      next = createPart(key, small);
      objects.set(key, next);
      stand.add(next.group);
    }
    if (current) current.group.visible = false;
    next.group.visible = true;
    current = next;
    shownKey = key;
  };
  show(objectFor(state.part));

  // ---------- Pointer lean (horizontal only) ----------
  let pointerX = 0;
  if (!reducedMotion) {
    addEventListener(
      'pointermove',
      (event) => {
        pointerX = event.clientX / innerWidth - 0.5;
      },
      { passive: true },
    );
  }

  let flipStart = -Infinity;
  let clock = 0;
  let wide = innerWidth > 900;
  stage.onResize((width) => {
    wide = width > 900;
    camera.position.set(0, 5, 15);
    camera.lookAt(0, 0.2, 0);
  });

  stage.onFrame((dt) => {
    const now = performance.now();
    const wanted = objectFor(state.part);
    if (reducedMotion) {
      if (wanted !== shownKey) show(wanted);
    } else {
      // The board spins once; the object is swapped while it faces away.
      if (wanted !== shownKey && now - flipStart >= FLIP_MS) flipStart = now;
      const spin = Math.min(1, (now - flipStart) / FLIP_MS);
      if (wanted !== shownKey && spin >= 0.5) show(wanted);
      board.rotation.y = spin < 1 ? easeInOut(spin) * Math.PI * 2 : 0; // horizontal spin only
    }

    const follow = reducedMotion ? 1 : 1 - Math.exp(-dt * DAMPING);
    rig.position.set(wide ? 3 : 0, wide ? 0 : 2.2, 0); // fixed: the board never moves up or down
    lean.rotation.y += (TILT_Y + pointerX * LEAN - lean.rotation.y) * follow;

    if (!reducedMotion) clock += dt;
    current?.update({ clock, follow, target: state.target, targetLufs: percentToLufs(state.target), bypass: state.bypass });

    const backdrop = backdrops.get(GROUP_OF[state.part] ?? 'calm');
    if (backdrop) sky.lerp(backdrop, follow * 0.5);
  });

  if (reducedMotion) state.changed = () => stage.requestRender();
  addEventListener('pagehide', () => stage.dispose(), { once: true });
}
