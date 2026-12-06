// Draw the Cutest Puppy — a golden-retriever puppy drawn entirely with code.
//
// The program rasterises a 1024x1024 picture into an RGBA framebuffer with
// its own tiny vector renderer (ellipses, polygons, bezier strokes, soft
// shadows, gradients — all computed pixel by pixel, no fonts, no images,
// no network, no randomness), then encodes the framebuffer as a PNG with
// its own encoder (CRC32 + node:zlib deflate) and writes it to
// /output/entry.png (or $MAKEFUN_OUTPUT_DIR/entry.png).
//
// Everything is deterministic: fixed geometry, fixed colours, fixed
// deflate level, so every run writes byte-identical output.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------------------
// Framebuffer + blending
// ---------------------------------------------------------------------------

const buf = new Uint8ClampedArray(W * H * 4);

type RGB = [number, number, number];

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// Source-over blend of one pixel. `a` is the source alpha already
// multiplied by the pixel's coverage (0..1).
function put(x: number, y: number, c: RGB, a: number): void {
  if (a <= 0) return;
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  if (a >= 1) {
    buf[i] = c[0];
    buf[i + 1] = c[1];
    buf[i + 2] = c[2];
    buf[i + 3] = 255;
    return;
  }
  const ia = 1 - a;
  buf[i] = c[0] * a + buf[i] * ia;
  buf[i + 1] = c[1] * a + buf[i + 1] * ia;
  buf[i + 2] = c[2] * a + buf[i + 2] * ia;
  buf[i + 3] = 255 * a + buf[i + 3] * ia;
}

// ---------------------------------------------------------------------------
// Primitives (all with analytic anti-aliasing)
// ---------------------------------------------------------------------------

function distSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = px - (x1 + t * dx);
  const qy = py - (y1 + t * dy);
  return Math.sqrt(qx * qx + qy * qy);
}

// Filled ellipse. `soft` is the edge falloff width in pixels.
function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1, soft = 1.4): void {
  const x0 = Math.max(0, Math.floor(cx - rx - soft - 1));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + soft + 1));
  const y0 = Math.max(0, Math.floor(cy - ry - soft - 1));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + soft + 1));
  const m = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      const q = Math.sqrt(dx * dx + dy * dy);
      const cov = clamp01(0.5 + (1 - q) * (m / soft));
      if (cov > 0) put(x, y, c, a * cov);
    }
  }
}

// Filled ellipse rotated by `ang` radians (for the butterfly wings).
function ellipseRot(cx: number, cy: number, rx: number, ry: number, ang: number, c: RGB, a = 1, soft = 1.4): void {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const r = Math.max(rx, ry);
  const x0 = Math.max(0, Math.floor(cx - r - soft - 1));
  const x1 = Math.min(W - 1, Math.ceil(cx + r + soft + 1));
  const y0 = Math.max(0, Math.floor(cy - r - soft - 1));
  const y1 = Math.min(H - 1, Math.ceil(cy + r + soft + 1));
  const m = Math.min(rx, ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const lx = dx * ca + dy * sa;
      const ly = -dx * sa + dy * ca;
      const q = Math.sqrt((lx / rx) * (lx / rx) + (ly / ry) * (ly / ry));
      const cov = clamp01(0.5 + (1 - q) * (m / soft));
      if (cov > 0) put(x, y, c, a * cov);
    }
  }
}

function circle(cx: number, cy: number, r: number, c: RGB, a = 1, soft = 1.4): void {
  ellipse(cx, cy, r, r, c, a, soft);
}

// Filled polygon (even-odd), anti-aliased by distance to the nearest edge.
function poly(pts: [number, number][], c: RGB, a = 1, soft = 1.4): void {
  let x0 = W;
  let x1 = 0;
  let y0 = H;
  let y1 = 0;
  for (const [px, py] of pts) {
    if (px < x0) x0 = px;
    if (px > x1) x1 = px;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
  }
  x0 = Math.max(0, Math.floor(x0 - soft - 1));
  x1 = Math.min(W - 1, Math.ceil(x1 + soft + 1));
  y0 = Math.max(0, Math.floor(y0 - soft - 1));
  y1 = Math.min(H - 1, Math.ceil(y1 + soft + 1));
  const n = pts.length;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      // Inside test (even-odd ray cast) + nearest edge distance.
      let inside = false;
      let dmin = Infinity;
      for (let i = 0; i < n; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % n];
        const d = distSeg(px, py, ax, ay, bx, by);
        if (d < dmin) dmin = d;
        if ((ay > py) !== (by > py)) {
          const xi = ax + ((py - ay) / (by - ay)) * (bx - ax);
          if (px < xi) inside = !inside;
        }
      }
      const signed = inside ? dmin : -dmin;
      const cov = clamp01(0.5 + signed / soft);
      if (cov > 0) put(x, y, c, a * cov);
    }
  }
}

