# Native integration in development

Canvas reuses PhotoCraft's automation, compositor, codecs and color engine at the exact commit in `engine/Cargo.toml` and `Cargo.lock`. The root MatiQ No-Sale License governs Canvas-owned code; upstream code keeps its original license and attribution in `licenses/` and `NOTICE`. This is publicly available, source-available software.

Build with Rust 1.95 and a compatible C/C++ toolchain: `npm run build:native`. `CARGO_TARGET_DIR` reuses a compatible existing Cargo target. `-- --debug` stages a development engine. Run these commands under the development host's storage guard. The script stages the Photo and print executables under ignored `native/bin/<platform>-<arch>/`; the standalone app and suite package use that same resource through the SDK's package-from-app workflow.

Set CANVAS_NATIVE_ENGINE to the Photo executable and CANVAS_PDF_PROOF_PYTHON to the pinned development PDF proof environment, then run npm run test:native. These tests require the real worker. They cover float compositing against an independent sRGB reference, native painted masks, editable checkpoint reopen, crop, SDK setup enforcement, dirty-state protection, atomic storage recovery and process-transport failure handling. Adapter tests use a host fixture and do not qualify an installed desktop shell.

The connected native Photo path handles 18 adjustment families, painted masks and nondestructive crop in sRGB float documents: exposure, brightness, contrast, levels, curves, saturation, hue/saturation, vibrance, black and white, color balance, channel mixer, gradient map, photo filter, selective color, built-in color lookup, invert, posterize and threshold. Originals above 4096 pixels per side and other retained edit types fail visibly during Apply until their native integration is qualified. The connected painting, file, filter and vector/type paths are detailed below; remaining controls still require native integration. The approved prototype is preserved by the `canvas-prototype-approved-20261130` tag and its existing review artifacts.

Optional SAM 2.1 files are never bundled or downloaded by the app or ordinary tests. The explicit development acquisition script can obtain the pinned candidate only with its qualification-consent argument. `models/sam2.1-tiny.json` pins a qualification candidate, not an approved production installer. After explicit acquisition, set `CANVAS_SAM2_ROOT` to its verified directory and run `npm run test:local-model`. The test evaluates a known foreground and must exceed 0.95 mask intersection-over-union. Real photograph quality and conversion licensing provenance remain release gates. Explicit local-folder installation/selection is connected and tested as described below; automatic model acquisition is not enabled.

No standalone installer, suite package, native OS integration or PDF/X-4 output is qualified by these development tests. Final shipping also requires the exact changed source to pass both native shells and the existing release/update checks.

## Dependency notices

`licenses/native/components.json` records the currently collected target, Cargo lock hash, component versions, source and notice-text hashes. `LICENSE-TEXTS.txt` retains the original texts, including vendored notices. Exact-commit supplements in `licenses/native-supplements/` cover license files omitted by published crate archives; their sources and hashes are in `licenses/native-license-sources.json`. Other target closures still require collection and review before redistribution.

Generate target-filtered Cargo metadata with `cargo metadata --manifest-path native/engine/Cargo.toml --locked --filter-platform <target> --format-version 1`, save it outside tracked source, then run `python3 scripts/native-notices.py --metadata <file> --target <target>`. This reads installed sources and pinned supplements; it downloads nothing and fails on missing texts or changed supplements. The model conversion provenance remains a separate gate.

## Connected native print

The existing Download workflow now uses the bundled print worker for ordinary
PDF and PDF/X-4. Selected pages retain vector paths, selectable text, embedded
images, clipping, transparency, mixed sizes, bleed and crop marks. Ordinary PDF
also retains safe web/email links. Folded sheets reuse the editor's signature,
binding and front/back planning, with isolated SVG resource IDs.

First-run setup verifies both bundled workers. Users may continue ordinary work
in sRGB or explicitly select Coated FOGRA39 in Color and print; the backend
requires the latter for PDF/X-4. Font bytes come from bundled assets or explicitly
imported local fonts. Font embedding restrictions, absent glyphs, mismatched
font identity and unsupported SVG content fail visibly. User-created font aliases
retain their explicitly imported font program. PDF/X-4 interactive links require
ordinary PDF instead. No external resources are fetched.

A separate owned print process can be canceled without touching an open Photo
session. Temporary job data is removed after confirmed worker exit. Failed cleanup
retains ownership and retryable data. The print and Photo workers have separate
lockfiles because their pinned upstream dependency revisions are incompatible;
both are components of the same Canvas app/package, never separately installed apps.

The print path currently accepts 1–100 pages, 20,000-pixel page sides, 64 font
files, 64 MiB of expanded font data and a 64 MiB job; PDF replies are bounded to
40 MiB. Every expanded font is limited to 16 MiB. Unsupported SVG constructs and
font coverage are checked before writing a deliverable.

Development proof uses pypdf 6.4.0, PDFium through pypdfium2 5.0.0 and Pillow 11.3.0.
These tools and Kura are not shipped, linked or required at runtime. See
test/qualification/pdf-proof.py and test/native/print.test.cjs. Separate print
dependency notices and exact lock identity are in licenses/native-print.
Generate them with the same notice collector and --engine print.

## Editable adjustment stacks

Adjustment values are translated from the shared renderer graph into the pinned
engine's typed commands before any document processing. Curves convert the UI's
downward screen axis into native output levels and retain independent RGB
channels. Custom gradient stops and photo-filter colors, levels output endpoints
and colorized HSL use the same tool-owned graph in both forms. Every layer keeps
its own mask, opacity, settings and enabled state; the original graph is retained
alongside the editable native checkpoint.

The editing viewport remains an approximate renderer preview; Apply produces the
native pixels. White balance, RAW development, shadows/highlights and the blur,
sharpen and local-contrast adjustment choices are not yet connected by this
stack adapter. Vector overlays and unconnected smart operations remain retained and fail visibly during native Apply. The painting and smart-filter integrations below are now connected.

Native tests cover every connected family, real changed pixels, saved/reopened
editable checkpoints, per-channel curves, custom gradient/filter settings,
independent float complements, channel mixing, opacity, ordering and masks.
The desktop journey also exercises real folder/component/brand persistence,
then exposure/levels/red-channel curves, print exports and reopening together.

## Native painting, files and optional local models

Photo Apply connects brush, pencil, pixel-layer erasing, mixer, clone/heal, spot healing,
remove, dodge/burn/sponge, blur/sharpen/smudge and color replacement. Pixel-layer
visibility/opacity, masks and selection-clipped strokes are retained. Round/square
brushes, supported dynamics, pressure/tilt/rotation data and deterministic seeds use
the pinned native commands. Textured/dual-tip presets and advanced retouch dynamics
remain unqualified and fail visibly. Color replacement requires an explicit 8- or
16-bit processing choice; the original source remains retained.

Twenty filter choices map to editable native smart filters. Ordered parameters,
opacity and separate selection masks survive native checkpoint reopening; masks do
not leak to later filters. Other filter choices remain visible retained requests,
with an explicit error if their adapter is not connected. The RAW develop operation
uses relative native temperature/tint controls, distinct from sensor decoding.

The native import chooser opens supported PSD/PSB, RAW/DNG and raster projects,
retaining original bytes plus an editable checkpoint. Import warnings require an
explicit acknowledgement. Imported pixel-layer targets and visibility/opacity/lock
changes are retained. The current linked workflow limits originals to 4096 pixels
per side and files to 128 MiB. Synthetic CFA DNG decoding and layered/smart-filter
PSD round-trips are tested; this does not establish every camera or PSD feature.
Native import references remain local to this tool's data store; portable archive
attachment/migration qualification is still required. PSD/native project export
preserves qualified layers; PNG uses the profiled native preview path.

The model manager explicitly imports the pinned SAM 2.1 Tiny folder, verifies all
file sizes and hashes, records progress, supports cancellation/retry/removal and
keeps weights outside the app. Inference uses a bundled worker thread with a finite
timeout; cancellation terminates and awaits that owned worker. No account or
separately installed runtime is required. The model remains a qualification
candidate: conversion/license provenance and real-photo quality are still release
gates. Production model download is not enabled. Other model families remain
unqualified. Source and runtime license notices remain unchanged and retained.

Use the real-model installation/inference tests only with an explicitly acquired
CANVAS_SAM2_ROOT. The Linux native-UI preflight exercises actual renderer/adapter
behavior without qualifying Electron. The final desktop journey uses both actual
SDK shells and an installed signed development fixture. Its chooser presentation
is stubbed to owned fixture paths; native OS chooser presentation remains a
separate target check.

## Editable vector and type layers

Native Apply retains rectangles, rounded rectangles, ellipses, polygons, stars,
lines and paths as editable native shape layers. Quadratic viewport curves become
native Bézier handles; rotation, visibility, opacity and locks remain retained.
Checkpoint and PSD shape reopening are tested. Photo Move, arrow keys, duplicate
and delete act on the selected vector layer and respect its lock.

Editable type uses the existing attributed Source Serif 4, Source Sans 3, Inter
and JetBrains Mono font resources. Both delivery forms bundle these same resources;
the scoped worker registers retained local copies, rejecting paths outside its
data directory and malformed font data. The app does not scan or download fonts
for this workflow. Other families need explicit import/qualification instead of
silent substitution. Native text stays editable in checkpoints and PSD, with
pixel-to-point conversion based on document resolution. Latin text/color and
round-trip coverage are development evidence; other scripts, typography fidelity,
vertical text and type masks still need broader qualification.

For float RGB, chosen sRGB paint/vector/type colors are converted to linear light
before entering the engine. Integer RGB uses encoded values. Mid-tone pixel tests
cover all three working depths; pure primary colors alone cannot detect this error.
During a gesture the viewport can use renderer placement. Committed edits request a coalesced native preview; Apply saves the native checkpoint and updates the design.

## Editable vector masks

Paths can produce native Bézier selection coverage or a separate editable vector
mask on the selected original, pixel, shape/type, adjustment or imported layer.
Mask history retains its position among layer transforms. Linked/unlinked,
enabled, density and feather controls, path replacement, removal, reset and undo
remain editable. Shape masks use a containing group so the original shape path
stays editable. Settings edits do not replace the retained path.

Native project output retains exact tested pixels and mask settings. PSD stores
density in an eight-bit field and coordinates as fixed-point fractions. The
connected export dialog explains that rounding; the renderer export fixture
checks exact encoded coordinates and flags, exact RGB and at most one alpha level
of edge difference for its tested curve. This is scoped evidence, not complete
PSD fidelity qualification. Native tests also cover cropped masks, locked
imported parents, type and empty pixel layers, source preservation and unrelated
document focus/selection. Retained work-path and affine linked-path editing are
described below. Perspective/warp inverse editing remains unfinished.

Run the real worker cases in `test/native/vector-masks.test.cjs`; the shared
renderer workflow supports `CANVAS_UI_VECTOR_MASKS_ONLY=1` and is included in both
actual desktop journeys with a restart check. Local passes do not qualify a
release or another operating system.

## Editable work paths

Paths connects Unite, Subtract, Intersect and Exclude to native ordered component
operations. Choose a first path and included paths; the result retains the
original Bézier components and leaves the input paths available. This is ordered
component composition, not a new analytic whole-path CSG implementation.

Load a result for direct-anchor or whole-path dragging. Edit anchors exposes
coordinates, independent incoming/outgoing handles, segment splitting, corner
and smooth conversion, anchor deletion and each later component's operation.
Rename and delete operate on saved work paths. Empty coordinates fail visibly;
canceled operations and results from changed photos or paths cannot commit.

Linked vector paths also support document-coordinate anchor edits and direct
anchor/whole-path dragging after affine rotation, scale, flips, shear and moves.
The renderer receives the matrices from the native transform frames, including
linked-mask groups. Editing freezes those existing affine matrices while
retaining their settings and layer frame. Other anchors stay in place; undo
restores the previous geometry and unfrozen transforms. Editing transform settings later
recomputes their frame through the existing transform workflow. Perspective and
nonlinear warp inverse editing remain unconnected and fail visibly.

Saved linked paths now use the actual transformed native shape geometry. The
native oracle compares the reported matrix to that geometry, with and without
a linked mask, and checks native-project/PSD exports. The shared renderer journey
checks coordinate edits, native pivots, anchor/path dragging, undo/redo and
save/load; desktop journeys verify retained geometry after actual app restart.
Pointer assertions allow 0.0001 document pixels for browser input quantization;
numeric edits and native geometry keep separate, tighter tolerances.
Use `CANVAS_UI_TRANSFORMED_PATH_ONLY=1` for the focused renderer workflow.

Selections and vector masks consume the retained native path directly. Native
projects and PSD exports include the saved paths with unique Canvas-prefixed
names. Unicode work-path names remain editable in native projects; PSD export
currently rejects them because the pinned writer's legacy path-name encoding
loses those characters. Rename the paths or retain a native project rather than
silently losing the names. This restriction is not full PSD qualification.

The worker tests check actual selection coverage, source preservation, exact
Bézier geometry after splitting, document focus and both saved-path formats.
Adaptive raster edge sampling can differ after splitting an unchanged curve.
The shared renderer journey exercises controls, cancellation, stale results,
save/load and Apply; both desktop journeys also check an actual app restart.
Run `test/native/path-operations.test.cjs` with the real worker, or use
`CANVAS_UI_PATH_OPERATIONS_ONLY=1` with the existing renderer preflight.

## Layer effects on selected layers

The nine Layer styles choices connect to native effects on the selected original,
pixel, vector/type or imported drawable layer. Color, opacity and the applicable
size/angle/distance controls remain editable. A new operation updates the matching
effect while retaining other effect types, including effects in imported native
projects. Targets stay bound to stable renderer layer IDs through reordering and
checkpoint regeneration. Per-layer effects render before global smart filters.

Native pixel tests cover every effect, selected-layer isolation, imported effect
updates, retained neighboring effects, checkpoint reopening and exact PSD preview
round-trips. The integrated renderer checks choosing an effect color, updating its
opacity without losing color/target, and selection changes between pixel/vector
and adjustment layers. The current compositor does not render effects on
adjustment-only layers; those requests fail visibly instead of saving invisible
effects. Choose a drawable layer for styles.

## Pen and imported mask ownership

The standard Pen uses the same Photo path saver as freeform and curved paths.
Its vector stays inside the image stack and retains its editable anchor link;
the outer design document does not receive a separate invisible path.

New imported-image mask strokes retain their original native layer ID, including
sampled-color erasing. Native replay validates each target and creates or updates
that layer's mask independently of current layer focus. Adjustment masks retain
their adjustment-layer scope. Pixel checks cover two imported layers, focus
changes, checkpoint reopening and visible failure for missing targets. Historical
strokes without a saved target retain the existing fallback behavior; their
original target cannot be reconstructed from a later selection.

## Moving created pixel layers

