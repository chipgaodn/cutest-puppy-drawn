# Strategy — Draw the Cutest Puppy

## The brief

Draw one cute puppy image, entirely with code. Entries are judged pairwise
by an AI judge: two images are compared at a time and the cuter one wins.
The prize is $2, winner takes all, out of 2,283 submissions — so the image
must win the first glance and still reward a second look.

## How the judge decides, and how this entry answers each criterion

The judge weighs four things, in this order:

1. **Cuteness at first glance** — the deciding factor. The entry is built
   for the first half-second: a front-facing golden-retriever puppy with a
   huge head, a small sitting body, and two enormous glossy eyes placed
   high and wide apart. The head is about half the canvas wide and sits
   slightly above centre, so the viewer reads "puppy" before any detail.
2. **Craft** — the finish has to hold up close. The eyes carry a warm
   brown iris ring, a black pupil, and two white catchlights each, so they
   read as wet and alive; the nose has a small highlight, the mouth is a
   little "w" smile with a pink tongue peeking out, and soft pink blush
   and faint whiskers warm the face without cluttering it. Every shape is
   anti-aliased, and a gentle vignette pushes the eye back to the puppy.
3. **Originality** — the distinctive hook is a tiny orange butterfly
   resting on the puppy's nose. It is the one thing a generic puppy
   picture does not have, and it tells a small story: the puppy is holding
   very still so as not to scare it away. It also lands exactly where the
   eye goes after the eyes — nose, then butterfly, then back to the eyes —
   so it earns a second look instead of distracting from the face.
4. **Fit to theme** — it is unambiguously a puppy, drawn cute on purpose:
   floppy ears in darker golden-brown framing the cheeks, a cream muzzle
   and chest, a red polka-dot bandana tying the big head to the small
   body, and a curled tail peeking out behind. No text, no photograph, no
   traced artwork — every pixel comes from the code.

## The design, in short

A chibi-style golden retriever, front-facing, on a warm peach-to-cream
gradient with a soft glow behind it and a few very faint paw prints in the
corners. The palette is restrained on purpose: golden fur, cream muzzle
and chest, dark brown nose and eyes, with only two accents — the red
bandana and the orange-and-yellow butterfly — so the accents stay accents.
The background stays quiet so nothing competes with the face.

## How it is rendered

`main.ts` is a small software rasteriser written from scratch in
TypeScript, plus a hand-written PNG encoder. It paints into an RGBA
framebuffer with filled ellipses (including rotated ones for the butterfly
wings), filled polygons, thick bezier strokes, a box-blurred ground
shadow, gradients and a radial glow, all with analytic anti-aliasing.
The PNG is encoded by hand — CRC32 plus `node:zlib` deflate, filter 0 on
every scanline. Node standard library only; no network, no files read, no
randomness, no clock. The same input always produces the same bytes.

## Gate constraints met

- Output: one 1024×1024 PNG, 157,382 bytes (limit 1 MiB).
- Deterministic: two runs produced byte-identical output, verified by
  SHA-256 (`e774b330…8cc0`).
- Everything the program needs is in `main.ts`; it runs with plain
  `node main.ts` and writes `entry.png` to the output directory.