// Thick line with round caps.
function line(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1): void {
  const r = w / 2;
  const x0 = Math.max(0, Math.floor(Math.min(x1, x2) - r - 2));
  const x1b = Math.min(W - 1, Math.ceil(Math.max(x1, x2) + r + 2));
  const y0 = Math.max(0, Math.floor(Math.min(y1, y2) - r - 2));
  const y1b = Math.min(H - 1, Math.ceil(Math.max(y1, y2) + r + 2));
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      const d = distSeg(x + 0.5, y + 0.5, x1, y1, x2, y2);
      const cov = clamp01(0.5 + (r - d) / 1.2);
      if (cov > 0) put(x, y, c, a * cov);
    }
  }
}

type Pt = [number, number];

function cubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const cc = 3 * u * t * t;
  const d = t * t * t;
  return [
    a * p0[0] + b * p1[0] + cc * p2[0] + d * p3[0],
    a * p0[1] + b * p1[1] + cc * p2[1] + d * p3[1],
  ];
}

function sampleCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) out.push(cubic(p0, p1, p2, p3, i / n));
  return out;
}

// Stroke a cubic bezier as a thick line.
function bezierStroke(p0: Pt, p1: Pt, p2: Pt, p3: Pt, w: number, c: RGB, a = 1): void {
  const pts = sampleCubic(p0, p1, p2, p3, 24);
  for (let i = 0; i < pts.length - 1; i++) {
    line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c, a);
  }
  circle(pts[0][0], pts[0][1], w / 2, c, a);
  circle(pts[pts.length - 1][0], pts[pts.length - 1][1], w / 2, c, a);
}

// Soft blurred ellipse (for the ground shadow): draw into a mask, box-blur.
function softEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a: number): void {
  const x0 = Math.max(0, Math.floor(cx - rx - 30));
  const x1 = Math.min(W - 1, Math.ceil(cx + rx + 30));
  const y0 = Math.max(0, Math.floor(cy - ry - 30));
  const y1 = Math.min(H - 1, Math.ceil(cy + ry + 30));
  const mw = x1 - x0 + 1;
  const mh = y1 - y0 + 1;
  const mask = new Float32Array(mw * mh);
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const dx = (x0 + x + 0.5 - cx) / rx;
      const dy = (y0 + y + 0.5 - cy) / ry;
      const q = dx * dx + dy * dy;
      mask[y * mw + x] = q <= 1 ? 1 : 0;
    }
  }
  // Three box-blur passes, radius 9.
  const tmp = new Float32Array(mw * mh);
  for (let pass = 0; pass < 3; pass++) {
    const r = 9;
    for (let y = 0; y < mh; y++) {
      let acc = 0;
      for (let x = -r; x <= r; x++) {
        const sx = Math.min(mw - 1, Math.max(0, x));
        acc += mask[y * mw + sx];
      }
      for (let x = 0; x < mw; x++) {
        tmp[y * mw + x] = acc / (2 * r + 1);
        const xa = Math.min(mw - 1, Math.max(0, x - r));
        const xb = Math.min(mw - 1, Math.max(0, x + r + 1));
        acc += mask[y * mw + xb] - mask[y * mw + xa];
      }
    }
    for (let x = 0; x < mw; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) {
        const sy = Math.min(mh - 1, Math.max(0, y));
        acc += tmp[sy * mw + x];
      }
      for (let y = 0; y < mh; y++) {
        mask[y * mw + x] = acc / (2 * r + 1);
        const ya = Math.min(mh - 1, Math.max(0, y - r));
        const yb = Math.min(mh - 1, Math.max(0, y + r + 1));
        acc += tmp[yb * mw + x] - tmp[ya * mw + x];
      }
    }
  }
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const v = mask[y * mw + x];
      if (v > 0) put(x0 + x, y0 + y, c, a * v);
    }
  }
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