Select a created pixel layer in Layers, choose Move, then drag or use arrow keys
(Shift moves ten pixels). Locks refuse movement; undo/redo retain the same stroke
history. Each translation is recorded at its stroke position, then replayed using
the native nearest-neighbor affine transform after those strokes. This moves
existing pixels without resampling old clone/heal source coordinates. Later
painting and erasing occur at their new document coordinates. Renderer placement
uses the same event ordering; native Apply remains the final pixel result.

Tests cover interleaved paint/move/erase, clone sampling, empty layers, repeated
moves, invalid event ordering, exact native/PSD reopening and the connected
drag/nudge/lock/undo UI. Imported-layer translation now uses its ordered native history described below.
Free affine controls now include scale, rotation and flips. Perspective and warp controls still require integration.


## Imported movement and background native previews

Imported pixel, type, shape and group layers can be selected in Layers, dragged
with Move and nudged with arrow keys. Their stable native IDs bind painting,
masking, movement and property changes. An ordered imported history preserves
paint → move → mask → lock semantics instead of moving all old stroke positions
or applying the final lock before older edits. Legacy edits remain the baseline;
new actions record their order. Clear-mask/retouch actions remove their matching
history references. Lock state is read from the actual worker, including after
PSD reopening, rather than guessed from missing metadata.

Committed Photo edits and undo/redo queue a native preview without blocking input.
Only one request runs at a time; pending work coalesces to the newest graph.
A returned frame replaces the viewport only when it still matches the current
document, image and graph. Native failures remain visible and preserve the graph.
Preview requests never replace saved graph records or create project checkpoints;
Apply and Export remain explicit checkpoint operations. A Preview native result
button allows an explicit refresh. During imported dragging, the outline is a
placement hint; the native frame refreshes after the gesture.

Native tests cover interleaved imported paint/move/masks/locks, missing targets,
singular matrices, duplicate/missing history references, exact checkpoint/PSD
reopening and preview isolation. The renderer journey delays a real preview,
undoes while it is pending and checks that only the current graph is displayed.
It also exercises imported drag/nudge, locks, undo/redo and native refresh.
Perspective/warp controls, imported deletion/reordering and large-image preview
latency remain unfinished qualification work.


## Editable affine transforms

Transform and warp → Free transform applies to the original image, created
pixel layers, vector shapes/paths/type and imported drawable layers. Scale,
rotation, horizontal/vertical movement, flips, origin and interpolation use one
shared renderer/native validator. Perspective, distort and warp requests remain
explicitly unconnected; Preserve original must remain enabled. Exact source bytes
and editable layers remain retained.

Painted-layer transforms record their stroke position; original-image/imported
transforms use ordered image history. Later painting remains in document
coordinates. Vector/type transforms stay editable instead of rasterizing text.
Properties exposes recorded parameter transforms for editing and an explicit
reset. Original legacy pixel movements retain integer offsets and nearest
interpolation. Selecting a vector layer allows Move to drag it beyond its old
untransformed hit box.

Native tests cover rotation/scale, flips, paint-after-transform order, invalid
parameters, editable type, and exact PSD/checkpoint reopening. The renderer
journey exercises all target categories, edits parameters and verifies real
preview pixels. Linked paths retain their affine transforms during inverse-coordinate
anchor editing. Perspective and nonlinear warp inverses fail visibly while
their integration remains unfinished. General transformed selection/
handle geometry still needs further qualification.

Opening/restoring a Photo graph now queues its current native preview. The desktop
fixture checks the reopened frame and drains preview work before normal close.
The native UI fixture uses an immutable bridge like the desktop preload; delayed
preview/Apply tests control the owned fixture transport. Desktop delays run in
the fixture main-process IPC handler, never by replacing the protected renderer API.

## Saved alpha channels

Photo → Channels saves the current selection as a named native alpha channel.
Load restores the retained mask through selection undo/redo. Rename, replace
and delete use the same document history as other Photo edits; reopening keeps
their exact retained coverage. Saving channels leaves the visible composite
unchanged. Native checkpoints, history snapshots and layered PSD exports include
the channels, including soft and explicitly empty coverage. Crop applies to the
native channel alongside its image; the editable graph keeps original coordinates.

The native regression checks exact edge coverage, empty masks, all three working
depths, crop, filtered/masked scenes, checkpoint/PSD reopening and imported-channel
preservation. Conflicting imported channel names fail visibly instead of replacing
retained data. Imported-channel controls, RGB component viewing/painting, alpha
brush editing and Select and Mask outputs still need integration. Component
buttons in production fail visibly rather than redirecting painting to pixels.

Run the native channel checks with the bundled worker:

```sh
CANVAS_NATIVE_ENGINE=/path/to/canvas-engine node --test test/native/channels.test.cjs
```

The shared renderer journey exercises save/load, selection undo, rename
validation, replacement, deletion and reopening in both desktop shells. The
focused native UI preflight also accepts `CANVAS_UI_CHANNELS_ONLY=1`; it remains
a renderer/adapter check, not desktop-shell or release qualification.

## Editable layer masks

Add/select a layer mask from the layer controls or Properties, then paint with
Brush, Pencil or Eraser. Black hides, white restores and gray keeps scalar
coverage at every working depth. The native mask eraser restores coverage.
New strokes default to pixels; selecting a mask or adjustment chooses mask editing. Choose Edit layer pixels to return to pixel content. Pixel,
original-image, adjustment and imported-layer masks use the same renderer and
native adapter in both desktop forms. Vector-layer masks and other mask tools
remain visibly unconnected.

Pixel masks keep an ordered stroke cursor alongside paint strokes at every
layer move/transform. Later mask painting remains in document coordinates.
Enable/disable retains the native mask rather than flattening or deleting it.
Imported mask enabled/link state is inspected from the native document, including
older saved imports whose renderer metadata omitted it. Original files remain
unchanged. Existing erase records without an explicit target keep their earlier
black-mask meaning; new explicit mask strokes use native mask semantics.

Native checks cover black/white/gray/eraser coverage, selection clipping,
disabled/empty masks, pixel move ordering, checkpoint/PSD reopening, adjustment
masks, imported mask flags/source preservation/locking and invalid targets.
The shared desktop journey exercises target/color retention, undo/reopening,
lock and pixel/mask routing, and actual PSD export through the Photo dialog.
An isolated worker reopens that exported PSD and compares its pixels and mask
state with the real native preview.

Export returns its already-rendered native frame. The renderer retains it only
for the matching photo snapshot; a delayed export cannot attach a stale
checkpoint to newer edits or clear their dirty state. The renderer approximation
also supports pixel masks and their moves, including single-click mask strokes;
it remains separate from native algorithm and release qualification.

```sh
CANVAS_NATIVE_ENGINE=/path/to/canvas-engine node --test test/native/masks.test.cjs
```

The focused renderer/adapter preflight accepts `CANVAS_UI_MASKS_ONLY=1`.
That earlier mask slice did not include channel viewing/painting or Select and
Mask outputs; their later integrations are documented below. Editable vector
masks are connected above. Remaining mask/tool and full release gates still apply.

Design PNG uses DesignRaster through the existing scoped desktop adapter.
It captures retained Photo sources, stages only export-owned checkpoints and
fonts, composes a bounded float page in its own bundled worker, and returns a
profiled PNG to the existing file-delivery workflow. Temporary history records,
worker processes and job files are removed after completion; a cleanup failure
keeps the job tracked for a retry. Source captures restore the main worker's
previous active document. The same implementation serves standalone and installed
Solutions. See docs/capabilities.md for connected content, explicit precision
fallbacks and the unfinished unified-compositor requirements.

The Photo font registrar accepts bounded TTF/OTF and WOFF/WOFF2 data. Its WOFF
decoder is the same pinned wuff version used by print. Expanded byte counts and
private export aliases let design export enforce aggregate font capacity and
exact face selection without altering global Photo fonts. Root licensing is
unchanged; licenses/native includes the updated dependency notices.


The attributed compositor library in vendor/photocraft-gpu is retained from the
same pinned PhotoCraft revision as the native document engine. Its UPSTREAM.json,
original-file hashes, local patch and both upstream license texts identify the
source and precision/planner changes. Canvas-owned native selection and band
reduction live in native/engine/src/gpu.rs; no upstream GUI or service is started.

The existing rendering choice reaches both Photo and design PNG. Auto reports
the actual adapter/API/software flag or a CPU fallback; CPU only performs no
native compositor device initialization. Five native wrapper tests include strict graphics-API
float64/HDR/mask parity, no-device CPU behavior, fallback and premultiplied
reduction. Retained library unit, bounded-readback and device-loss regressions
qualify changed sources on a native-cache miss. Source/byte receipts retain those
checks so unchanged workers can be reused. This remains a development path;
physical adapter vendors, native OS artifacts, full design viewport/mipmap/cache
behavior and final release qualification are separate requirements.


### Design image filters

Design image brightness, contrast, saturation, hue rotation, blur, vignette,
grayscale and sepia now evaluate in the native source-preparation path.
The original serialized filter controls and retained Photo graph stay editable.
Native evaluation only flattens an owned temporary composite, after Photo's own
crop/resampling and before a design-frame crop, placement, masks and opacity.

Color controls use continuous encoded-sRGB formulas from the retained Fabric
renderer's GPU contract, returning linear float samples to the compositor.
Grayscale uses the existing average mode; sepia and hue use the retained matrices.
Vignette uses the retained CPU coordinate convention. Blur uses its deterministic
29-tap separable triangular CPU kernel, alpha-weighted RGB and clamped edge
coordinates. It deliberately avoids the GPU shader's per-fragment jitter and the
CPU implementation's out-of-row horizontal edge read. GPU/CPU byte-identical
appearance is not claimed; independent visual and performance qualification
remains required. Amounts are bounded, unknown filters fail visibly, and no new
runtime dependency or model is introduced. The existing 4096-side/16MP and native
checkpoint limits remain.


### Image frame borders

Image strokes now reuse the native shape-stroke pipeline as a separate frame
path. The image and border share one appearance group, preserving stroke-first
or image-first ordering and applying object opacity, blend, clipping and effects
once. Photo's source-placement and frame-crop transforms remain confined to the
image; its border follows the visible design frame. Editable Photo graphs remain
unchanged.

The existing compact stroke color/gradient picker and shape-options panel are
also available for images, including width, dash/phase and fixed/scaled widths.
Focused renderer checks compare ordinary bordered images to independent filled
frame geometry, test grouped opacity/order, and cover transformed clips,
filters, gradients, shadows, history, PNG parity and reopening. The retained
Photo crop journey also checks borders on resized/cropped float sources. Actual
standalone/Solutions and final visual/platform/artifact qualification remain
deferred until full implementation. No native rebuild or new dependency is
needed for this integration.


### Object backgrounds

Solid object backgrounds now use the retained Fabric renderer's
stroke-inclusive local dimensions, including images, shapes, text and nested
groups. A background receives the object's drop shadow; its contents do not
cast that same shadow again. The combined appearance retains object opacity,
blend, clips and connected outline effects. Background-only objects remain
visible even when their fill and stroke are empty. Images keep Photo source
placement separate from their frame/background.

The existing compact options panel exposes a solid/transparent background
color control through the same history API. Focused renderer checks compare
background and shadow placement to a separate rectangle reference, verify
single group opacity numerically, and cover nested image/text clips, history,
native preview/PNG parity and saved reopening. Actual platform and both-shell
release qualification remain deferred. The existing worker is reused.


### Design blend modes

One packaged mapping now connects sixteen design blend choices to the native
compositor: Normal, Multiply, Screen, Overlay, Darken, Lighten, Difference,
Exclusion, Color Dodge, Color Burn, Hard Light, Soft Light, Hue, Saturation,
Color and Luminosity. The same contract supplies renderer controls and backend
validation. The existing opacity/options popovers expose the selector without
adding another top-bar button. Each discrete mode choice keeps an undo step.

Composition continues in linear float working space, including the existing
native HDR/gamut behavior. Numerical checks use separate RGB and source-over
formulas on bounded sample colors at two opacity levels; they do not claim
general encoded-sRGB browser or Photoshop pixel equivalence. The renderer
journey covers all selector choices, nested groups/images/text with backgrounds,
borders, filters and clips, PNG parity and saved reopening. Unsupported
Porter–Duff operations such as source-in stay explicit; their stored value is
shown as unsupported until a user chooses a connected mode. The mixed-page
fallback fixture now uses that genuinely unsupported operation, preserving its
notice and complete ZIP behavior. No native rebuild or new dependency is needed.


### Retained font weight and oblique styles

Font selection now stays inside the explicitly selected local family while
matching available style first and CSS weight ordering second. Variable faces
keep their requested weight axis. Repeated requests that use one retained face
share one native font alias, rather than registering its bytes once per requested
weight/style.

When a regular static face must supply a bold request, native scene styles carry
the renderer's existing faux-bold flag. Missing italic faces use the existing
12-degree faux-oblique rendering, explicitly labelled synthesized in the toolbar.
The native request avoids stacking font-matcher skew on that explicit oblique
flag. Both base styles and per-character runs receive the flags. Exact local
face/script checks remain; no ambient/system replacement or font download is
introduced.

Focused checks measure additional bold ink, oblique displacement and native
fill-mask coverage, plus actual variable-font weight changes without faux bold.
The renderer journey uses an explicitly imported regular face and exercises
bold/oblique controls, history, mixed styles on a curve, gradient/stroke/clip
composition and saved reopening. These are functional integration checks;
browser/native faux-style pixel equivalence and independent typography
qualification remain. Divided-ligature fills and strokes use the shared coverage implementations
described below.


Local font imports now reject case-insensitive collisions with bundled or
retained family names before loading a FontFace or saving library data. Native
family matching also uses the same case-insensitive identity. Identical legacy
duplicate records remain usable; conflicting family sources or multiple distinct
files describing the same selected weight/style fail with an actionable unique-name
repair message. Existing records are never renamed or deleted automatically.
The renderer regression verifies rejected imports preserve the library count,
loaded face count and active document. New family imports now use the native metadata workflow below. Existing records
are preserved; ambiguous legacy descriptors still need an explicit corrected import.


### Text editing entry

Deferred placeholder selection now stops once input or composition starts. The
callback also checks that it still owns the current hidden textarea, so a quick
exit/re-entry cannot let an older callback select text in the new session.
Normal no-input entry still selects the whole placeholder after Fabric places
the caret.

A deterministic renderer regression sends the first input before the deferred
callback and covers ordinary/curved text, same-value replacement, composition
events and immediate re-entry, then uses real keyboard events for the remaining
characters. It verifies the complete text, curve preservation, native preview,
PNG and saved reopening. This fixes a reproduced first-character loss that
surfaced as a typography editing timeout. The older uninstrumented parallel
timeout remains recorded; neither native OS IME behavior nor load/performance
qualification is established by these focused synthetic event cases.


### Verified local font imports

