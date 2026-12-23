# Nephele

**Liquid paint driven by iterated function systems.** Painted nebulas and flowing gnarls: an IFS pours paint into a fluid, pushes the fluid around, and folds the painting back into itself.

Nephele (Νεφέλη, "cloud", the root of *nebula*) is a sibling of [Chysis](https://snicker02.github.io/Chysis/). It uses the same pigment model as Chysis (optical density, subtractive mixing), but a different flow. Chysis simulates a thin film that levels out and then stops, which is right for a pour. A nebula needs paint that billows and curls, so Nephele uses a full incompressible fluid instead.

Live: https://snicker02.github.io/Nephele/

## Simple, My setup and Full

Three buttons in the top bar decide how much you see. They only hide and show things; your painting stays as it is.

- **Simple** (opens first): **Looks** (all 18 scenes as pictures), **Colors** (every palette as a picture), **More like this** (eight variations, each a small real painting, to pick from), **Evolve** (a small change; the old paint dissolves into the new), **Surprise me** and **Pause**, with **Reset view** once you've zoomed. Three brushes stay beside the board: Paint, Push and Swirl, and each stroke takes another color of the painting. Undo and Redo go through the looks and settings, not the brush strokes. Save, Undo, Theme, Shelf, Fullscreen and Help are above it.
- **My setup**: your own list. It starts as a copy of Simple; **Add or remove** ticks what you want to see.
- **Full**: everything. Scenes also has **Looks as pictures** and the **Mutation grid** (3 × 3 or 4 × 4, with a strength).

## How the IFS drives the paint

All three layers run together every step, and each has its own slider under **Layers**.

| Layer | What it does |
|---|---|
| **Seed** | A chaos game (tens of thousands of points per frame) builds a decaying, flame-style log-density histogram of the attractor. That histogram pours paint into the fluid, coloured by the IFS colour walk along the palette gradient. |
| **Force** | Each map pulls the fluid toward its own image, `f(q) − q`. The pull is weighted by a softmax, so each map rules its own territory. **Pull → swirl** turns the pull 90° into vortices. **Orbit wind** pushes the fluid along the chaos game's jumps wherever the attractor is dense. |
| **Feedback** | Applies the Hutchinson operator to the painting itself: `Y ← mix(Y, Σ pᵢ · Y(fᵢ⁻¹ p) / |det fᵢ|)`. This push-forward conserves mass, so paint folds into ever smaller copies of the attractor while the fluid keeps smearing it. Feedback uses only the affine part of each map; variations and symmetry are skipped there. |

**Flow** adds a **gnarl field**: Pickover's `x −= sin(y + tan(a·y))`, `y −= sin(x + tan(b·x))`, generalised to `v = (−O(y + c·I(a·y)), O(x + c·I(b·x)))`:

- **Inner wave I** (what replaces tan): tan, sine, triangle, square, sawtooth, tan∘sin, none.
- **Outer wave O** (what replaces the outer sin): sine, triangle, soft square, ridged.
- **Layout:** straight (divergence-free as it stands), polar rosette (with petals), mirrored (four-way symmetric), woven (two crossed copies).
- **Sliders:** inner amount c (0 gives plain waves), angle, up to 3 octaves with their spacing, and a wobble that makes a and b breathe over time.
- A streamline **preview** draws the field as you change it. `engine/gnarl.js` mirrors the shader exactly, and `tests/gnarl.py` checks this for all 112 combinations. It also adds curl-noise **turbulence**, vorticity confinement, momentum and paint fade.

## Build a flame with triangles

Press **△ Flame** (or **△ Build flame** / **✦ From scratch** in the IFS tab) to edit the flame the way you would in Campfire. The painting holds still while a live preview of the attractor, a log-density flame in your palette, updates as you drag. Press **▶ Start** when the flame is done, and the paint animation begins from exactly the flame you built: drift is zero at t = 0.

- Each transform is drawn as the triangle O = f(0,0), X = f(1,0), Y = f(0,1). The dashed triangle is the identity.
- **Dragging:**
  - **O** moves the origin while X and Y stay put.
  - **X** or **Y** moves that corner.
  - **Inside** the triangle, a drag moves, rotates or scales it, depending on the Move / Rotate / Scale switch.
  - **Right-drag** always rotates about O.
  - **The wheel** over the selected triangle scales it.
- **✦ New** starts from one identity transform. **＋ Triangle**, **⧉ Duplicate** and **✕ Delete** (Del) manage transforms. The sliders and variation of the selected transform stay live in its card.
- Drag empty space to pan; pinch or wheel to zoom.
- Keys: **E** or **Enter** to Start. **Clean board when I press Start** is on by default.

## Open a JWildfire / Campfire flame

**🔥 Open flame…** (IFS tab) opens a `.flame` file. You can also drop one on the page, or send one from Campfire with **⇄ Shelf** → *Send current flame to* → Nephele.

- **The paint is exact.** It comes from Campfire's own chaos game: the same code and the same 1000+ JWildfire variations, plus final transforms, xaos, post symmetries, layers, 3D camera and DOF. It runs in a worker, so the painting stays smooth.
- **Framing.** Points land where Campfire draws them: the flame's centre, scale and rotation, with its image filling the board's shorter side. **Fit** goes back to that frame.
- **Palette.** The flame's 256-colour gradient becomes the palette. Iris or the presets can replace it afterwards.
- **Triangles become maps.** Each transform becomes a map, and its card lists the variations it pours with.
  - Moving a triangle, *Drift*, weight and colour all change the flame live.
  - Untouched triangles keep the flame's exact coefficients.
  - New triangles pour as `linear`. A duplicated triangle keeps its variations.
- **Forces and feedback** use each transform's affine part, plus the variation chosen in its menu: Nephele's nine run on the GPU. If one of those nine is in the transform, it is picked automatically.
  - Only the first 8 transforms drive the forces; all of them pour.
- **Several flames in one file:** a picker appears.
- **Leave flame** returns to a plain IFS.

Campfire is included as a git submodule (`campfire/`, pinned). It loads only when a flame is opened.

## The IFS

- Up to 8 maps. Each is edited as rotate · scale · aspect · shear · flip + translate, followed by a flame-style variation: linear, sinusoidal, spherical, swirl, horseshoe, polar, bubble, julia or gnarl.
- Raw matrices (Barnsley fern, maple…) import exactly through a QR decomposition.
- Presets, random, mutate and fit.
- n-fold symmetry and mirror.
- **Drift**: the maps sway over time, so the attractor and its forces keep moving.
- **Move tool**: drag the attractor around the board.

## Silicone and the heat gun

Cells open **only where the heat gun meets silicone**. There is no automatic cell option, so silicone in the paint, or freshly dropped, does nothing on its own. If you want drops to pop cells by themselves, tick **Drops pop cells on their own**; it's off by default.

- **💧 Silicone** (tool 5): **drops** from a dropper or a fine **mist** from a spray bottle. Fresh drops show as glassy beads, and soaked-in silicone as a faint glossy sheen (*Show silicone*). You can also load the IFS pour or the brush paint with silicone, but that still needs heat or drops before any cells open.
- **🔥 Heat gun** (tool 6): cells bloom where it heats silicone, and only rarely without it. The heat stays where you put it (the flow doesn't carry it), fades in about half a second, and glows orange in the view while it lasts. Cells need real heat, so the fading warmth where the gun has been doesn't open any. The hot air barely moves the paint. It uses the brush size.
- **How a cell forms:** each cell is a paraboloid in a cell field C, and C moves only the paint, not the fluid. The paint is displaced by `v = −k∇C` in conservative form. Inside the cell `ΔC` is constant, so the opening thins evenly to a flat floor and the paint piles into a crisp rim. The **lower paint** colour rises into the opening.
- **Lacing:** a ring of tiny satellite cells strung around the rim. An angle-dependent outline would herd the paint into radial spokes, so cells stay round.
- **Each cell uses up its silicone**, so the next one opens somewhere else.
- **Settings** in the Cells tab: how easily cells open, size, lacing, opening time, spread, and how much lower paint shows.

## Detail

- **The pour is drawn at full paint resolution.** The chaos-game points are drawn additively on the GPU into a half-float accumulator, which decays by the persistence and is log tone-mapped to the pour. The CPU only generates the points (an allocation-free loop with inline variations), plus a coarse histogram for the orbit wind and the reference density. Before, the pour was a CPU histogram at half resolution. Where the GPU can't blend into float targets, Nephele falls back to that coarse pour (the status bar says so).
- **Bleed is 0 by default.** The ink scenes keep a little.
- **Pigment threads** (Look → Detail): tens of thousands of tracer particles ride the flow and draw thin lines into a layer at 2× the paint resolution. That layer moves with the paint (MacCormack) and fades over the thread length. Each particle draws only once it has moved at least about a pixel, because a shorter line rasterises to nothing. Threads appear only where there is visible paint.
  - Colours: *deeper* (the paint's own pigment, doubled), *lighter*, *palette*, or *one colour*.
  - The threads need vertex texture fetch and a blendable float target.
- **Edge pooling** (Look → Detail): pigment gathers where the paint thins at an edge and along borders between colours, like a coffee ring or a watercolour edge.

## Paint and look

- **Palette:** a gradient that the IFS colour walk runs along. Choose a built-in palette, edit up to 32 stops, pick from the shared **Iris** gradient library, or roll a random one.
  - A gradient picked from Iris is used **exactly**: all 256 of its colours drive the painting, and up to 32 editable stops reproduce it. Editing a stop switches to the stops.
  - Stops blend in sRGB, the same as Iris and canvas gradients.
  - **＋** adds a stop where it's needed without changing the gradient; **−** removes the stop that matters least.
- **Mediums:**
  - **Acrylic** (opaque) on any ground.
  - **Ink** (a transparent glaze that multiplies the ground).
  - **Light** (additive glow).
- **Grade:** contrast (S-curve), saturation, black and white points, and ◐ Auto levels, which stretches the painting's tones to full range. The grade applies to the view, PNGs and video.
- Relief and gloss come from paint thickness. There is also pigment granulation and canvas weave.
- **Tools:** paint brush, push, swirl, move. ✦ **Stars** spatters toothbrush stars.
- **Paint from an image:** lay any picture, or a shelf image, onto the board as wet paint and let the IFS stir it. Laying an image switches **Fractal paint** (pour + feedback) off, so only the image shows and the IFS forces stir it. The image doesn't fade either: *Paint stays* applies only while fractal paint pours. Clear, Start and the scenes switch it back on, or you can tick it in Layers.
- **Scenes:** eighteen one-tap starting points, from *Orion glow* to *Sumi gnarl*, including *Gnarl rosette* and *Woven bark*.

## Export

- PNG at 1–4× the paint resolution.
- Video as **MP4** (MediaRecorder, or WebCodecs H.264 plus a built-in muxer) or **WebM**.
- Files are named `Nephele YYMMDDHHmm.ext` by `snicker-ui.js`.
- Save and load settings as JSON.
- Shared image shelf: send the painting to other snicker02 apps.

## Controls

| | Desktop | Phone |
|---|---|---|
| Use the tool | drag | drag |
| Zoom | wheel | pinch |
| Pan | right / middle drag | two-finger drag |
| Fit | F, double-click | double-tap |

Keys: E flame editor / Start · 1–6 tools · Space pause · C clear · V calm · S surprise · X stars · P PNG.

## Build

No build step and no dependencies. Plain ES modules on WebGL1. Float or half-float render targets are required, and bilinear filtering is done by hand, so no float-linear extension is needed.

```
index.html  main.js  styles.css  snicker-ui.js
engine/  gl.js  fluid.js  shaders.js  ifs.js  gnarl.js  palette.js  recorder.js  flamelink.js  flame-worker.js
campfire/  (git submodule: snicker02/Campfire, its engine/ runs the flames)
ui/      kit-glue.js (snicker-kit, its own copy in kit/, and the three setups)  onpicture.js  simple.js  editor.js
tests/   glsl.mjs (glslangValidator)  ifs.mjs (maths)  palette.mjs (stops, Iris round trip)  image.py (paint from an image)  detail.py (pour resolution, threads, edge pooling)  flame.py (flame import vs Campfire's own render)  layout.py / editor.py / gnarl.py / cells.py / shot.py (headless Chrome)
```

```
node tests/glsl.mjs && node tests/ifs.mjs
python3 -m http.server 8765 &  python3 tests/layout.py /tmp
```

## Changelog

- **1.1.0** — **Simple, My setup and Full**: a plain view with a handful of buttons and three brushes, one you put together yourself, and everything. New: six more scenes, scenes and palettes as pictures, **More like this** and **Evolve** to change the painting you have, and **Undo** and **Redo** for settings. Fix: the sliders follow again when you pick a scene.
- **1.0.1** — the tool strip moves to the right side of the board, so the palettes (which open on the left) no longer cover it.
- **1.0.0** — Desktop runs on snicker-kit, the shared snicker02 control system loaded from snicker02.github.io: a section rail on the left, each panel section is a floating palette beside the artwork (compact scrub fields, starred settings, search), and a standard top bar (Theme, Open, Export, Undo/Redo, Random, Reset, app buttons, Shelf, Fullscreen, Help). Export saves any width × height or a size preset as PNG, JPG or WebP. Phones use the kit's docked view with tabs, which replaces the app's own phone tabs. Flame, Pause, Clear, Calm, Stars and Rec sit in the top bar; Build flame opens the IFS palette next to the triangle editor, whose bar now sits on the right so palettes don't cover it.
- **0.7.0** — **open JWildfire / Campfire flames.** A `.flame` (from the file picker, a drop, or Campfire via the shelf) pours with Campfire's own iterator, so every variation works, in the flame's own framing and gradient. Its transforms become editable triangles: moving one, drifting, or changing a weight or colour changes the flame live. The force field and feedback use the affine parts. Campfire is now a pinned git submodule, loaded only when a flame is opened. Clone with `git clone --recursive`.
- **0.6.0** — detail: the fractal pour is drawn at full paint resolution on the GPU (the CPU chaos game is faster too). Bleed is off by default. New pigment threads (fine lines finer than the paint grid that ride the flow) and edge pooling.
- **0.5.4** — an image on the board no longer fades: *Paint stays* applies only while fractal paint is pouring.
- **0.5.3** — Paint from an image shows only the image: Fractal paint (pour + feedback) switches off by itself, and the IFS forces still stir the image. New Layers checkbox; Clear, Start and the scenes switch it back on.
- **0.5.2** — palette: up to 32 colour stops (was 8). Iris gradients are used exactly, with no colours lost, and stops blend in sRGB like Iris. Smarter ＋ / −.
- **0.5.1** — cells only under the heat gun. Drops no longer pop cells by themselves (optional checkbox), heat is no longer carried by the flow, and cells need real heat. Silicone is now visible (glassy beads, faint sheen), and the heat glows in the view.
- **0.5.0** — 💧 silicone (drops / mist, or in the pour / brush) and the 🔥 heat gun. Cells open only where you use them, with no automatic cells. They have flat-floored openings, crisp rims and lacing, and the lower paint colour shows through. New Cells tab.
- **0.4.0** — gnarl field: 7 inner waves, 4 outer waves, 4 layouts (straight, polar rosette, mirrored, woven), inner amount, angle, octaves, wobble, streamline preview, 🎲 Random gnarl. The defaults reproduce the 0.3 field exactly. New scenes: Gnarl rosette, Woven bark.
- **0.3.0** — Grade controls in Look: contrast, saturation, black / white point, Auto levels. The default grade (contrast 1.25, saturation 1.12) lifts the muddy mid-tones that subtractive mixing produces.
- **0.2.0** — flame editor: build the IFS from scratch with Campfire-style triangles over a live attractor preview, then ▶ Start. Drift now starts from the flame as built.
- **0.1.0** — first release: seed / force / feedback IFS layers, gnarl field, turbulence, three mediums, 10 scenes, 10 IFS presets, 12 palettes plus Iris, PNG / MP4 / WebM, shelf, phone layout, themes.

## License

MIT © 2026 Brad Stefanov (snicker02)

---

Created with help from Claude AI
