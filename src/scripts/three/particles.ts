import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
} from 'three';
import { seeded } from './random';

/**
 * Camera-facing soft particles (smoke, fire, dust, glitter) in one draw call.
 * Write per-frame values with `set`, then call `commit`.
 */
export interface Particles {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly count: number;
  set(i: number, x: number, y: number, z: number, size: number, alpha: number): void;
  tint(i: number, color: Color | number): void;
  commit(): void;
}

const vertexShader = /* glsl */ `
attribute vec3 aPos;
attribute float aSize;
attribute float aAlpha;
attribute float aSpin;
attribute vec3 aTint;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  vTint = aTint;
  vec4 mv = modelViewMatrix * vec4(aPos, 1.0);
  float c = cos(aSpin), s = sin(aSpin);
  mv.xy += mat2(c, s, -s, c) * position.xy * aSize;
  gl_Position = projectionMatrix * mv;
}`;

const fragmentShader = /* glsl */ `
uniform sampler2D map;
uniform float shade;
varying vec2 vUv;
varying float vAlpha;
varying vec3 vTint;
void main() {
  vec4 t = texture2D(map, vUv);
  // Fake top light: puffs are brighter on top and darker underneath, which reads as volume.
  float light = mix(1.0 - shade, 1.0 + shade * 0.5, vUv.y);
  gl_FragColor = vec4(vTint * t.rgb * light, t.a * vAlpha);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function createParticles(count: number, map: Texture, options: { additive?: boolean; shade?: number } = {}): Particles {
  const geometry = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(1, 1);
  geometry.index = plane.index;
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setAttribute('uv', plane.getAttribute('uv'));
  geometry.instanceCount = count;
  const pos = new InstancedBufferAttribute(new Float32Array(count * 3), 3);
  const size = new InstancedBufferAttribute(new Float32Array(count), 1);
  const alpha = new InstancedBufferAttribute(new Float32Array(count), 1);
  const tints = new InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
  const spin = new Float32Array(count);
  const random = seeded(count * 31 + 5);
  for (let i = 0; i < count; i++) spin[i] = random() * Math.PI * 2;
  geometry.setAttribute('aPos', pos);
  geometry.setAttribute('aSize', size);
  geometry.setAttribute('aAlpha', alpha);
  geometry.setAttribute('aTint', tints);
  geometry.setAttribute('aSpin', new InstancedBufferAttribute(spin, 1));
  const material = new ShaderMaterial({
    uniforms: { map: { value: map }, shade: { value: options.shade ?? 0.35 } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: options.additive ? AdditiveBlending : NormalBlending,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false; // positions live in attributes, so the bounding sphere is meaningless
  const color = new Color();
  return {
    mesh,
    count,
    set(i, x, y, z, s, a) {
      pos.setXYZ(i, x, y, z);
      size.setX(i, s);
      alpha.setX(i, a);
    },
    tint(i, c) {
      color.set(c);
      tints.setXYZ(i, color.r, color.g, color.b);
      tints.needsUpdate = true;
    },
    commit() {
      pos.needsUpdate = true;
      size.needsUpdate = true;
      alpha.needsUpdate = true;
    },
  };
}

/** A soft, lumpy cloud puff: many overlapping blurred blobs inside a round falloff. */
export function puffTexture(seed = 3): Texture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const g = canvas.getContext('2d');
  if (!g) return new CanvasTexture(canvas);
  const random = seeded(seed);
  for (let i = 0; i < 46; i++) {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * s * 0.28;
    const x = s / 2 + Math.cos(a) * r;
    const y = s / 2 + Math.sin(a) * r;
    const radius = s * (0.08 + random() * 0.16);
    const shade = 200 + Math.floor(random() * 55);
    const blob = g.createRadialGradient(x, y, 0, x, y, radius);
    blob.addColorStop(0, `rgba(${shade},${shade},${shade},0.55)`);
    blob.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
    g.fillStyle = blob;
    g.fillRect(0, 0, s, s);
  }
  // Fade the edge so the square never shows.
  g.globalCompositeOperation = 'destination-in';
  const edge = g.createRadialGradient(s / 2, s / 2, s * 0.18, s / 2, s / 2, s / 2);
  edge.addColorStop(0, 'rgba(0,0,0,1)');
  edge.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = edge;
  g.fillRect(0, 0, s, s);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * A billowing smoke puff with its lighting painted in: lumpy like cauliflower, bright on the upper left
 * and dark underneath, so a pile of them reads as a solid, sunlit dust column.
 */
export function billowTexture(seed = 3): Texture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const g = canvas.getContext('2d');
  if (!g) return new CanvasTexture(canvas);
  const random = seeded(seed);
  const lumps = Array.from({ length: 46 }, () => {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * s * 0.27;
    return { x: s / 2 + Math.cos(a) * r, y: s / 2 + Math.sin(a) * r, radius: s * (0.09 + random() * 0.16), tone: 0.78 + random() * 0.22 };
  });
  lumps.sort((a, b) => b.y - a.y); // lower lumps first, so the lit tops of upper ones overlap them
  for (const { x, y, radius, tone } of lumps) {
    const lump = g.createRadialGradient(x - radius * 0.35, y - radius * 0.42, radius * 0.05, x, y, radius);
    const light = Math.round(255 * tone);
    const dark = Math.round(light * 0.72);
    const mid = Math.round((light + dark) / 2);
    lump.addColorStop(0, `rgba(${light},${light},${light},0.95)`);
    lump.addColorStop(0.5, `rgba(${mid},${mid},${mid},0.85)`);
    lump.addColorStop(1, `rgba(${dark},${dark},${dark},0)`);
    g.fillStyle = lump;
    g.fillRect(0, 0, s, s);
  }
  g.globalCompositeOperation = 'destination-in';
  const edge = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s / 2);
  edge.addColorStop(0, 'rgba(0,0,0,1)');
  edge.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = edge;
  g.fillRect(0, 0, s, s);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A plain soft glow for fire, sparks and lights. */
export function glowTexture(): Texture {
  const s = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = s;
  const g = canvas.getContext('2d');
  if (g) {
    const glow = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    glow.addColorStop(0, 'rgba(255,255,255,1)');
    glow.addColorStop(0.25, 'rgba(255,255,255,0.65)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, s, s);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
