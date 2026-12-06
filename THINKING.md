# THINKING.md — Draw the Cutest Puppy

## The brief, in one line

An AI judge compares puppy pictures two at a time and picks the cuter one.
Cuteness at first glance matters most, then craft, then originality. The
field is crowded (2,283 submissions), so the image has to read as "aww"
in the first half-second and still hold up on a closer look.

## The idea

A front-facing golden-retriever puppy in a soft chibi style: a huge head,
a small sitting body, and one small surprise — a tiny orange butterfly
resting on the puppy's nose. The butterfly is the distinctive hook: it
gives the judge something no generic puppy picture has, it creates a
little story (the puppy is holding very still so as not to scare it), and
it sits exactly where the eye lands after the eyes — nose, then butterfly,
then back to the eyes. A red polka-dot bandana adds a second warm accent
and frames the neck so the big head and the small body connect.

## Composition

- **Big head, small body.** The head is about half the canvas wide and
  sits slightly above centre; the body is a small sitting shape below it
  with two front paws. That proportion is the classic cute-puppy
  silhouette: the viewer reads "puppy" before any detail.
- **Face centred, eyes high.** The eyes sit at roughly 38% of the height,
  wide apart, so the first thing seen is a pair of huge dark eyes. The
  muzzle, nose and tongue form a small triangle below them, keeping the
  face compact and symmetrical.
- **Warm, quiet background.** A peach-to-cream vertical gradient with a
  soft glow behind the puppy and a few very faint paw prints. Nothing in
  the background competes with the face; the paw prints only reward a
  second look.

## The face, detail by detail

- **Eyes:** the single most important feature. Each eye is a large dark
  disc with a warm brown iris ring, a black pupil, and two white
  catchlights (one big, one small). The catchlights are what make the eyes
  read as wet and alive rather than painted on. A thin warm rim and a soft
  fur arc above each eye keep the eye seated in the face instead of
  floating on it.
- **Ears:** the first version failed here — the ears were drawn mostly
  inside the head silhouette, so the head looked like a plain ball. The
  fix was to push the ears well outside the head: long floppy shapes in a
  darker golden-brown that hang down beside the cheeks, with a lighter
  inner ear. A golden retriever without visible floppy ears is not a
  golden retriever.
- **Muzzle and nose:** a cream muzzle oval lightens the lower face and
  makes the dark nose pop. The nose has a small white highlight so it
  reads as shiny, and the mouth is a small "w" smile with a pink tongue
  peeking out underneath — the tongue is the "happy puppy" signal.
- **Blush and whiskers:** soft pink cheek blush and three faint white
  whiskers per side, both kept at low alpha so they warm the face without
  cluttering it.
- **Head tuft:** the first version had three straight spikes that looked
  like antennae. They became two short curved strokes hugging the top of
  the head — a cowlick, not a crown.

## Colour

A warm cream/golden palette throughout: golden fur, darker golden-brown
ears and shading, cream chest and muzzle, dark brown nose and eyes. Two
accents only — the red bandana and the orange/yellow butterfly — so the
accents stay accents. A gentle vignette darkens the corners slightly and
pushes the eye back to the puppy.

## How it is drawn

`main.ts` is a tiny software rasteriser written from scratch: an RGBA
framebuffer, filled ellipses (including rotated ones for the butterfly
wings), filled polygons, thick bezier strokes, a box-blurred soft shadow,
a vertical gradient and a radial glow, all with analytic anti-aliasing
(coverage from distance to the shape edge). The PNG is encoded by hand
too — CRC32 plus `node:zlib` deflate, filter 0 on every scanline. Node
standard library only, no network, no files read, no randomness, no
clock: the same input always produces the same bytes, which I verified by
running the program twice and comparing SHA-256 hashes.

## What I checked visually

I rendered the image and looked at it twice, iterating between renders:

1. First render: recognisably a puppy, but the ears were invisible
   (hidden behind the head), the head tuft looked like antennae, and the
   butterfly floated between the eyes like a bow.
2. Second render, after the fixes: floppy ears clearly frame the face,
   the tuft is a soft cowlick, and the butterfly sits on the nose with its
   body touching the nose tip. The face now reads as a cute puppy at a
   glance, with the butterfly as the second thing you notice.

## What I deliberately left out

No text in the image. The judge's brief says cuteness should be shown,
not explained, and a caption would only compete with the face. No
photograph or traced artwork: every pixel comes from the shapes in
`main.ts`.