const BG_TOP: RGB = [255, 214, 178];
const BG_BOT: RGB = [255, 243, 224];
const FUR: RGB = [242, 196, 124];
const FUR_DARK: RGB = [217, 168, 92];
const EAR: RGB = [198, 138, 72];
const EAR_IN: RGB = [232, 185, 106];
const CREAM: RGB = [251, 238, 211];
const DARK: RGB = [46, 32, 25];
const EYE: RGB = [36, 22, 16];
const IRIS: RGB = [138, 90, 48];
const PUPIL: RGB = [22, 13, 8];
const RIM: RGB = [185, 138, 82];
const NOSE_C: RGB = [46, 32, 25];
const MOUTH: RGB = [122, 90, 58];
const BLUSH: RGB = [245, 169, 160];
const TONGUE: RGB = [244, 154, 160];
const BANDANA: RGB = [228, 87, 75];
const BANDANA_DARK: RGB = [199, 67, 56];
const BUTTER_ORANGE: RGB = [255, 158, 79];
const BUTTER_YELLOW: RGB = [255, 209, 102];
const BUTTER_DARK: RGB = [74, 50, 32];
const WHITE: RGB = [255, 255, 255];
const PAW_FAINT: RGB = [217, 160, 91];

// ---------------------------------------------------------------------------
// Background
// ---------------------------------------------------------------------------

function drawBackground(): void {
  // Vertical gradient, warm peach to cream.
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const r = BG_TOP[0] + (BG_BOT[0] - BG_TOP[0]) * t;
    const g = BG_TOP[1] + (BG_BOT[1] - BG_TOP[1]) * t;
    const b = BG_TOP[2] + (BG_BOT[2] - BG_TOP[2]) * t;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = 255;
    }
  }
  // Soft radial glow behind the puppy.
  const gx = 512;
  const gy = 470;
  const gr = 560;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - gx;
      const dy = y - gy;
      const d = Math.sqrt(dx * dx + dy * dy) / gr;
      if (d < 1) {
        const a = 0.28 * (1 - d * d);
        put(x, y, WHITE, a);
      }
    }
  }
}

// One faint paw print: one pad + three toes.
function pawPrint(cx: number, cy: number, s: number, rot: number, a: number): void {
  const ca = Math.cos(rot);
  const sa = Math.sin(rot);
  const spots: [number, number, number][] = [
    [0, 6, 13],
    [-13, -8, 8],
    [0, -13, 8],
    [13, -8, 8],
  ];
  for (const [ox, oy, r] of spots) {
    const lx = ox * s;
    const ly = oy * s;
    const x = cx + lx * ca - ly * sa;
    const y = cy + lx * sa + ly * ca;
    circle(x, y, r * s, PAW_FAINT, a, 3);
  }
}

function drawPawPrints(): void {
  pawPrint(150, 185, 1.0, -0.5, 0.1);
  pawPrint(880, 165, 0.85, 0.6, 0.1);
  pawPrint(128, 800, 0.9, 0.4, 0.09);
  pawPrint(898, 815, 1.05, -0.4, 0.09);
  pawPrint(855, 430, 0.7, 0.9, 0.07);
  pawPrint(165, 470, 0.7, -0.9, 0.07);
}

// ---------------------------------------------------------------------------
// The puppy
// ---------------------------------------------------------------------------

function drawTail(): void {
  // Curled tail peeking out on the right, behind the body.
  bezierStroke([640, 845], [695, 828], [738, 788], [726, 724], 42, FUR_DARK, 1);
  circle(726, 724, 24, FUR, 1);
  bezierStroke([650, 835], [695, 820], [728, 786], [718, 732], 20, FUR, 0.9);
}

function drawBody(): void {
  ellipse(512, 782, 168, 118, FUR);
  // Soft belly shading.
  ellipse(512, 852, 148, 52, FUR_DARK, 0.22, 14);
  // Cream chest.
  ellipse(512, 800, 108, 88, CREAM);
  // Front paws.
  ellipse(438, 872, 58, 44, FUR);
  ellipse(586, 872, 58, 44, FUR);
  // Toe separators.
  line(428, 852, 428, 892, 4, [160, 110, 60], 0.35);
  line(452, 852, 452, 892, 4, [160, 110, 60], 0.35);
  line(576, 852, 576, 892, 4, [160, 110, 60], 0.35);
  line(600, 852, 600, 892, 4, [160, 110, 60], 0.35);
}

function earShape(mirror: boolean): Pt[] {
  // Floppy ear outline, sampled from cubic beziers. Built for the left
  // ear; mirrored for the right.
  const m = mirror ? -1 : 1;
  const X = (x: number): number => 512 + m * (x - 512);
  const segs: [Pt, Pt, Pt, Pt][] = [
    [[370, 270], [310, 280], [258, 330], [236, 400]],
    [[236, 400], [222, 470], [228, 540], [258, 600]],
    [[258, 600], [282, 632], [316, 622], [336, 578]],
    [[336, 578], [356, 520], [368, 430], [376, 330]],
    [[376, 330], [378, 300], [376, 282], [370, 270]],
  ];
  const pts: Pt[] = [];
  for (const [p0, p1, p2, p3] of segs) {
    const s = sampleCubic(p0, p1, p2, p3, 14);
    for (let i = 0; i < s.length - 1; i++) pts.push([X(s[i][0]), s[i][1]]);
  }
  return pts;
}