Each explicitly chosen local face is inspected by the existing native font
decoder in its own bounded worker and owned temporary directory. Inspection is
behind the production setup gate in both host forms and does not modify active
Photo documents or their dirty state. A worker must exit before its temporary
files are removed. Input stays within eight MiB per file and the existing
decoder's sixteen MiB expansion bound; a family import stays within sixty-four
MiB. Font collections require separate individual faces.

An explicit family name groups the selected files into one import. Actual
weight, italic style and variable weight range are retained with the original
bytes. Browser validation and overlapping-style/range rejection happen before
saving any family or registering active document faces. The existing font manager
owns registration and removal after successful persistence. Bundled and existing
local names still cannot be overwritten.

Imported weight ranges feed the browser FontFace descriptors and the shared CSS
face-selection function used by native export. Real imported bold and italic
faces are selected before synthesizing a missing style. Other variation axes use
their file defaults; this workflow does not add arbitrary axis controls. Legacy
catalog variable records retain their existing compatibility behavior.

Focused tests exercise setup and session isolation in both adapter host forms,
four static faces and normal/italic variable WOFF2 imports through the actual
renderer, native preview/PNG equality, failed-batch preservation and saved
reopening. These are development checks, not final qualification of either
Electron shell or all target platforms. Existing licensed test/package fonts and
the unchanged native worker are reused.


### Divided ligature fills

Solid, gradient and pattern fill boundaries can divide an original shaped glyph.
Full-line shaping, joining and the original rigid path placement remain intact.
Caret clusters select text-space regions, including RTL and zero-advance glyph
tails. The pinned text renderer exposes that original glyph frame through a
small attributed API addition; no substring is reshaped.

Each paint samples the complete glyph and receives fractional pixel area at the
caret boundary. Paint contributions are then normalized against the original
whole-line white coverage before one text opacity/clip/effect pass. This avoids
a split seam and repeated translucent alpha at Arabic glyph joins. Disabled
regions remain transparent. Temporary paint and coverage layers are removed when
the shared result is created.

The regression covers Latin fi, Arabic lam-alef/connected words and a combining
sequence; straight, curved, reversed and disconnected paths; justification with
underline/strike/overline; solid/null/gradient/pattern paints; fractional opacity,
clipping and retained/fresh export equality. The shared renderer journey also
checks history, movement, native PNG equality and saved reopening in the journey
used by both host forms. These checks do not establish independent Photoshop
appearance or final actual-shell/platform qualification.

Limits remain explicit: non-rigid glyph deformation is not integrated. Caret-cluster regions and coverage-weighted paint mixing are
the implemented semantics; this is not a claim of independent character-shape
segmentation or a cross-application pixel match. Existing 4096-side,
16-megapixel mask and 200000-outline-command budgets remain. A glyph admits at
most sixty-four paint regions, and shared composition bounds its pixel work.
No font, model, dependency or tool download is introduced.

The required Clippy run also identified the existing approximate square-root
literal in vignette normalization. It now uses the standard f32 SQRT_2 constant;
the affected native filter and renderer checks remain required.


### Divided ligature strokes

Stroke paints can now change inside the same original shaped glyph. The full
outline is expanded with each requested width, cap/join and dash/phase before
caret regions divide its paint; the cut never becomes a newly stroked contour.
Fixed and scaled widths retain their existing transformation order.

Shared stroke coverage is the geometric union of the expanded outlines after
clipping them to their caret regions. The existing vector area rasterizer
antialiases that union once. Paint contributions use their unpainted coverage and
fractional caret weights, preserving translucent alpha across Arabic joins
without assuming every region has the same width or dash settings. The final
line receives its fill/stroke order, opacity, clip and effects once. Owned
temporary paint/coverage layers are removed after composition.

Selected-character width and dash controls keep the original editable text.
Geometry edits rebuild character-stroke coverage instead of resampling a cached
raster. Focused references compare different widths/dashes against whole-glyph
strokes away from their caret transition; complementary disabled halves must
recreate the original contour. Tests also cover native gradient/pattern alpha,
RTL, curves, reverse/compound paths, clipping, history and saved reopening.
The old divided-ligature preview fallback is removed; other unsupported-format
fallbacks retain their existing behavior.

The native 200000-outline-point bound covers both input processing and emitted
clipped geometry. Pixel/work bounds remain unchanged, and empty contributions
are skipped before fractional-area evaluation. Non-rigid glyph deformation,
fonts without usable vector outlines, independent cross-application appearance
and final desktop/platform qualification remain explicit limits.


### Text outline and effect ownership

The design editor's outline/hollow preset now projects its existing actual glyph
stroke, including transparent text, per-character overrides and curved placement.
It no longer relies on a layer-style silhouette derived from fill alpha, which
made hollow text disappear. Other design layer-style behavior is unchanged.

Applying unrelated effects preserves manual glyph strokes and independently
imported shadows/highlights. Removing a controlled preset clears its own native
properties. Global manual stroke edits release the outline preset's metadata
ownership while retaining other effects, so subsequent effect changes and saved
reopening do not silently revert the edit. Character-range overrides continue
to layer over their baseline.

The effects panel also reads imported raw shadows and text highlights when no
preset supplies them. Reading the controls does not adopt these fields as preset
metadata. Explicitly switching one off clears that targeted field; history restores
the complete original shadow, including flags such as non-scaling. Shape shadows
use the same reader and removal path. Imported-property removal, undo/redo and
saved reopening are covered by the shared renderer journey.

A narrow Fabric 7.2 compatibility wrapper keeps cache rendering for groups that
have clip paths. Upstream otherwise disables a group cache when a child has an
offset shadow, then calls the clip renderer without the cache context it requires.
Unclipped groups retain upstream cache behavior; the wrapper does not suppress
renderer errors or invent missing clip dimensions.

The shared renderer journey checks direct/hollow stroke equality, actual effect
switches, preset removal, independent-property retention, history, both curve
signs, nested clipping with child shadows, native PNG and preview-renderer JPEG,
and saved reopening. It is connected to both actual desktop journey definitions;
final actual-shell/platform and independent appearance qualification remains
deferred. The existing native workers and dependencies are reused.


### BMP design and Photo sources

BMP sources use the existing native decoder without an intermediate conversion.
The design and Photo file pickers, shared asset validator, image/background/pattern
projection and graph validator accept image/bmp. Design edits keep the original
local BMP asset behind the editable Photo graph and generated PNG preview.
The shared journey covers file insertion, original-byte preservation, native
Gaussian blur/apply, clipped patterns, tiled background, PNG parity and reopening.
The native design check compares BMP with an independently generated equivalent
PNG. This does not add AVIF decoding, animation flattening or new codec dependencies.


### RGB Photo export conversion

PSD, TIFF and editable native-project exports offer sRGB, Display P3, Adobe RGB
compatible and ProPhoto RGB compatible output profiles, 8/16/32-bit or current
depth, rendering intent and black point compensation. The engine converts a
temporary opened checkpoint before saving; the editing graph and checkpoint stay
in their sRGB working space. Output choices persist in the local Photo document.
The backend accepts only these bundled profile identifiers, never arbitrary ICC
paths supplied through the export request, and validates options before replay.

TIFF uses the existing layered writer, avoiding the flattening warning that
previously prevented layered Photo exports. Native tests reopen all four RGB
profiles at all three depths across PSD/TIFF/native projects, inspect embedded
profiles and editable paint, and compare colors after conversion back to sRGB.
The shared renderer journey checks actual export controls, PSD/TIFF metadata,
source graph preservation and saved presets, and is included in both desktop
journey definitions. Final actual-shell and independent color/interoperability
qualification remain deferred. Working-space color models/profiles, custom ICC,
soft proof, CMYK output and other formats' output color choices remain unfinished.


### Layered TIFF paths and editable Puppet Warp

TIFF Photoshop resources use the same clipping-flatness restoration and export
preparation as PSD. Saved-path name/length safeguards apply to both formats.
Editable Puppet Warp is prepared through the existing mesh descriptor writer
before TIFF export and restored through the existing import helper, including
nested and stacked smart filters at 8/16/32-bit depth. No new parser or worker
build is introduced.

Native round trips cover TIFF/native/PSD path renames, curves, clipping identity,
flatness, duplicate-name deletion and rejection of unsafe path-name encoding.
The shared renderer path journey now imports both PSD and layered TIFF and exports
native projects, PSD and TIFF through actual controls, then verifies saved metadata
and reopening. Both actual desktop journey definitions include the same workflow;
their final execution and cross-application fidelity remain deferred.

The upstream single locked-Background TIFF shortcut can discard saved paths.
The Canvas worker now writes an explicit Photoshop layer/resource block for that
RGB Background when needed, using the public pinned PSD-model/TIFF-block/codec
APIs. It retains the layer name and locks instead of converting the Background to
an unlocked layer. The existing export read-back check remains active.

The helper supports RGB with saved alpha, spot channels and Quick Mask, within
4096
pixels per side, a 384 MiB input/512 MiB encoded output, and a 768 MiB decoder
allocation budget. It reads/writes only through the existing authorized workspace
and atomically replaces the owned temporary export. Invalid type, dimensions or
depth and out-of-root files fail before replacement. Wider color/channel and
large-document work remain unfinished. Saved planes retain names, coverage, spot
color and solidity at 8/16/32 bits. TIFF composite transparency is marked
separately from saved alpha/spot samples, preventing an extra saved alpha channel
on reopening. Quick Mask retains its separate channel identity and selection
coverage alongside saved alpha/spot planes at all three depths, with TIFF Save
Transparency both off and on. Focused native tests cover both transparency configurations; the
shared renderer workflow exports a Background with a path and both saved plane
types, applies it to the design and reopens the saved project.