function drawEars(): void {
  poly(earShape(false), EAR);
  poly(earShape(true), EAR);
  // Inner ear, lighter and inset.
  const innerL: Pt[] = [
    [332, 322], [292, 372], [272, 448], [280, 528], [306, 576],
    [330, 532], [342, 448], [344, 362],
  ];
  poly(innerL, EAR_IN, 0.85);
  const innerR: Pt[] = innerL.map(([x, y]) => [1024 - x, y] as Pt);
  poly(innerR, EAR_IN, 0.85);
}

function drawHead(): void {
  // Slightly larger, darker rim behind the head for definition.
  ellipse(512, 438, 242, 212, FUR_DARK);
  ellipse(512, 432, 238, 208, FUR);
  // Head-top tuft: two gentle curved strokes hugging the top of the head.
  bezierStroke([470, 242], [486, 226], [506, 218], [528, 216], 8, FUR_DARK, 0.7);
  bezierStroke([486, 250], [500, 238], [516, 232], [532, 230], 6, FUR_DARK, 0.55);
  // Cream forehead patch.
  ellipse(512, 302, 28, 18, CREAM, 0.35, 8);
}

function drawEye(cx: number, cy: number): void {
  // Warm rim, then iris, pupil, and two catchlights for the gloss.
  ellipse(cx, cy, 62, 66, RIM, 1, 2);
  ellipse(cx, cy, 54, 58, EYE, 1, 1.6);
  ellipse(cx, cy - 4, 42, 46, IRIS, 0.92, 2);
  ellipse(cx, cy - 2, 28, 32, PUPIL, 1, 1.6);
  circle(cx - 16, cy - 22, 17, WHITE, 0.95);
  circle(cx + 16, cy + 16, 7, WHITE, 0.9);
  // Upper lid shading: a soft fur arc over the top of the eye.
  bezierStroke([cx - 52, cy - 34], [cx - 28, cy - 62], [cx + 28, cy - 62], [cx + 52, cy - 34], 7, FUR_DARK, 0.55);
}

function drawFace(): void {
  // Blush.
  ellipse(322, 505, 36, 22, BLUSH, 0.5, 10);
  ellipse(702, 505, 36, 22, BLUSH, 0.5, 10);
  // Muzzle.
  ellipse(512, 548, 122, 80, CREAM);
  // Nose.
  ellipse(512, 508, 44, 32, NOSE_C);
  poly([[482, 528], [542, 528], [512, 550]], NOSE_C);
  ellipse(492, 494, 14, 9, WHITE, 0.75, 3);
  // Philtrum + smile.
  line(512, 540, 512, 560, 5, MOUTH, 0.9);
  bezierStroke([512, 558], [498, 580], [482, 584], [466, 574], 5, MOUTH, 0.9);
  bezierStroke([512, 558], [526, 580], [542, 584], [558, 574], 5, MOUTH, 0.9);
  // Tongue peeking out below the smile.
  ellipse(512, 592, 25, 17, TONGUE);
  line(512, 580, 512, 606, 3, [214, 110, 120], 0.8);
  // Eyes.
  drawEye(402, 392);
  drawEye(622, 392);
  // Whiskers, faint.
  line(404, 540, 332, 522, 2.5, WHITE, 0.55);
  line(402, 560, 332, 560, 2.5, WHITE, 0.55);
  line(404, 580, 336, 596, 2.5, WHITE, 0.55);
  line(620, 540, 692, 522, 2.5, WHITE, 0.55);
  line(622, 560, 692, 560, 2.5, WHITE, 0.55);
  line(620, 580, 688, 596, 2.5, WHITE, 0.55);
}

function drawBandana(): void {
  // Neck band, curved to follow the chin.
  const top = sampleCubic([372, 618], [430, 632], [594, 632], [652, 618], 16);
  const bot = sampleCubic([640, 672], [590, 688], [434, 688], [384, 672], 16);
  const band: Pt[] = [...top, ...bot.reverse()];
  poly(band, BANDANA);
  // Hanging triangle over the chest, with polka dots.
  poly([[452, 680], [572, 680], [512, 782]], BANDANA);
  circle(498, 712, 9, WHITE, 0.9);
  circle(528, 712, 9, WHITE, 0.9);
  circle(512, 738, 9, WHITE, 0.9);
  circle(505, 762, 7, WHITE, 0.9);
  circle(520, 762, 7, WHITE, 0.9);
  // Knot.
  circle(512, 668, 20, BANDANA_DARK);
  circle(506, 662, 6, [232, 110, 100], 0.9);
  // Little tails peeking from the knot.
  poly([[496, 684], [472, 728], [500, 706]], BANDANA_DARK);
  poly([[528, 684], [552, 728], [524, 706]], BANDANA_DARK);
}

function drawButterfly(): void {
  // The hook: a tiny butterfly resting on the puppy's nose, wings up.
  // Dark wing outlines first, then the coloured wings on top.
  ellipseRot(478, 452, 32, 21, -0.6, BUTTER_DARK, 1, 1.6);
  ellipseRot(546, 452, 32, 21, 0.6, BUTTER_DARK, 1, 1.6);
  ellipseRot(486, 482, 19, 13, -0.45, BUTTER_DARK, 1, 1.6);
  ellipseRot(538, 482, 19, 13, 0.45, BUTTER_DARK, 1, 1.6);
  ellipseRot(478, 452, 28, 18, -0.6, BUTTER_ORANGE, 1, 1.6);
  ellipseRot(546, 452, 28, 18, 0.6, BUTTER_ORANGE, 1, 1.6);
  ellipseRot(486, 482, 16, 11, -0.45, BUTTER_YELLOW, 1, 1.6);
  ellipseRot(538, 482, 16, 11, 0.45, BUTTER_YELLOW, 1, 1.6);
  // White spots on the upper wings.
  circle(470, 444, 4.5, WHITE, 0.9);
  circle(554, 444, 4.5, WHITE, 0.9);
  circle(484, 460, 3.5, WHITE, 0.85);
  circle(540, 460, 3.5, WHITE, 0.85);
  // Body + head + antennae — the body sits on the nose itself.
  ellipse(512, 488, 5, 13, BUTTER_DARK);
  circle(512, 474, 5, BUTTER_DARK);
  bezierStroke([509, 470], [502, 462], [496, 456], [490, 450], 2.5, BUTTER_DARK, 0.95);
  bezierStroke([515, 470], [522, 462], [528, 456], [534, 450], 2.5, BUTTER_DARK, 0.95);
  circle(490, 450, 2.5, BUTTER_DARK);
  circle(534, 450, 2.5, BUTTER_DARK);
}

function drawSparkles(): void {
  // Two tiny four-point sparkles near the head.
  for (const [cx, cy, s] of [[298, 296, 16], [742, 318, 13]] as [number, number, number][]) {
    line(cx - s, cy, cx + s, cy, 3, WHITE, 0.8);
    line(cx, cy - s, cx, cy + s, 3, WHITE, 0.8);
    circle(cx, cy, 3.5, WHITE, 0.85);
  }
}

function drawVignette(): void {
  // Gentle darkening toward the corners so the puppy pops.
  const cx = 512;
  const cy = 512;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = (x - cx) / 512;
      const dy = (y - cy) / 512;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 0.72) {
        const a = 0.1 * clamp01((d - 0.72) / 0.5);
        put(x, y, [120, 70, 40], a);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// PNG encoder (CRC32 + zlib deflate, filter 0 on every scanline)
// ---------------------------------------------------------------------------

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'latin1'), data])), 8 + data.length);
  return out;
}

function encodePng(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    Buffer.from(buf.buffer, y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  drawBackground();
  drawPawPrints();
  softEllipse(512, 908, 215, 32, [90, 55, 30], 0.2);
  drawTail();
  drawBody();
  drawEars();
  drawHead();
  drawFace();
  drawBandana();
  drawButterfly();
  drawSparkles();
  drawVignette();

  const png = encodePng();
  if (png.length > 1048576) {
    console.error(`main.ts: PNG is ${png.length} bytes (max 1048576)`);
    process.exit(1);
  }
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, 'entry.png');
  writeFileSync(outPath, png);

  // Verify what was written: signature, dimensions, size.
  const back = readFileSync(outPath);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!sig.every((v, i) => back[i] === v) || back.readUInt32BE(16) !== W || back.readUInt32BE(20) !== H) {
    console.error('main.ts: written PNG failed verification');
    process.exit(1);
  }
  console.log(`entry.png OK: ${W}x${H}, ${back.length} bytes`);
}

main();