RGB output conversion now stages an isolated document through the pinned CMS,
with explicit transfer semantics: integer channels enter the CMS as encoded
profile samples, while float RGB enters and leaves through linearized profile
primaries. Integer outputs receive encoded destination samples before depth
quantization. This corrects a reproduced float error that survived round-trip
checks: the red component of a linear [0.25, 0.5, 0.75] patch converted to Display P3
was 0.3130 instead of approximately 0.2944. The independent primary-matrix reference
is [W3C CSS Color 4](https://www.w3.org/TR/css-color-4/#color-conversion-code).

The same helper serves RGB native import previews, Photo graph normalization and
explicit output-profile exports. Matrix/TRC RGB previews transform to sRGB before
PNG quantization. Alpha, Quick Mask, masks and saved channel coverage do not
receive RGB transfer curves. Editable colors and cached color surfaces follow
the profile transform; retained Smart Object sources stay editable.

Destination profiles remain the four bundled RGB choices. Invalid profile IDs,
depth/intent/boolean settings and malformed embedded profiles fail without
replacing the open document. Source RGB profiles must be valid matrix/TRC profiles;
other RGB ICC source types are not admitted by this path. The earlier non-RGB
import route remains separate and is not a claim of accurate custom-CMYK preview.
The four bundled RGB working profiles now use profile-aware paint/gradient/effect
inputs; custom destination ICC and soft proof remain unfinished.

Focused numeric checks cover an independent linear sRGB-to-P3 matrix, all nine
input/output-depth combinations with editable fill colors and scalar channels,
sRGB display conversion before quantization, and unchanged document state after
invalid requests. The first low-depth output regression and all failure receipts
remain preserved. Final independent color and cross-application qualification
remain deferred.
Native tests cover 36 Background source-depth/profile/container combinations,
identity/locks/paths/checkpoint preservation, unsafe-file rejection and unchanged
file bytes on failure. Final independent color and cross-application qualification
remain deferred.

Native-project clipping values retain precedence over stale Photoshop resource
bytes; only PSD/TIFF containers use resource restoration.

### Imported Quick Mask and Photo edit targets

An imported Quick Mask stays retained independently of Photo's pixel operations.
Native smart filters explicitly target pixels; bucket and smart-selection preview
fills also specify pixels rather than inheriting the imported channel state.
The previous inherited filter target edited Quick Mask instead of installing a
Smart Object filter, then failed when setting filter blending options.

Native regressions compare imports with and without Quick Mask through painting,
global/targeted smart filters, bucket coverage and smart-selection previews. They
also check retained mask coverage, saved alpha and unchanged source bytes.
The shared renderer journey imports a real native file, adds blur through the
actual controls, exports editable mask/alpha/filter state, applies to the design
and reopens saved work. Both desktop journey definitions use it; final actual
standalone/Solutions execution and release qualification remain deferred.


### RGB working profiles and retained sources

Image → Image color and depth connects sRGB, Display P3, Adobe RGB compatible and
ProPhoto RGB compatible working spaces at 8/16/32 bits. Existing saved profile
labels remain accepted. A per-render, deduplicated swatch batch uses the pinned
CMS; paint, vector/text colors, gradients, styles and bundled patterns receive
samples in the selected native space. Component edits, masks and saved alpha
coverage keep their scalar paths.

Gradient Map stops use native samples. Photo Filter tints use the kernel's
sRGB-curve encoding, including in float documents; its existing warming/cooling/
sepia presets pass through the same profile-aware resolver. This fixes a
reproduced float sRGB Gradient Map mismatch (red 188 instead of swatch red 128).

Retained history and retouch sources normalize to the destination RGB profile and
depth in a temporary document. Copied retained pixel layers normalize before the
existing layer-copy command. This fixes reproduced Adobe RGB history-depth and
float-to-8-bit layer-copy shifts. Source checkpoints remain unchanged, and mask
copies retain their scalar coverage.

Native checks cover display swatches across all profile/depth choices; vector
color overlays, gradients, patterns, adjustment colors, 48 history profile/depth
combinations, retained pixel copies, component edits and read-only/bounded swatch
requests. The shared renderer journey uses actual profile/depth controls,
undo/redo, profile-preserving export, Apply and saved reopening. Both desktop
journey definitions include it; final actual-shell execution remains deferred.

Custom working ICC, soft proof and non-RGB working modes remain unfinished.
LaMa and Real-ESRGAN still require sRGB through their existing native guards;
their wide-profile model input/output integration remains separate work. Final
color/interop, performance and release qualification remains deferred.


## Native text shadows in SVG

Deformed and affected path text can export glyph contours with a cropped native
shadow texture. The read-only sampler clones the owned styled layer, removes its
fill and disables the extra knockout introduced by hiding that fill. Editable
layers, source history and open Photo documents remain intact. Sampling is
bounded to 4096 pixels per side, 16 MP per frame, 64 MP of work and 32 MiB of PNG
data per exported page; source identities, PNG dimensions and renderer payloads
are checked. Glyphs remain paths; only the shadow is an embedded local PNG.

Character-highlight/shadow composition uses explicit linear-RGB filter inputs.
A single opaque text object on a flat opaque page also uses that filter pipeline,
provided it has no clip, stroke, character paint overrides, ancestor groups or
bleed. It is deliberately ineligible when independent objects could be covered
by the page backdrop. This is not general linear compositing for complex pages.

Development checks cover shadows, clipping, path text, opacity, character colors,
highlights, source save/reopen, malformed responses and Download. Stroke-edge
alpha and colored-page edge checks still exceed their unchanged tolerances;
complex colored compositions and final desktop qualification remain unfinished.
Nontransparent shadows explicitly refuse PDF until linear print blending is
connected. Zero-alpha shadows add no texture and retain the ordinary vector PDF
route. Use native PNG while the remaining vector/print appearance is unfinished.

Focused checks use the existing native UI preflight with
`CANVAS_UI_TEXT_ENTRY_ONLY=1 CANVAS_UI_VECTOR_ONLY=1 CANVAS_UI_SHADOW_VECTOR_ONLY=1`.
`CANVAS_UI_VECTOR_CASE` accepts the individual `shadow-*` cases; retain failed
fidelity cases rather than loosening their limits.


## Editable Halftone smart filter

Photo's existing Halftone control now uses the pinned native gallery's dot, line
and circle patterns. Pattern size (1–12), contrast (0–50), opaque foreground and
background colors, filter opacity, selected drawable target and selection mask
remain in the editable graph/native checkpoint. Colors use the same bit-depth
and working-profile conversion as other native painting. Use filter opacity or
a mask for transparency. Unsupported values fail before modifying active work.

Native development checks cover three distinct patterns, exact checkpoint
reopening/replay and palette preservation at 8-bit, 16-bit and float sRGB plus
float Display P3. The upstream gallery implements its own approximations;
this does not claim pixel equivalence with Adobe's filters.


## Manual Lens correction

Photo's existing Lens correction dialog now applies its four manual settings
through the pinned native lens smart filter: distortion, vignette amount and
vertical/horizontal perspective (each −100 to 100). It uses manual mode with
transparent edges and retains editable settings, target, selection mask and
opacity. Camera-profile auto correction is not enabled by this workflow.

Native checks verify pixel-identical neutral settings, individual/combined
corrections, exact saved checkpoint replay, vignette direction, masked opacity,
independent layers and invalid-input preservation of another open document.
The shared renderer/desktop journey exercises editing, undo/redo, reopening,
Apply to design and actual PNG export. Final platform/release qualification is
still pending.


## Advanced Lens blur and Smart sharpen controls

Lens blur retains six iris shapes, blade curvature, iris rotation, highlight
brightness/threshold, uniform or Gaussian noise, monochromatic noise and optional
transparency depth with focal distance/inversion. Its deterministic seed, editable
settings, targets, selection masks and opacity use the existing native smart-filter
path. Radius is bounded to the native command's 0–100 range. Saved alpha-channel
and target pixel-mask depth are connected through portable snapshots below.

Smart sharpen now retains noise reduction (0–100, default 10) alongside amount
and radius. Gaussian mode uses the retained Gaussian-based algorithm; true
lens/motion deblurring remains unsupported and fails
explicitly; the pinned command does not expose those models. No new engine, model
or dependency is required.

Native checks verify changed pixels for iris/highlight/noise/depth controls,
pixel-identical neutral blur, exact saved replay, deterministic noise, actual
sharpen noise reduction and rejection of invalid settings. The shared journey
checks editing, undo/redo, reopening, native Apply and PNG export for both desktop
shells' future qualification. Renderer preflight is development evidence; it
does not qualify an Electron shell or establish Adobe pixel equivalence.


## Editable Liquify brush workspace

Photo's Liquify dialog records source-coordinate strokes for Forward Warp,
Reconstruct, Smooth, clockwise/counterclockwise Twirl, Pucker, Bloat, Push Left,
Freeze and Thaw. Brush size/pressure/density/rate and per-point pen pressure/elapsed time are
retained. Holding the pointer records timed dabs; freeze/thaw influence subsequent
strokes in the same operation. Stroke undo and Clear stay inside the dialog;
Cancel discards those edits. Preview uses an ephemeral graph and never commits
the source document. Add/Update retains the editable strokes and shared filter
mask/opacity/target behavior. Nested targets translate document coordinates to
their owned contents. Original pixels and independent layers stay retained.

Native replay uses the existing pinned mesh implementation with four-pixel field
cells. Each operation accepts at most 64 strokes/8192 points and bounds estimated
brush work; excessive input fails visibly. Native checks cover exact checkpoint
reopening, deterministic replay, all ten tools, freeze/thaw, nested target
filtering, independent layers and malformed/oversized inputs. Shared UI checks
exercise actual dragging, preview without source mutation, dialog undo/cancel,
operation editing, history/reopening, Apply and actual PNG export. These checks
use synthetic mouse input; physical pen hardware and final desktop qualification
remain pending. Preview is explicitly requested rather than rendered on every
pointer move. Face-aware/global Liquify tools are not connected by this slice.


## Portable Displace maps

Displace now accepts an explicitly chosen opaque 8-bit grayscale/RGB PNG map,
up to one megapixel, 4096 pixels per side and 8 MiB. Red/gray controls horizontal
movement and green/gray controls vertical movement. Horizontal/vertical scale,
Stretch/Tile fitting, Repeat/Wrap edges, targets, masks and opacity remain editable.
The original PNG is embedded in the graph. At most four distinct maps are opened
as owned native documents below the photo; the existing engine embeds their map
channels into each smart filter and strips temporary document references. Cleanup
closes only owned session-tail documents and restores the prior active document.
No external map path is stored in the filter, and no additional software/model is
installed. Preview uses the existing ephemeral graph path; Cancel preserves work.

Development checks cover native/PSD reopening after map-cache removal, numeric map
preservation across working depth/profile changes, multiple maps, nested filters,
selection masks, independent layers and preservation of another open document on
injected failure. Shared UI checks exercise the local chooser, preview, settings,
history/reopening after deleting the chosen file, Apply, actual PNG export and
portable project backup/import. Final actual-shell qualification remains pending.


## Effect-specific Photo layer styles

Layer styles now show separate controls for shadows, glows, bevel/emboss, strokes,
color/gradient/pattern overlays and Satin. Shadows/glows retain spread/choke,
contours, noise and relevant technique/source/range flags. Strokes retain
inside/center/outside position and overprint. Bevels retain style/technique,
depth/direction, lighting, gloss and separate highlight/shadow paint/blend/opacity.
Gradients retain endpoint colors, geometry, scale and reverse; bundled patterns
retain choice, scale, angle, phase and linking. Satin retains its contour,
inversion and light geometry. Relevant effect blend modes remain editable.
Targets and original artwork use the same native style path as before.

Newly selected contour presets use at most 16 points, the pinned PSD writer's
Photoshop compatibility limit. scripts/build-style-contours.py derives the
attributed table from the pinned native preset data; the renderer build runs it,
and --check verifies reproducibility/source identity. Creation and PSD export
therefore share one curve instead of losing points on export. Imported native
contours are untouched. Existing bevel strengths and implicit stroke color/
position defaults survive opening and updating the new controls.

Native development checks cover parameter persistence, changed pixels, all ten
effects, exact checkpoint/PSD replay and all 12 bounded contour presets. The
shared actual-renderer journey exercises dynamic fields, legacy-document updates,
independent layers, editing/history/reopening, Apply and actual PNG export. Final
actual desktop/platform qualification remains pending; this does not claim all
Photoshop layer-style capabilities.


## Multi-stop effect gradients

Gradient overlays and gradient strokes now retain up to 64 color stops and
independent opacity stops. Choose two colors or custom stops; stroke effects can
switch between solid and gradient fill. Draft stop lists support add, position/
color/opacity editing, remove and opacity clearing. Cancel preserves the saved
operation. Switching fill/color modes retains the draft and saved stop lists.
Displayed invalid positions/opacities block Add/Update rather than applying an
older cached value. Custom color stops are opaque; use opacity stops for
transparency. Native validation rejects malformed, nonfinite or oversized lists.

Native stops use the existing working-depth/profile color conversion and remain
in native/PSD checkpoints. Development checks exercise real color/transparency
pixels, sorted stop data, checkpoint/PSD replay, 8/16/float sRGB and float Display
P3, plus the shared UI workflow through cancellation, mode changes, history,
reopening, Apply and PNG export. Final actual desktop/platform and broader
interoperability qualification remain pending.


## Custom effect and gloss contours

Custom contours now retain two to sixteen input/output points, per-point smooth
or corner flags and a name in the saved operation. Shadows, glows and Satin use
the effect contour; bevel/emboss uses the gloss contour. Edit a bounded bundled
preset as custom, add/remove/reset points, drag handles, or use numeric inputs
and arrow keys (Shift increases the step). Escape cancels an active drag without
closing the operation dialog. Cancel preserves the saved operation.

The read-only canvas.contourCurve extension returns 256 bounded samples from the
same pinned compositor LUT used to render styles. The editor waits for that
native graph before applying; invalid displayed values and unfinished drags
block submission. Prototype exports explicitly simulate this preview. Native
requests validate point count, order, range and corner flags and do not mutate
the open document. New custom curves follow the existing PSD writer's 16-point
budget; imported native contours are not silently reduced.

Focused development checks cover actual native pixels, exact native/PSD replay,
smooth-versus-corner rendering, invalid requests, unchanged open sessions, and
the shared renderer's drag/cancel/keyboard, preset editing, history/reopening,
independent siblings, Apply and actual PNG export. Both desktop journey sources
include the same workflow. Final actual desktop/platform and broader
interoperability qualification remain pending.


## Custom pattern overlays

Pattern overlay can now use a local PNG tile alongside the bundled patterns.
The chooser identifies the actual host application. Tiles retain their PNG bytes
in the editable operation, including transparency and embedded profile metadata;
they do not depend on the original file path. Limits are 8 MiB, one megapixel,
4096 pixels per side and four distinct active custom tiles per photo.

Replay opens an owned tile document, uses the existing RGB/depth/profile
conversion path, defines a native pattern and embeds it in the styled document.
Grayscale uses the existing grayscale-to-RGB conversion path. Unsupported source
profiles and import warnings fail visibly. Temporary tile documents and library
definitions are removed, with the previous session restored. This reuses the
existing native worker and dependencies.

The dialog retains a chosen tile when switching bundled/custom modes. Missing
tiles block submission; Cancel preserves the saved operation. Scale, angle,
phase, link, opacity and blend continue through the native style path. The shared
renderer workflow checks real chosen-file pixels, editing, history/reopening
after original-file deletion, independent siblings, Apply, PNG and portable
project import. Native checks cover transparency, actual tile colors, malformed
input, unchanged sessions and exact native/PSD replay in 8/16/float sRGB and
float Display P3. Final desktop/platform qualification remains pending.


## Bevel textures

Bevel/emboss now exposes no texture, bundled textures and a chosen local PNG
tile through the existing pattern workflow. Controls retain texture scale,
depth (including negative relief), inversion and linking. Missing custom tiles
block submission. Changing bundled/custom choices preserves the local tile;
selecting no texture removes its effect without discarding the retained source.

The scoped vendored engine correction resolves bevel texture identities and
copies the tile into the document, following the existing pattern-overlay path.
Its original MIT OR Apache-2.0 license and upstream notices remain retained.
Without this correction a texture ID could be saved while rendering no texture.
Native checks cover changed relief pixels, distinct bundled/custom patterns,
inversion, disabling texture, independent siblings and exact native/PSD replay.
Temporary custom definitions are removed; the three bundled working-profile
patterns retain their existing bounded reusable cache.

The same actual-renderer fixture serves both desktop journey sources and covers
choosing, guards, mode changes, Cancel, history/reopening after original-file
deletion, Apply, PNG and portable project import. Full actual desktop/platform
qualification remains deferred until the approved implementation is complete.


## Bevel shape contours

Bevel/emboss now has a separate Enable bevel contour setting and shape-curve
choice. It reuses the bounded preset/custom curve editor while retaining an
independent gloss curve. Both custom editors can remain open, and each must
finish its native sampling and validation before submission. Curve editing,
smooth/corner flags, preset conversion, enable/disable and saved operations use
the existing native style path; no worker rebuild is needed.

Native checks cover changed bevel height pixels, distinct presets/custom/corner
curves, independent gloss data, disabled-contour equivalence and exact native/PSD
replay. The shared renderer checks both editors, preservation of shape while
editing gloss, dragging/Escape/keyboard, invalid drafts, Cancel, history/reopening,
independent siblings, Apply and PNG. Actual desktop qualification remains pending.

The pinned compositor deliberately does not apply bevel contour Range or
anti-aliasing. A range-pixel test reproduced that limitation. These controls are
not exposed as functional: active requests other than Range 50 and anti-aliasing
off fail visibly while retaining the requested graph. Connecting their native
behavior remains an explicit implementation gap; no Photoshop-equivalence claim
is made for these settings.


## Nonlinear bevel gloss

The CPU and GPU apply the gloss curve to the lighting value and subtract the
original light-altitude threshold. Subtracting the curve's value at that
threshold incorrectly cancelled highlights and shadows on flat faces.
Linear gloss is unchanged. The focused native regression checks reference
flat-face pixels, exact editable PSD reopening and actual GPU parity:

```sh
CANVAS_NATIVE_ENGINE=/absolute/path/to/canvas-engine node --test test/native/bevel-gloss.test.cjs
```

Pinned Photoshop Ramp Peak and Double Ring files independently reproduce the
old error and show the correction. Double Ring edge differences, bevel contour
Range and contour anti-aliasing remain separate fidelity gaps; these checks do
not establish full Photoshop or desktop release qualification.


## Immutable selection coverage

Native selections can retain an immutable Gray8 channel checkpoint with an
original-source hash, checkpoint hash and original canvas dimensions. Paint,
masks, saved channels, filters, refinement and optional-model inputs read the
original coverage. A separate display cache holds at most eight bounded PNG
thumbnails and 32 MiB, revokes evicted Blob URLs and cancels obsolete reads.
Thumbnails never identify processing pixels or enter saved graphs.

Ordinary selection, smart-selection and bucket results use this reference path.
Transient model/refinement/region PNG output is converted once through the same
native full-canvas intersection route before publication. Legacy embedded PNG
coverage remains readable. The retained scalar plane must have zero default
padding, so expanded or negatively placed Smart contents cannot select pixels
outside the original canvas.

Preparation writes a durable ownership receipt before the checkpoint. The UI
finishes ownership after its document commit; uncertain saves retain recovery
owners and live undo/redo references. Save and authoritative reload reconcile
those owners. Cold cleanup requires the recorded native process to be absent,
and cleanup refuses persisted references or uncertain records. Source admission
is bounded to 512 coverage records and 128 MiB per original; it does not delete
history automatically. Existing source and canvas limits remain unchanged.

Focused checks include exact eight-bit mask values at all working depths,
crop/negative-padding semantics, native/session preservation, publication and
file-close faults, cold recovery, portable source association and actual model
consumers. Run the scoped checks with the built worker:

```sh
node --test test/photo-coverage-source.test.cjs test/photo-coverage-preview.test.cjs test/photo-coverage-publication.test.cjs
CANVAS_NATIVE_ENGINE=/absolute/path/to/canvas-engine node --test test/native/coverage.test.cjs
```

Actual renderer journeys cover draw/combine/feather, undo/reload/cancellation,
smart selections, region edits and Select and Mask. These checks do not admit
larger original files or replace final standalone/Solutions and release
qualification.


## Custom pattern painting

Pattern Stamp and pattern-filled Paint bucket can now choose a local PNG tile.
Tool preferences retain its bytes and name, and each saved stroke retains the
chosen tile and settings. Import uses the same explicit local chooser, validation,
profile/depth conversion and bounded pattern definitions as layer styles. Tiles
are prepared before painting and shared with later style operations. The limit
of four distinct active custom tiles covers painting and styles together.

A missing tile blocks Pattern Stamp before adding an invalid stroke. Pattern
bucket validates before preparing its native region; the saved coverage remains
separate from tile pixels. Reopening and continued painting do not require the
original file. Scale/angle, existing stamp alignment/blend/brush dynamics and
bucket region/blend controls use the existing native commands.

Native checks cover actual chosen colors/transparency, 8/16/float sRGB and float
Display P3, exact native/PSD replay, independent siblings, invalid input and
temporary library cleanup. Matching library patterns that existed before replay
are preserved; only newly owned definitions are removed. The shared
actual-renderer workflow covers real
stamp/bucket gestures, missing-tile rejection, retained preferences/strokes,
native region coverage, history/reopening after deleting the source file,
continued painting, Apply and PNG. Both desktop journey sources include it;
final actual desktop/platform qualification remains pending.


## Native file session ownership

Native imports and exports now restore the document that was active before the
operation, including rejected-size imports and failed exports. Closing a newly
opened temporary document alone could select the last existing document instead.
Import/export and nested TIFF path verification use the same ownership checks:
the temporary document must append at the expected index and remain the session
tail before cleanup closes it.

If another document appears, cleanup fails visibly and preserves the open
documents. Export directories remain retained when document cleanup cannot be
verified. Original operation and cleanup errors remain available together, and
their messages remain visible to callers. Focused native tests cover multiple
open documents, PNG/PSD/native/TIFF export, success/failure restoration and
controlled real-engine interleaving. Existing RAW/PSD and saved-path regressions
remain required; final actual standalone/Solutions qualification is deferred.


## Saved-channel Lens Blur depth

Lens Blur can now explicitly choose a retained saved alpha channel by stable
identity. Renaming the channel preserves the reference; missing/deleted/spot
channels fail visibly. The filter retains a bounded, versioned snapshot of its
scalar samples as little-endian f32 data, avoiding image gamma conversion and
byte-depth quantization. No model or external tool is required.

The scoped native engine extension stores that snapshot with the editable smart
filter and validates it during command/replay. Canvas captures depth before
entering nested filter documents and translates its pixel origin to their source
coordinates. Focused checks compare a nonuniform offset depth filter with the
same document-space raster operation, exercise nested targets/siblings, and
reopen the native project in a fresh worker after deleting the original channel.
A corrupt persisted snapshot now fails before returning cached pixels.

Pre-render validation reuses the existing bounded embedded-document reader
(eight levels, 128 MiB per source, shared 256 MiB decode budget). A weak document
cache avoids repeated validation without retaining closed documents; native
document copy-on-write invalidates its weak reference before edits. Bounds are
currently one megapixel per depth snapshot and 24 MiB of encoded depth data per
photo's active Lens Blur stack. Larger-depth and broad cache/performance behavior
remain qualification/implementation work.

The shared renderer covers the explicit channel picker, missing-choice guard,
focus changes, Cancel/edit/history, rename/reopening, unrelated siblings, Apply
and PNG export. Target layer-mask depth is described below; PSD depth
interoperability remains unconnected. Final actual desktop/platform, broad import fuzzing and independent
rendering qualification remain pending.


Layer-mask Lens Blur depth uses the same bounded scalar snapshot format. The
native read requires exactly one layer or channel source and does not change
the active session. Graph replay captures each target pixel mask before filter
wrapping, then translates its document rectangle for nested filter scopes.
The dialog requires a single target for mask depth; the backend rejects missing
targets or pixel masks. Disabled masks remain available as explicit raw depth
coverage, matching the retained engine's layer-mask depth semantics.
Saved native projects retain depth independently of the original mask.
PSD depth interoperability and large/deep-document performance remain pending.


## Linked-plane Perspective Warp

Photo's Perspective warp uses the retained Edit Perspective Warp command on its
Smart Object target. The editor splits planes vertically/horizontally, moves
linked corners with pointer, keyboard or exact coordinates, edits source layout
and destination geometry, resets destinations, previews without committing,
and retains interpolation and optional horizontal/vertical/auto straightening.
A single quad and multiple linked planes use the same native algorithm.
Source coordinates translate once when replay enters nested filter contents.
Cancel, operation edits, history, native-project reopening and Apply to design
retain the existing nondestructive workflow. Both shell journeys share the case;
final actual desktop qualification remains deferred.

The native command accepts 1–16 planes and finite corners within ±1048574 px.
Plane extents, source working memory and mapped output use the existing fallible
allocation budget. Source bounds stay within the pinned sampler's 32-megapixel
footprint limit. Admission evaluates the same 16-step probe, 4-pixel cells and
512-cell maximum as PhotoCraft 45066c4 before entering its infallible mesh
renderer; changing that pin requires updating and testing this agreement.
Oversized or nonfinite output is rejected before an edit is recorded, including
Smart Object targets. Stored plane parameters are validated before cached
previews. Liquify/Puppet/Perspective replay now propagates parameter errors
through the existing fallible filter callback.

The Smart Objects-prefixed automation alias remains prohibited by upstream
workspace policy; the permitted Edit command already records a native smart
filter on Smart Object targets. No automation permissions or filesystem
authority were widened. PSD Perspective Warp interoperability, imported sparse
content fuzzing, large-document performance and cross-platform rendering remain
to be qualified.


### Perspective Warp PSD settings

The existing scoped PSD prepare/restore helpers now retain Perspective Warp
interpolation and original straightening/layout settings in a bounded 128 KiB
Canvas descriptor field. Native PSD geometry still uses the upstream writer:
straightening is baked into standard plane vertices. On import, validated
Perspective filters normalize to the existing permitted Edit command so later
edits can re-render without the prohibited Smart Objects automation alias.
A matching geometry round trip restores the original layout/straightening;
when another editor changes geometry, the actual file's planes win and stale
straightening is dropped. Interpolation stays explicit. Unknown descriptor keys
remain in the upstream template. Metadata excludes nested templates, so repeated
exports replace one flat settings record instead of growing recursive copies.

Malformed/unknown-version retained settings fail atomically. External PSDs
without Canvas metadata use native geometry and default bicubic interpolation.
Tests force a filter edit/re-render after import rather than trusting PSD
appearance caches. Photoshop/other external-application rendering remains an
independent qualification requirement; same-engine round trips do not prove it.


## Gaussian Smart Sharpen and legacy setting correction

The retained native Smart Sharpen algorithm is Gaussian-based, with noise
reduction; its PSD writer likewise emits Gaussian removal. New Photo operations
now default to that supported Gaussian choice. Previous saved Lens-labelled
settings keep their original processing/pixels and are explicitly labelled
Legacy Gaussian when edited. They are not presented as actual lens deconvolution.
Saved unconnected requests remain visible rather than silently selecting another
mode. True lens/motion deblurring remain unconnected.

Lens Blur itself, including embedded depth, has no PSD smart-filter equivalent
in the retained writer. PSD export continues to fail explicitly, preserving the
native checkpoint/session; PNG and editable native exports remain available.
No invented Adobe descriptor or silent filter drop was introduced.


## Pattern-filled layer strokes

Layer styles now offer pattern strokes using the existing native FxPaint pattern
model, stroke coverage compositor and standard PSD FrFX/Ptrn encoding. Inside,
center and outside placement, size, opacity/blend and scale retain their native
semantics. Pattern strokes use the retained layer anchor, zero phase and angle;
unsupported placement controls are not exposed.

Bundled checker/stripe/dot patterns and explicitly chosen local PNG tiles use the
same preparation, profile/depth conversion, four-distinct-tile limit and library
ownership cleanup as overlays and painting. The engine resolves a real pattern
identity and embeds its pixels in the document before the temporary library
entry is removed. Missing/unpaintable patterns fail before document mutation.
The source PNG remains in the editable graph, so reopening, portable project
backup/import and continued editing do not depend on the original file.

Native checks cover placement, scale, independent siblings, custom transparency,
8/16/32-bit and Display P3 replay, missing data, and fresh-worker PSD reopening
with an explicit stroke rebuild from the embedded pattern after library cleanup.
Both desktop journey sources share the actual renderer chooser/history/export
case; final actual desktop/platform and independent external PSD/rendering
qualification remain pending. No new upstream crates or paint implementation
were copied: the pinned document/compositor/writer already contained this type.

Lens Correction connects manual distortion, red/cyan and blue/yellow fringe correction, vignette amount/midpoint, perspective, rotation, manual scale, automatic edge coverage and four edge modes through the same editable native filter. Existing documents retain neutral defaults for added controls. Manual scale remains 50–150%; native replay accepts bounded resolved scales up to 500% because Auto Scale may exceed the manual limit. Native checkpoints and focused renderer journeys are development evidence; independent application interoperability and both installed desktop shells remain final qualification gates.

RAW development exposes light/color, presence, sharpening, luminance/color denoise, grain and post-crop vignette controls in grouped panels. Both native Image and adjustment-menu entry points use this same retained smart-filter workflow and target selector. Decoding remains in the existing import workflow. Camera Raw PSD parameters exclude the runtime-only pixel target selector; verified descriptor controls survive fresh-worker PSD replay at 8-, 16- and 32-bit depth. The retained writer explicitly refuses nondefault vignette styles and highlight protection because their PSD mapping is unverified; editable native projects retain those effects. The bounded PSD preparation helper removes only the known legacy pixel-target selector and verifies Camera Raw settings against the existing descriptor encode/decode path before writing. Fractional levels that would be rounded fail visibly while preserving the original native checkpoint and active session; native/PNG exports remain available. Independent external-application qualification remains separate unfinished work.

RAW tone controls include four parametric bands with three ordered split positions and independent composite/red/green/blue point curves. The draft editor supports exact coordinates, pointer/keyboard movement, Escape rollback, add/remove/reset and up to sixteen points per channel. Its blue graph samples the retained native RAW interpolation through a bounded read-only request; it does not reuse layer-effect contour interpolation. Valid edits can apply while the graph is sampling. Integer curve settings retain fresh-worker PSD replay at 8-, 16- and 32-bit depth; fractional curve coordinates that PSD would round refuse explicitly while native projects retain them. Independent external-application qualification remains unfinished.

RAW color controls connect eight HSL bands, shadow/midtone/highlight/global grading wheels, blending/balance, shadow tint and red/green/blue primary calibration. Compact selectors preserve other bands/ranges; the grading picker supports pointer/keyboard movement, Escape rollback and reset. Hue 360 wraps to 0. The existing native algorithm handles processing and preserves alpha. HSL/grading settings retain fresh-worker PSD replay at 8-, 16- and 32-bit depth; calibration remains editable in native projects while the retained writer explicitly refuses its unverified PSD mapping. Independent application interoperability and calibration PSD mapping remain unfinished.

## Font contour coverage and linear design text

Ordinary and styled outline text now use the existing PhotoCraft vector rasterizer
for the nonzero fill rule. Overlapping font contours are united before pixel area
is averaged; adding signed areas and clamping afterward could turn a partially
covered pixel fully opaque. Counters and reflected text retain their winding.
Coverage accepts at most 200,000 line segments per color pass and reserves a
conservative 64 MiB geometry allowance within the existing raster memory budget.
Oversized text refuses visibly before a blank preview/export can replace valid work;
the source session remains retained and a subsequent valid render can proceed.
Color-glyph painting keeps its existing separate coverage implementation.

The isolated design worker uses a fixed linear text-blending operation because
design RGB inputs are already linear. PhotoCraft's encoded-RGB text gamma would
otherwise transform edge colors a second time. This operation accepts no paths
or color-setting overrides; ambient color-settings automation remains disabled.
Photo's own worker settings are independent.

Regression checks cover overlapping rectangles, holes, reflection, invalid and
excessive geometry, variable-font pixels, retained/fresh rendering and independent
float64 source-over color formulas. These corrections do not qualify SVG/PDF
edge fidelity, desktop packaging or a release.

## Patterned text in local vector and print exports

PDF exports paint repeated text textures as bounded placements of the original
embedded image inside native glyph contours. This avoids white seams introduced
by transformed PDF tiling cells. The repeat transform, offsets, one-axis repeats
and no-repeat extents remain intact. Glyphs remain vector paths and the original
tile is reused; no page-sized raster or new processing library is introduced.
Ordinary patterned PDF text uses the same native contour path as deformed text.

A page admits at most 10,000 tile placements across its text paints. Excessive
placements and unqualified translucent PDF tiles fail visibly while retaining the
editable document and native PNG export. Empty non-repeating axes produce empty
paint without iterating the repeated axis. A subsequent valid PDF remains usable.
The existing FOGRA39 choice still gates PDF/X-4; export does not change that choice
silently.

Focused renderer checks cover ordinary PDF and PDF/X-4 output intent and pixels,
affine and ordinary patterned text, repeats, retained data, explicit refusals,
cumulative admission and recovery. They do not certify PDF/X-4 conformance or a
release. Ordinary patterned SVG text keeps its existing font route and its
separately observed fidelity limitations. Other patterned vector shapes and
remaining SVG edge cases need their own implementation and fidelity evidence.

## Resolved stroke boundaries for vector export

Expanded text strokes now resolve their overlapping polygon boundaries before
SVG/PDF serialization. The native rasterizer already unions those polygons;
exporting every internal edge could leak the underlying fill in an otherwise
opaque stroke. The existing read-only stroke contour operation returns bounded
resolved paths, including after caret clipping. It does not alter saved geometry,
source layers, history or native raster coverage.

The implementation reuses the print stack's pinned Linesweeper and Kurbo
libraries. Each read admits at most 20,000 input/flattened points, 64 components,
two million aggregate sweep-work units and 200,000 intermediate output units.
Resolved output is limited to 20,000 commands, within the existing page transport
bound. Excessive or inconsistent geometry fails visibly; PNG and the editable
source remain available. Counters and independently combined opposing windings
retain their meaning.

This addresses internal stroke overlap artifacts. It does not establish general
SVG edge fidelity, linear PDF transparency, independent application compatibility
or release readiness.

## Retained lens and motion deblurring

Smart sharpen now offers explicit lens (disk) and directional motion restoration
alongside its existing Gaussian mode. The single Canvas-owned module uses
Richardson–Lucy iterations with normalized blur kernels and mirrored boundaries;
RustFFT 6.4.1 supplies the existing local FFT dependency. The algorithm reference
is W. H. Richardson, JOSA 62 (1972), DOI
[10.1364/JOSA.62.000055](https://doi.org/10.1364/JOSA.62.000055).
The implementation is independently written; no model or external program is
installed or required.

Versioned settings and original pixels remain in the native project. Restoration
requires RGB 32-bit float, finite nonnegative visible samples, scalar alpha,
at most 1,048,576 target pixels and 4096 pixels per side. Radius is 0.1–32,
amount 1–100%, iterations 1–32 and damping 0–100%; motion direction is
-180–180 degrees. An aggregate work budget can require fewer iterations on larger
targets. Positive HDR samples and alpha are preserved. Nonzero Gaussian noise
reduction is rejected in restoration modes rather than silently ignored.
The existing Gaussian mode keeps its original parameter semantics.

Apply validates a cloned graph before recording an edit and rejects stale or
canceled results. Cancellation checks exist between native FFT operations;
canceling the dialog rejects the result but does not yet abort a synchronous
command already running in the shared worker. Native project and PNG workflows
are supported. PSD export visibly refuses these filters, including nested source
documents, until a faithful filter mapping is verified; it never substitutes
Gaussian sharpening or silently flattens the retained source.

Focused checks cover independent direct-convolution samples, restoration of
known disk/motion blur, alpha and HDR retention, selection, invalid settings,
fresh-worker replay, history, reopen, late-result cancellation and Apply-to-design
PNG pixels. These checks do not qualify both desktop shells, large-image
performance, hardware behavior or release artifacts.

## Original glyph boundaries for divided PDF paints

Rich text exports retain both the per-paint contours and the complete original
glyph contours from the same native layout and deformation. The existing
read-only outline operation supplies the reference without changing editable
layers, retained previews or source documents. Both sets share the existing
sixteen MiB page transport budget.

PDF clips divided character paints to that original nonzero glyph boundary.
This prevents independently flattened paint cuts from leaking ink outside the
original contour, while retaining vector paths, counters, colors and geometry.
Missing, empty or malformed required reference contours fail visibly; no glyph
raster fallback is substituted. Ordinary SVG keeps its existing serializer.

Focused independent PDF proofs cover arc, wave, affine and RTL text, pixels
outside the native boundary and opaque interior colors. Native tests compare
the original reference against a fresh unpainted outline and preserve retained
pixels, layers and input data. This closes a PDF boundary defect, not the held
SVG color-partition seam or general vector interoperability qualification.

## Native paint regions and SVG rich text

The existing read-only outline operation can return bounded original caret
regions for a positioned horizontal text line. It uses the same measured
clusters and deformation as editing. Unbounded outside caret intervals are
clipped to the original ink bounds with a two-pixel margin. Region reads reserve
64 MiB and admit at most 10,000 regions and 250,000 combined outline commands.
Missing, malformed or unsupported requests fail before changing editable work.

SVG composes divided ligature paints in those regions in linear light, then
applies the original glyph coverage once. Whole-glyph paints retain the native
grouping and layer order; they use linear source-over rather than caret regions.
Positioned lines retain separate paint ownership. This avoids both an internal
caret seam and incorrect color assignment when ordinary glyphs overlap.

The shared renderer uses local vector fragment references in SVG filters.
A cumulative 64-million-pixel-pass page budget bounds this work; the existing
sixteen MiB glyph/reference/field transport budget still applies. The current
region path serves non-path rich text without print bleed. Other path/bleed
fidelity and general SVG/PDF transparency remain separate qualification work.
No glyph raster fallback, installed helper application or model is required.

Checks cover arc, wave, affine and RTL text, gradients, common opacity,
overlapping glyphs, mixed tracking, source/reopen behavior, malformed ownership
and valid retries. The bundled native SVG importer also verifies fractional
caret splits and translucent layer overlap against independent linear-light
color formulas, retaining both the original SVG and the active document.
These focused results do not qualify all SVG consumers, desktop shells or a
release.

### Rich-text paint ordering with print bleed

PDF exports request the same original paint grouping with and without bleed.
The print page extension does not change whole-glyph layer order or divided
glyph boundaries. Focused renderer checks compare three rich-text bleed cases
with native interior colors, retain path output without glyph images, verify
real ink outside trim and preserve the editable source. This does not qualify
other print transparency, SVG bleed or final PDF/X-4 conformance.

### Creating imported groups

The Photo imported-layer properties can wrap the selected layer or group in a
new pass-through group. The existing ordered edit journal retains a unique
identity across nesting, duplication, renaming, reparenting and portable saves.
Native replay uses the existing group command and verifies the original parent
and selected child. Locked ancestors, invalid identities/names and the existing
4096-layer/identity limits refuse before the retained original is changed.
The original native import and its checkpoint remain retained.

### Lossless imported ungrouping

Photo can ungroup a nonempty, neutral pass-through group using the existing
native command. Children keep their order and parent, and retained refinements
anchored inside, above or below the group are promoted without changing their
flattened placement order. The ordered journal preserves the original and undo.
Groups with opacity, other blending, visibility, masks, effects, advanced
blending, channel restrictions, artboards or links refuse rather than discarding
their appearance or retained settings. Locked groups and ancestors also refuse.
This path does not flatten or rasterize the group to bypass those restrictions.

### Replacing retained smart-object contents

Imported smart-object properties can choose a local image or native project,
review its import warnings, and replace embedded contents. A captured-graph
native preview must pass before the Photo edit is committed; canceled dialogs
or changed targets cannot apply a late result. Shared instances update together,
with every instance and ancestor checked for locks using exact string identities.
The existing capability-scoped document API reads only retained checkpoints in
the tool data root; ambient path-taking automation commands remain disabled.
Transforms, smart filters and the original import remain retained. Portable
projects include and remap the replacement source as well as the parent import.
Smart-object properties also expose **Edit smart-object contents**. After reviewing
the extracted native contents, Photo opens them with its existing painting,
layer and filter controls. **Apply contents to parent** saves a retained editable
checkpoint and reviews its replacement; shared instances retain their transforms
and filters. **Discard contents changes** returns without changing the parent.
Parent context is stored in the child draft so reopening can finish or discard
the edit. Active parent undo history is preserved while navigating; reopening
uses the normal fresh history plus the new contents-apply undo entry.

Contents extraction resolves copied identities from the server-owned rendered
checkpoint, verifies all shared-instance and ancestor locks, and closes owned
native child/parent documents before returning. A failed extraction or Apply
keeps the original parent and current draft. The editor admits at most eight
nested contents levels and retains the existing import, dimensions, graph-size
and supported-filter limits. It does not grant ambient native file commands.
Final standalone/Solutions and platform qualification remain separate.

Import warning acceptance stays bound to its original review and Photo document.
Canceling that review prevents a late acceptance reply from opening or applying
it, and a newer review remains open. Open/Apply cannot be submitted twice while
the review is processing. Contents Apply also retains the child graph and history
after a canceled parent preview or a pre-write parent-draft save error, allowing
an explicit retry. These focused checks do not qualify all filesystem failure or
platform lifecycle cases.

### Converting retained layers to smart objects

Properties and Layer → Smart object → Convert to smart object convert retained
pixel, shape, type layers and supported groups using the existing native command.
The same Layer workflow opens or replaces retained contents. Conversion preflights
the proposed native graph before adding history; an empty-layer refusal or canceled
preview leaves the current graph and history unchanged. Logical layer identity,
outer appearance and original import remain retained. Masks move into the editable
embedded source with their conversion-time state; subsequent outer masks stay
separate. Converted objects support contents editing, undo/redo and portable replay.

Conversion refuses locked members/ancestors, linked/artboard/advanced blending
settings, child-targeted operations and refinements that would become hidden inside
a converted group. Pass-through groups with adjustment or non-normal children also
refuse to preserve their interaction with outside layers. Move those dependent
edits before converting; unsupported choices do not silently flatten them. Local-source relinking remains unconnected.

The focused masked pixel, shape and group samples retain exact pixels. Editable
type retains text, font, size and bounds, but the tiny type sample has a native
antialiased-edge difference up to six channel levels. This is a retained fidelity
finding, not a relaxed release oracle or a claim that type conversion is qualified.
Independent text/interop and final desktop/platform qualification remain required.

Reset Transform and New Smart Object via Copy share the same captured-graph
preflight and history path. Reset restores intrinsic scale/orientation at the
current placement center while retaining smart filters. Independent copies retain
their own contents identity, so replacing a copy leaves the original unchanged.
These two actions use a selected-layer, embedded-contents native scope. It admits
only the exact requested operation/target and restores the original authorization
gate on success or failure. Nested path checks and general ambient-command denials
remain in force; external linked sources require explicit embedding/replacement.

Photo’s Smart object workflow also embeds PSD-carried UUID contents into the retained smart object. It reuses the native shared-source operation inside the selected memory-only scope, preserves source bytes and placement, checks all shared-instance locks and refuses actual external paths or unsupported filter warnings. Already embedded contents remain embedded. Photo journals the action for undo/redo and portable replay; local external source management is described below.

Photo’s Smart object workflow supports Relink local source and Refresh local source. Relink opens the actual host’s OS file chooser and retains a private device-only file reference alongside an immutable import snapshot. Refresh reads only that previously chosen reference, compares its hash and opens the existing import review before changing the graph; unchanged or unavailable sources preserve the current work. No background file watcher, download or external application is required. Shared contents update together, independent copies retain separate update transactions, and Embed Contents or plain Replace Contents clears the corresponding link. RAW decoder changes use the retained snapshot while preserving its chosen source reference.

Portable projects include the reviewed source snapshots, without the original device path. Reopening a portable project renders those snapshots; refreshing requires Relink on the new device. This workflow uses the existing graph journal, native replacement and archive contracts rather than native ambient file access. Adapter host fixtures and renderer development tests exercise these paths; final installed-shell and release qualification remains outstanding.

Saved alpha-channel coverage supports Move-tool dragging, keyboard nudging and editable Free Transform movement, scaling, rotation and flipping. Transforms retain their position between channel strokes and use the existing native scalar-channel target; RGB and neighboring alpha/spot channels remain separate. The shared native preflight validates a proposed graph before adding nudge, apply or reset to history. Preview shows the channel, Load uses its transformed coverage, and replacing a saved channel clears its prior strokes/transforms. Deselect an image selection before transforming the whole channel. Dragging previews coverage against its exact native scalar default without rebuilding the scene or changing history on each pointer sample. Release commits one validated edit; Escape or pointer cancellation discards the drag while retaining the selection. Escape during native preparation discards its late result; it does not abort native execution. Saved-channel Perspective and four-corner Distort also retain editable settings and use the full original channel canvas as their reference rectangle. Their proposed graph, Preview, Apply, Reset and ordered stroke replay share the existing native projective transform command. Saved channels also connect the existing Warp presets, cylinder and sixteen-point custom mesh through a channel-only scalar operation. Mesh handle Escape restores its starting position without dismissing the settings dialog; Preview, Apply, reopening settings, Cancel and Undo retain the editable graph. Native admission requires 0–1 coverage, source coverage inside the original canvas, source/output regions up to four megapixels and 4096 pixels per side, and a 256 MiB working-memory ceiling. Signed/extended scalar values and off-canvas coverage refuse before mutation because their current native warp behavior is not qualified. The native operation preserves the scalar default and neighboring alpha/spot planes. Saved channels also connect Puppet Warp through the pinned native solver and scalar-mask renderer. One to 64 editable pins, modes, mesh density, expansion, rotation and depth use the full original channel canvas. The pin context shows scalar channel coverage, with Preview, Apply, reopening settings, handle Escape, Cancel and Undo retaining the graph. Native source/mesh/output and memory checks run before the channel edit; RGB and neighboring channels remain unchanged. Vector/adjustment/smart component targets still require integration.

Photo operation workflows recheck visible numeric fields before Preview and Apply. The controls expose their declared bounds and accept supported fractional values; empty or out-of-range fields cannot submit an older valid setting. Pending Apply disables duplicate submission and parameter editing while keeping Cancel available. Transform preflight captures settings by value, and completion closes only its own dialog so a canceled operation cannot close a newer review.

Original-raster, generated pixel-layer and imported-raster Red, Green and Blue components support Move-tool dragging and whole-canvas keyboard nudges (arrows: one pixel; Shift: ten). Ordered native journal actions retain their placement between paint strokes. Direct stored-sample copying preserves the other RGB components, alpha, masks, profile and HDR values; newly exposed component pixels inside the original canvas are black. The target must be an unlocked RGB raster with no image selection, up to four megapixels and 4096 pixels per side. Pixel contents outside the canvas stay retained. Native preflight checks the image selection and selected target as well as document, graph and channel; Escape during preparation or a changed target discards the late result without adding history. Generated pixel moves retain stroke/mask replay positions in their existing move history. Layer masks stay fixed during a component move; resetting whole-layer transforms retains component moves and remaps vector-mask history positions. Locks block new edits without invalidating earlier saved moves. Imported raster moves retain logical copy/group identities through the existing ordered native journal; native effective locks enforce parent locks as well as the selected layer lock. Physical native abort and vector/adjustment/smart component targets remain unfinished. Live dragging uses ephemeral native composites with one preview in flight and coalesces newer offsets; it preserves alpha and upper layers. The temporary frame leaves the document and undo history unchanged. Release waits for the owned preview to finish, then uses a fresh native preflight for one edit. Escape, pointer cancellation, target/selection changes and preview errors discard the proposal; a zero-distance click creates no history. Large-image preview performance still needs qualification.


### Original-image smart-object workflow

The ordered native journal now accepts the explicit `base` target for original-image
conversion, contents replacement, reset and embedding. Saved backend layer maps resolve
that target for contents extraction and local-source management, without exposing transient
native IDs as imported inventory. Source strokes and masks stay in the original graph;
conversion captures the internal mask state, and later parent masks replay separately.
The existing Photo contents editor, captured Apply/undo, portable source references and
private local-link records serve this target as well as imported smart objects.
Current original locks refuse contents opening/refresh; new direct pixel painting requires
Edit contents and rejects during graph validation. Generated pixel/shape workflows are
described below; independent original copies use the retained-layer workflow below. These development checks do not
qualify installed desktop shells or release artifacts.


### Generated pixel smart objects

A generated pixel layer records conversion at its existing stroke/mask history position.
The same move history then retains outer transforms, reviewed replacements, reset and
embedding; source pixels require Edit contents after conversion. Current outer mask flags
are separate from the conversion-time source mask state. Contents and source-link operations
resolve the stable `{kind: "pixel", id}` target through saved backend layer maps. Portable
reference traversal retains and remaps replacements nested in that history. Current locked
instances still replay their earlier edits while refusing new contents operations.
Independent generated pixel copies replay conversion separately through the existing layer
duplication helper. Each resolves its own native contents identity; editable replacements,
source history, masks, placement and targeted operations remain retained. The smart-object
menu uses native preflight before committing the copy and selects it only after success.
This route currently admits ordinary generated pixels; retained refinement placements
still require integration. Existing native binaries and dependencies are
reused, and final installed desktop/release qualification remains unfinished.


### Generated vector smart objects

Generated shapes and unlinked paths record conversion in their ordered transform history.
The existing native source remains a shape or path inside contents; conversion-time masks
stay there, while subsequent masks and transforms act on the outer instance. Contents,
replacement, reset, local source refresh/embedding and independent copies use stable vector
targets resolved through saved backend layer maps. Portable archives retain nested source
references. Locked targets replay retained work but refuse new contents operations.

Converted vectors use the existing native transform workflow for scale/rotation/warp and
native preflight for nudges/reset. The Move tool reuses the bounded native drag queue: one
preview in flight, coalesced offsets and no graph/history mutation before release. Current
document, view, selection and target must still match before the final preflight commits.
Escape and pointer cancellation discard the proposal; cancellation does not physically abort
the native command. Source geometry/color controls move into Edit contents after conversion.
Generated text conversion retains its existing fidelity hold; linked work paths refuse
conversion to preserve their identity. These development checks do not qualify final installed
shells, large-image performance or release artifacts.


### Original-image independent smart copies

New smart object via copy captures the original smart layer into an owned pending history
checkpoint without resolving it to a paint target. The existing retained-layer copier has a
strict smart-object mode: restore only the declared layer from the matching original/dimensions,
retain its scalar/vector masks and appearance, then use the scoped native independent-copy
command. A generated pixel owner references this immutable nativeSmartSource; no imported
inventory or whole-scene rebase is fabricated. Portable reference traversal retains/remaps it.

The copied layer reuses smart pixel contents/replacement/source management and native transforms.
Original and generated smart pixel dragging now share the same native queue as converted vectors;
no temporary preview mutates the graph. Pending captures block quit until committed or canceled.
Cancellation removes only the pending source; cleanup failure retains its receipt for retry.
If graph mutation succeeds but draft persistence fails, finalization keeps the referenced
checkpoint so Save can retry without losing the copy. Saved source edits replay before final
original visibility is applied, retaining earlier mask strokes when the original is hidden.
These are development checks; final installed shells, artifacts and release qualification remain
unfinished.


### Imported shape appearance

Photo Properties exposes Edit shape appearance for retained native shapes, including shapes
inside smart-object contents. Preview and Apply use the existing native shape command through
the typed edit journal. Solid/Gradient/None fill and stroke choices, stroke width, opacity, alignment,
caps, joins, miter limit, dash lengths and offset preserve editable geometry. Keep existing
retains imported gradient and pattern paint while changing stroke styles. Gradient replacement
supports linear, radial, angle, reflected and diamond styles; color-stop alpha, opacity stops,
segment midpoints, scale, angle, offsets, reverse, dither and alignment. It reuses the effect
stop editor with native shape limits. Choosing Gradient explicitly replaces paint using the
displayed sRGB swatches; Keep avoids SDR quantization of imported HDR paint. Retained RGB pattern placement is also editable; explicit local shape-pattern tile import is connected below. Locked ancestors refuse changes.

The read-only picker converts its temporary native document to 8-bit sRGB before reading
swatches; Apply converts chosen sRGB colors into the graph's working profile/depth. The source
document, its HDR paint values and graph stay unchanged by inspection or Preview. Native
Puppet conversion projects the resulting Smart Object in the layer list, so its source shape
is edited through contents. Focused development tests cover native replay, independent copies,
masks, portable saves, working profiles and depths, Preview/Apply, Undo/Redo and contents Apply.
Final installed standalone/Solutions and release qualification remain outstanding.


### Retained native text content

Photo Properties exposes Edit retained text for imported Type layers. The shared tool-owned
dialog reads source text, previews an isolated proposal, and applies text/anti-aliasing edits
through the native journal with Undo/Redo. The native changed-span replacement preserves
unchanged character and paragraph styles, text shape, transforms and masks. Explicit layer
names remain stable. Copied targets edit independently; locked ancestors refuse changes.
No-op Apply, Preview and Cancel do not mutate the graph or history. Current-target/dialog
identity checks discard late responses. Existing native font warnings remain visible.

The retained-text dialog now connects the character and paragraph formatting controls described below.
It accepts up to one million UTF-16 units of well-formed text without null characters and
uses the existing native anti-aliasing choices. It installs no fonts. Focused checks cover
mixed styles, Unicode, paragraph/transform retention, portable native replay, copied targets,
locks, Preview/Cancel/Apply, Undo/Redo, save/reopen, Apply to Design and native PNG export.
These development checks do not qualify installed desktop shells or release artifacts.


### Retained RGB shape patterns

Editable Shape layers now render retained RGB pattern fill and stroke using the pinned
compositor sampler and existing vector coverage. Sampling uses bounded 256-pixel regions
with one prepared-pattern cache and stable paint frame; transparent texels, rotation,
minification, linked layer origins and offsets stay coherent across region boundaries.
Pattern readback/edits retain name, identity, scale, angle, link and phase. Missing exact
assets, unsupported non-RGB assets and invalid placement values refuse instead of painting
an empty replacement. Ordinary non-pattern shape rendering retains its existing fast path.

Photo's shape appearance dialog can reuse a pattern already present in that shape's fill
or stroke and edit scale, rotation, origin link and pixel offsets. Keep remains the default.
Native float noise is rounded for display only; the retained draft value changes on user
input. Explicit local shape-pattern tile import is connected below; Pattern Fill placement controls are
connected as described below. The current PSD decoder represents tested pattern shapes as editable
Pattern Fill layers with vector masks; the path and tested paint metadata/color survive,
and Pattern Fill placement is editable through the controls below.

RGB working-profile/depth conversion now stages document pattern texels with their individual
sample types and preserves asset IDs and alpha. Native Fill rasterization also retains the
document pattern library and original paint frame. Focused checks cover native cache-depth
equality against Pattern Fill, 8/16/32-bit sampling across region boundaries, transparent
texels, dashed strokes, native reopen, missing assets, RGB profile/depth color preservation,
tested PSD paint/vector-geometry round trips and the renderer's Preview/Apply/Undo/Redo/
save/reopen/Apply to Design workflow. These are development checks; independent PSD oracles,
other color modes, large-document performance, GPU and installed-shell/release qualification
remain required.


### Imported Pattern Fill placement

Photo Properties now exposes Edit pattern placement for retained Pattern Fill layers, including
pattern shapes the current PSD decoder represents as Fill plus vector mask. Current native
classification drives availability, so older saved graphs need no reimport or destructive
migration. Solid and gradient Fill layers do not show these pattern controls. Preview/export
state carries the classification; Properties refreshes when it changes without replacing
actively edited input fields. Full pattern metadata is read only for the selected layer.

The dialog reuses the tool-owned shape placement controls with Pattern Fill labels and Keep
as its default. Typed journal edits send only changed scale, angle, link and offsets. Asset
identity, vector/pixel masks and other layer appearance remain retained. Current target and
ancestor locks are checked; native replay also refuses incorrect source kinds. No-op Apply
and Preview/Cancel leave graph/history unchanged. Copied targets edit independently and
portable replay retains their placement and masks.

Focused native/renderer checks cover PSD import, legacy graph metadata, distinct solid/
gradient/pattern classification, read-only inspection, placement, validation, locks, copied
targets, exact portable replay, Undo/Redo, save/reopen and Apply to Design. Pattern asset
replacement/import, solid/gradient Fill editing and full installed-shell/release qualification
remain outstanding.


### Imported text character and paragraph formatting

The retained-text dialog exposes explicit changes with Keep defaults, for the whole
Type layer or the selected Unicode characters. Selection offsets convert from the
textarea's UTF-16 boundaries to native Unicode character indices and reject split
surrogates or empty selected ranges. Only changed style keys enter the typed journal;
unselected character styles and untouched paragraph properties remain retained.

Controls include the four bundled font families, point size, tracking, leading or
automatic leading, baseline shift, horizontal/vertical scale, capitalization, baseline,
kerning, underline, strikethrough, faux bold/italic and ligatures. Paragraph controls
include left/center/right and justification variants, auto/LTR/RTL direction, indents,
before/after spacing, automatic-leading percentage and hyphenation. Paragraph changes
affect paragraphs touched by the selected range. Metrics are source point values,
preserving the layer transform. Retained font/size summaries identify mixed runs.

The native formatter checks the current text length, source kind and ancestor locks.
Explicit bundled-family changes use the existing font helper in both Photo and the
separate Design export worker before reopening checkpoints. Missing-font warnings
remain blocking; the renderer regression reproduced the cross-worker registration
gap before the fix. No new font download, model, dependency or native build is needed.

Focused model/native checks cover mixed paint, emoji ranges, untouched runs and
paragraphs, geometry, original bytes, copied targets, portable replay, invalid ranges,
locks and source export through the independent Design worker. Renderer coverage
extends the existing text Preview/Cancel/Apply, undo/redo, save/reopen, Apply to Design
and PNG workflow. Full real desktop shells/platform/release qualification remains
pending. Direct solid color/opacity formatting is connected below. Per-run gradient formatting, arbitrary local-face import and other
approved remaining editing/interoperability/performance work are not claimed by this slice.


### Imported solid and gradient Fill appearance

Photo Properties classifies retained Fill layers using the current native document,
including old saved graphs, and exposes the matching solid/gradient editor. Pattern
Fill placement retains its separate entry. Keep defaults and Preview are read-only;
Apply journals only changed fields and rejects the wrong native subtype or locked
source. The shared shape dialog is reused without exposing stroke or geometry
controls for Fill layers.

Solid Fill changes independently update sRGB picker color and alpha. Alpha-only
changes retain the full native color values; color-only changes retain native alpha.
Gradient changes independently update styles, placement, stops/stop alpha, transparency
ramps, midpoints, reverse, dither and alignment. Placement edits leave stored stops
untouched. Explicit color replacements use the working-profile swatch path. Source
masks, original files, copied identities and portable replay remain retained.

The renderer regression exposed an existing shared gradient offset-unit defect:
percent-labelled controls were passing native fractions. The shared draft/paint
conversion now maps 12% to 0.12 and round-trips existing placement. Focused neighboring
shape checks cover the shared control path. Existing graph offsets retain their
stored native interpretation; this change does not migrate old user edits.

Focused native checks include all four bundled RGB profiles at 8/16/32 bits, HDR
solid-color precision during alpha-only edits, gradient stop/transparency retention,
masks, copied targets, wrong-kind and locked requests, old inventories and portable
projects. The renderer workflow covers both Fill kinds, color/alpha and gradient
placement/stop edits, Preview, Apply, undo/redo, save/reopen, Apply to Design and PNG.
Picker replacement remains SDR sRGB; arbitrary HDR/model-channel color pickers and
type-changing a Fill layer are not claimed by this editor. Full actual desktop
shell/platform/artifact/release qualification remains pending.


### Retained text color and opacity

The imported Type formatting dialog now changes solid sRGB color and color opacity
independently, for the whole layer or the selected Unicode characters. Keep retains
mixed run paint. Explicit color replacement preserves each intersecting run's alpha;
opacity-only changes preserve its native RGB values, including HDR precision. Font,
paragraph, geometry, masks and characters outside the requested range stay retained.

The existing typed text journal validates these paint fields. Replay converts picker
colors using the current working-profile swatches (and the established direct sRGB
path), intersects current native run boundaries and submits one bounded run-color
edit. The existing native transport limit fails visibly for an oversized operation;
empty text requires characters before a paint change. Native source kind, range and
ancestor-lock checks remain in force.

Focused native checks include mixed-alpha emoji ranges, copied targets, exact untouched
styles, masks, original bytes, portable replay and all four bundled RGB working profiles
at 8/16/32 bits. Profile checks inspect the actual saved checkpoint rather than replaying
it in another profile. The renderer workflow includes paint Preview/Cancel/Apply,
undo/redo, save/reopen, Apply to Design and PNG. No new native worker/dependency or
font/model installation is needed. Per-run imported gradient/pattern paint, arbitrary
local-face handling and full desktop/platform/release qualification remain pending.


### Explicit local pattern tiles for shape paint and Pattern Fill replacement

Shape appearance now offers Local PNG pattern for both fill and stroke. Pattern Fill
appearance offers the same explicit replacement alongside Keep and retained-asset
placement. The existing native file chooser/importer validates PNG tiles up to
8 MiB, one megapixel and 4096 pixels per side. Keep is unchanged; source bytes enter
the edit journal only after explicit tile choice and Apply. A missing/invalid tile,
wrong native target or locked source fails visibly.

The existing painting/effect tile pipeline converts the PNG's source profile and
alpha to the current working profile/depth. At most four distinct custom tiles are
shared across painting, effects, shapes and Pattern Fill in one photo. One stable
document pattern identity per content hash/profile/depth supports later retained
placement edits. Editable graphs carry the chosen PNG; native checkpoints retain
the materialized document resource. Copied targets, masks and portable projects
retain the tested appearance, while original source files stay unchanged. The native
session-library entries and temporary tile documents retain existing owned cleanup.

Pattern Fill replacement retains current placement defaults and changes the asset
only through an explicit asset request. Later scale/angle/link/offset edits omit that
request. Shape tile fill/stroke can use different placement over the same imported
resource. Native source settings remain editable; no flattening or network/model
installation is introduced.

Focused native checks cover original bytes, copies, masks, subsequent placement,
stable identity and exact portable replay. Uniform tile interiors render the chosen
RGB/alpha across all four bundled working profiles at 8/16/32 bits. Actual renderer
journeys cover explicit choice, Preview/Apply, undo/redo, save/reopen, subsequent
placement and Apply to Design/PNG; the existing custom-pattern effect path is an
affected neighbor. Full real desktop/platform/artifact/release qualification remains
pending. PAT/preset catalog management, indexed/non-RGB shape-pattern assets and
remaining refinement/text-smart fidelity/lifecycle/performance work are not claimed
by this tile workflow.


### Photo-to-Design source compositing fidelity

Design source preparation composites its owned Photo copy in the original RGB working
profile and depth before promoting the result for Design. The native helper processes
bounded compositor bands, converts resulting pixels to linear sRGB float, and retains
alpha and float headroom. It does not change the saved Photo graph, native source
checkpoint or original files. Native Design text keeps its separate linear workflow.

The order matters: promoting individual Photo layers before compositing changed text
edge blending. The focused reproduction differed by up to 21 channel values in float
RGB and 35 in 8-bit RGB. Exact comparisons now cover all four bundled font families,
all four working profiles at 8/16/32 bits, and translucent backdrops/text opacity.
The existing float64 HDR/mask source checks also pass. Generated Photo font families
are registered through the same bundled-font helper before source checkpoints open.

Photo crop and output resampling retain their original working-space order. Design
image filters run after source preparation in their qualified linear-sRGB domain;
frame crops remain after those filters. Source processing, masks, retained movement,
image patterns and processed vector-pattern sources have affected regressions.

The helper accepts no user paths/settings, refuses non-RGB input and enforces the
existing 4096-side source bound. It operates only on the disposable Design job source,
which is saved as a raster-backed native document before the worker changes its text
blending mode. Oversized/tiled source processing and native Type-to-Smart gamma
fidelity remain separate unfinished work. This focused source fix does not qualify
the complete desktop applications or release artifacts.


### Explicit local faces in Photo text

Photo now offers a local font-file chooser for generated Text and retained Type
formatting. The native picker identifies Canvas or MatiQ Solutions, respects setup,
and inspects an individual TTF, OTF, WOFF or WOFF2 face before returning it. Cancel
leaves the document unchanged. Retained Type keeps the face in the dialog draft
until a successful Apply; generated Text also preflights the proposed graph.

Each graph retains up to four chosen faces, bounded to eight MiB per source file
and sixteen MiB expanded. SHA-256 identities are verified against the actual bytes
before native registration. Private aliases isolate selected files from installed
families. The face's actual weight and italic state initialize its native style;
explicit faux-style choices remain separate. A range-scoped native glyph check
rejects missing glyphs or fallback. Later text-only edits recheck retained local
runs, including selected character ranges.

Font bytes travel with the Photo graph, reusable snapshots and contents drafts.
Restore registers them before native checkpoints open. Applying smart contents
merges child faces into the retained parent; a fresh-worker regression covers the
parent and nested draft. Design source preparation registers the same exact faces
before reopening its owned Photo copy. An exact full-image pixel comparison covers
the local-font Photo-to-Design path, with source files, masks, original copied
layers, mixed colors and unselected runs retained.

Focused native checks cover regular, bold, italic and WOFF2 faces, copied targets,
forged hashes, missing-glyph refusal, repeated alias registration and portable
replay. The actual renderer journey covers both local-face pickers, preview/cancel,
undo/redo, saved reopening, Photo-to-Design transfer and PNG export. Setup and picker
checks run through both standalone and hosted adapters. Identical alias/byte
registrations now reuse the existing native face instead of duplicating it.

No OS font installation, download, dependency, model or license change is
introduced. This does not qualify recovery of an original missing imported font,
font collections, arbitrary variable axes, independent PSD font interoperability,
independent Type/Smart interoperability, or final real desktop/platform release.


### Local PAT pattern-library selection

The existing PNG pattern chooser also accepts a local version-one Photoshop PAT
library. It inspects the file in an owned short-lived native worker, leaving the
active Photo session, library and unsaved work unchanged. Setup remains required,
the dialog names the actual host, and no software or preset download occurs.

Canvas reuses the pinned PhotoCraft PSD pattern decoder. File framing and memory
metadata are checked before pixel decompression, with a shared 64 MiB decode
budget. Current limits are eight MiB per PAT file, one to sixteen tiles, one
megapixel and 4096 pixels per side per tile, and four megapixels per library.
Malformed/truncated/extra records, unsafe paths, unsupported modes and limit
failures are refused visibly; no valid-looking partial catalog is returned.

Supported integer RGB, grayscale and indexed entries preserve their decoded
8/16-bit samples and alpha as embedded PNG tiles; one-bit grayscale expands to
eight bits. PAT has no embedded ICC profile here, so its integer samples are
interpreted as encoded sRGB and that assumption is shown beside the catalog.
CMYK, Lab, float PAT tiles and other container versions remain refused while their
original files stay untouched. Bit-exact PAT re-export is not claimed.

The catalog lists tile names, dimensions and precision with an explicit empty
choice. Selecting a file does not choose its first pattern or commit a document
edit. The chosen entry feeds the same Pattern Stamp/paint-bucket, shape
fill/stroke, Pattern Fill replacement and layer-effect controls as PNG tiles.
Dialog preflights, Cancel, history, saved reopening, sibling/mask preservation,
portable projects and Design PNG continue through those existing workflows.
PNG selection still awaits persistence and propagates save failures.

Focused checks exercise exact 8/16-bit RGB and alpha, grayscale/indexed decoding,
count/geometry/file limits, unsupported float/Lab refusal, ambient/symlink path
refusal and session isolation. Actual renderer journeys exercise explicit PAT
entry selection in shape, Fill, painting and effect workflows, plus the existing
PNG neighbor. This adds a local file catalog; reusable preset-library management,
broader PAT interoperability and final actual desktop/platform/release
qualification remain open.


### Editable Type to Smart appearance

Generated and imported Type can convert to editable Smart contents while retaining
exact rendered pixels in the focused native checks. New graph actions explicitly
use appearance version one: effects, fill opacity, bitmap/vector masks and blend
controls remain on the outer Smart layer. Unversioned saved graph actions retain
their legacy ownership behavior.

A narrowly recognized, aligned 24-byte Canvas coverage record preserves Type
coverage blending on converted Smart layers without changing global text gamma
or ordinary raster/Smart blending. Copies retain it; text-only edited contents
keep it, while replacement by pixel/mixed contents clears it. Unknown records are
not treated as authorization to change rendering.

Focused checks cover 8/16/32-bit documents across four working profiles, masks,
opacity, shadows, overlay and stroke, curved justified RTL Type, native PSD
reopening, copies, contents editing, undo/redo, movement, portable reopening and
Design PNG output. Fresh-worker portable restore registers bundled and embedded
local fonts before native checkpoints open. These are Canvas-reader PSD checks;
independent PSD consumers and mixed-source interoperability remain unqualified.
The Auto-render check used software Vulkan (llvmpipe), not physical GPU performance
qualification. Final actual desktop shells, platform and release qualification
remain deferred until the remaining implementation is complete.


### Owned export worker cancellation

Canceling a Design render or Print export rejects pending requests, stops that job's owned
native worker and confirms process exit before returning success. An unresponsive
worker receives a bounded graceful stop followed by forced termination; failure
to stop remains a visible cleanup error. Cancellation during startup prevents a
late worker from spawning, and simultaneous cancellation shares the shutdown.

This path is restricted to disposable Design and Print jobs. Active Photo sessions retain
their existing save/close rules. Job cleanup still removes only owned temporary
resources and remains retryable after a failure. Both host adapter modes permit
cancellation after setup reopens while continuing to gate new native work.
This does not yet qualify physical abort for every Photo/model operation,
all operating systems, or actual installed desktop shells.


### Optional model process isolation

SAM, Depth, LaMa and Real-ESRGAN execution now uses an owned process around the
existing model worker modules. A synchronous native-call probe demonstrated
that worker-thread termination alone could remain pending until its outer
watchdog stopped the probe. Process cancellation and timeouts use the same bounded,
exit-confirmed shutdown as disposable Design and Print workers.

Completion is accepted only after the model worker finishes and its process
exits. Startup cancellation sends no work; concurrent cancellation shares
shutdown. Installation/removal stay blocked while a process is active. Existing
explicit model consent, pinned-file verification, local data, preview/apply
boundaries and retained original images remain in force. No model is downloaded.

Node transport and real local inference/cancellation/recovery checks pass for all
four models. The desktop route uses Electron utilityProcess, with no external
Node installation. Its focused Linux Electron check currently cannot start
because this development host has no usable Electron sandbox helper/user-namespace
configuration. The probe is preserved as failed evidence; full Electron, actual
standalone/Solutions and platform qualification remain pending. This is not a
qualified model/runtime release.


### Reusable local pattern presets

The existing PNG/PAT chooser and painting, shape fill/stroke, Pattern Fill and
effect controls now share a local saved-pattern catalog. Choosing a preset is
explicit. Save, rename, remove and refresh controls use the existing tool-owned
storage and first-run setup gate. The catalog survives reopening without
changing brands, folders, components or active Photo documents.

Each preset retains exact PNG bytes, alpha and integer precision. Content hashes
deduplicate identical tiles; names remain editable. Catalog writes serialize
concurrent changes, validate corrupt state visibly and admit at most32 tiles and
16MiB of compressed PNG data. Existing per-tile bounds remain unchanged.

Preset removal affects the catalog. Applied documents retain their embedded tile
data and portable/native export workflows. Additional preset types and final
actual desktop/platform qualification remain open.


### Prepared CPU gradient geometry

Gradient Fill layers and gradient layer effects now prepare angle, scale, frame
and centre geometry once per paint call. Pixel sampling reuses those values.
Linear/reflected corner offsets, layout rounding, color/opacity stops, midpoints,
dithering and working-depth/profile behavior remain unchanged. The public
single-point sampling API remains available.

A preserved-worker comparison covers all five gradient styles, four RGB working
profiles, three depths and both Fill/effect paths, comparing PNG output and
floating RGBA samples exactly. Isolated geometry timing is development evidence;
whole-app, physical GPU and final platform performance qualification remain open.

### Native color readout

The read-only `canvas.sampleColor` RPC reuses `document.sampleColor` for the
point/averaged working-space sample. It returns working `rgba`, a separately
converted bounded display `srgb`, the profile description and bit depth.
Only `x`, `y`, `size` and `sampleLayer` are accepted. Sampling preserves
the active document and its source data; display conversion never replaces
the working sample. Run `test/native/color-sample.test.cjs` with the actual
worker to check layer choices, averaging, crop and profile/depth behavior.

### Display proof and capability-owned checkpoint directories

An explicit `canvas.render` `proof:true` applies the pinned coated-CMYK CMS
preset to the display result, with relative intent/BPC and no paper simulation.
The response identifies the target. Normal rendering remains unproofed; proof
requests cannot use the matte/JPEG/AVIF output options. Photo passes this flag
only for display previews, and keeps proof and Apply frames separate.

Ordinary headless opening now uses the existing capability-owned directory
checkpoint loader when its source is a directory. It retains native IDs and
requires an explicit Save As. Checked file-descriptor imports continue to
require a regular file. Directory/path/symlink/blob limits and current Canvas
source-byte/dimension admission remain unchanged.


### Positional native ZIP checkpoint reads

The vendored format crate retains the existing pinned ZIP index, bounded entry
decoder and CRC validation for both borrowed bytes and a positional ReadAt
source. The checked native file loader retains its descriptor for loading,
preserves its cursor, and checks its source identity around that load.
It returns an owned document after reading its referenced data; it does not
retain a file descriptor for later document rendering. Metadata and referenced
entries are read without first allocating the complete encoded ZIP. Native .pcraft preflight uses the same checked file rather than
materializing a second complete copy.

The 128 MiB source allowance and all existing image/archive limits remain.
Focused checks cover short/interrupted reads, duplicate-name behavior, corrupt
STORE/DEFLATE entries, truncation, surplus output, mutable source refusal, exact
HDR document data and descriptor cleanup. Original upstream tests and their
dev dependencies are retained; these focused checks do not claim execution of
the separate upstream property suite.


### Recovering native checkpoint publication

A native workspace reports `CANVAS_NATIVE_CLEANUP_PENDING` only while it retains
ownership of unfinished file cleanup or directory durability work. Canvas keeps
that worker alive and blocks completion. Recover calls
`canvas.recoverWorkspaceCleanup` with empty parameters before stopping a
disposable worker or removing its outer job directory. A successful recovery
does not replay the rename or modify an open document.

Recovery timeouts retain the outstanding response and ownership until the worker
acknowledges cleanup. Losing the worker while cleanup is pending remains a
visible hold. Main-session exports bind each temporary document to an opaque editing-instance
identity and its actual worker. Reopening the same file creates a new instance.
Cleanup closes the matching instance and restores focus with an atomic current-focus
guard, preserving unrelated open Photo documents. Export reads and cleanup also verify the
original directory identity before using a temporary output path.

Focused transport and ownership checks cover failed close/retry, late recovery
acknowledgements, replaced output directories and unchanged main documents.
These checks do not establish recovery for every storage helper or qualify an
installed shell.

### Copied filter settings and painting controls

A copied Displace filter can replace its explicitly selected map and edit its
offsets, fit, edges and opacity through the existing native filter commands.
The original filter retains its embedded map. A single copied filter with a
captured selection mask can disable and re-enable that mask; creating a new
mask for an originally unmasked filter remains unsupported.

Clone and Healing can use the connected named brush presets through the native
stroke renderer. The existing tonal-tool Pen pressure checkbox now selects
recorded bounded pressure; leaving it off preserves constant-pressure strokes.
Unsupported preset dynamics retain their visible refusal. Native checks compare
pixels, retained settings, original source data and fresh checkpoint reopening.
Actual renderer journeys and final installed-shell qualification are separate.


### Retained atomic file cleanup

The shared `atomic-file.cjs` save helper retains the actual file and directory handles when close or
durability work fails. File-backed copies use an exclusive temporary descriptor
and a bounded 64 KiB transfer buffer. A failed exclusive creation does not grant
ownership of an existing path. Cleanup verifies the temporary file and parent
identities before deleting an unpublished copy.

Recovery closes owned handles and completes pending directory synchronization.
It never repeats publication or deletes the published destination. Failed
ordinary writes preserve their recovery snapshots after close; unpublished copy
staging can be removed only after every dependent handle closes. Callers retain
the inner cleanup owner before removing source files or temporary directories.
The store drains that owner before another queued operation, and the adapter
keeps unfinished external saves visible through status and Recover.

Real-handle checks exercise failed close, partial transfer, replaced namespaces,
post-rename durability errors and dependent export sources. Final platform and
installed-shell qualification remain separate.


### Timed Lens sources and managed SVG image fields

Copied Lens filters can explicitly rebind or refresh a channel or raw layer-mask
depth source. Each change retains its own immutable Gray32 checkpoint at that
point in history. Later paint, channel deletion or reindexing does not alter it.
Intrinsic none/transparency changes deliberately remove the stored snapshot.
Native updates keep float samples inside the worker, including snapshots larger
than the unchanged one MiB command limit. Copied groups retain their own target
and source-frame identity. Unsupported Smart-contents locations still fail
visibly rather than borrowing another wrapper's source.

SVG image export can request a native page-space image field after placement.
This preserves linear sampling for qualified resized, rotated, clipped and
grouped images. Exact one-image/background groups retain independent opacity,
blend, clip and shadow ownership. Imported native sources use the existing
working-profile conversion and managed freeze, with an original/computed color
witness bound to the source hash. The four tested RGB working profiles retain
original ICC resources, depths and source bytes.

Derived image fields require matching indices, frames, scales and bounded color
ranges. HDR/out-of-range fields, unsupported ICC ownership and remaining complex
image groups retain explicit refusals. These SVG admissions do not widen PDF
transparency or geometry admission.

### Native source-cache primitive

The internal process-owned source cache can retain one pristine copy-on-write
Document and append fresh working clones with new document IDs and unchanged
layer IDs. Admission accounts unique shared tiles/blobs and bounded metadata,
within a 512 MiB allowance. Clear and process exit release the retained source.

This primitive is not yet connected to Graph previews. Its isolated decode
benchmark does not establish whole-app preview latency or larger-source
admission. The existing 128 MiB/4096-side workflow bounds remain until the
connected source, editing, archive and output path is implemented and checked.
