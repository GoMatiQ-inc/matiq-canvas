# Canvas capability contract

Status is deliberately separated into renderer interaction and qualified production behavior. A visible control is not evidence that its native algorithm or file operation exists.

| Capability from the brief | Current renderer prototype | Production acceptance still required |
|---|---|---|
| Templates and blank/custom documents | Original editable starters, saved templates, format presets | Open documented template format, per-asset provenance and starter library QA |
| Pages/artboards and resize-to-format | Independent page sizes, add/duplicate/delete, anchor constraints and basic row/column reflow | Nested constraint and Flexbox behavior; resize oracles and real-user timed tasks |
| Object editing | Direct move, rotated hit test/resize, rotate, numeric transforms, flip, snapping guides, clipboard, arrange/distribute | Large-document performance, native coordinate/input and all platform checks |
| Layers/groups | Select/add to selection, reorder, hide/lock, group/ungroup, descendant transforms and undo | Nested blend/isolation/locks, complete group transforms and compositor goldens |
| Text | Editable text, local/bundled fonts, size/spacing/alignment, bold/italic/underline/case, curved text preview | Rich text ranges, bidi/line-break conformance, HarfBuzz shaping and precise font metrics/export |
| Vector paths/shapes | Expanded shape families, saved straight/curved path previews and anchor editing, boolean-operation requests, fill/stroke/gradient/shadow | Exact Bézier/boolean geometry, full SVG import/export and resvg references |
| Components | Save selections, independent copies, explicit linked instances and refresh with local overrides | Cross-document automatic propagation, nested-instance qualification and portable native storage |
| Brand management | Multiple brands, logo variants, named colors, typography, explicit local-font import, assets, guidelines and branded templates | Native brand storage/assets and portable kits, rule enforcement, color profiles and linked-document updates |
| Images/smart objects | Embedded-image scene and inner pixel/adjustment/mask/retouch stack | Actual 32-bit linear tiled compositor, mipmaps, per-node cache and color management |
| Selections | Marquees, polygon lasso and sampled-color selection; combine modes, alpha channels, saved paths and selection-refinement settings | Antialiasing, feather/expand/contract, wand/color-range/ML, sparse tiles and native oracles |
| Adjustments | Reversible layer controls, levels/curves, channel mixer, gradient map, selective color, lookup and RAW settings; approximate previews | Qualified per-pixel algorithms; adjustment masks and ordered compositing; RAW decoding |
| Painting/retouch | 69 choices in 21 families, contextual parameters, brush studio/dynamics, selection-clipped strokes, clone/masks, retained native operation geometry and limited raster approximations | Brush pressure/hardness/latency, clone/heal fidelity, Poisson/PatchMatch and content-aware fill |
| Local ML | SAM 2, LaMa, Real-ESRGAN and Depth Anything explicit optional-choice workflows; acquisition and inference simulated | Model/license/weight manifests, explicit acquisition, inference, CPU fallback and cancellation |
| Import | Explicit browser-local image and font files; validated brand JSON | Real PSD/SVG/PDF/RAW parsers, fuzzing, limits and warning on lossy import; current native import review retains metadata only |
| Export | Real Doory PNG/JPEG/WebP/SVG/PDF renderer export; Photo export settings/review for PNG/JPEG/WebP/AVIF/SVG/PDF/PSD/TIFF with print/color options; native encoding simulated | Real encoders, transparency, page ranges, CMYK/bleed/crop marks and independently validated PDF/X-4 |
| Save/history/recovery | Browser-local drafts/projects/brands; reversible document edits; prior-demo migration; save-failure/quit scenarios | Atomic native project writes, ZIP JSON/assets format, migrations, autosave/crash replay, recovery after process/OS failure |
| Setup and packaging | Same SDK setup helper in both shells; every section reviewed, resume/denial and mock backend gating | SDK production setup-state helpers/backend enforcement; native prerequisites, permissions and safe restarts |
| Distribution/updates | Public tool source, No-Sale license, required notices, reusable prototype, suite metadata registration | Signed/notarized standalone and .mqt artifacts, marketplace release inventory, safe independent updates and native install verification |

The R9 interaction prototype is approved and production work is authorized. The table preserves the prototype scope and full acceptance requirements; it does not describe every subsequently tested native slice or establish release readiness. Scoped native integration includes painting, selections, retained history sources, ordered image edits, RAW/PSD round trips, print exports and optional local model installation. Complete independent print, rendering, interoperability, model provenance, performance and platform qualification remain required.

Retained retouch sampling now captures the source scene at pointer press for Clone, Healing Brush, Spot Healing and Remove. Current-layer sampling uses raw pixels; current-and-below excludes upper layers; all-layer sampling includes the visible scene and image-wide effects. New strokes retain source checkpoints separately from the current destination and preserve selection, opacity, working depth, source alignment and undo/redo. Older composite strokes without sufficient source data remain retained and fail visibly rather than inventing their historical sampled pixels. Red Eye applies a retained single-pupil native correction with pupil-size and darkening controls; highlight preservation, working depths and selection clipping have focused regressions. Explicit empty selections preserve pixel/mask strokes, gradients and smart filters; an empty subject mask hides the image. This is scoped correctness evidence, not a claim of full Photoshop retouch equivalence. Portable packaging of retained source assets and the remaining tools/settings still need qualification.

Patch now connects Normal and Content-Aware methods with Source/Destination behavior. Normal Patch samples the current layer; Content-Aware Patch and Move/Extend retain current/below/all-layer source scenes. Selected coverage and drag offsets are captured before processing. Move heals the source, Extend preserves it, and drop scaling, flips and rotation use native geometry. The returned coverage follows the result at the existing UI mask precision, participates in region undo/redo and is retained by the saved photo startup state. Validation completes before committing the edit; cancellation during source capture or validation preserves the document. Cancellation lets in-flight native processing finish safely rather than terminating the worker. Changed photos, targets and selections refuse stale results. Larger-image performance and broader selection precision/refinement still need qualification.

Geometric Photo selections now use native rectangular/elliptical marquee and lasso coverage, including feather and edge antialiasing where supported. Add/subtract/intersect consume the retained raster mask, including native region or model results without shape history. Selection-only undo/redo and saved reopening retain that coverage. Preparation preserves native document focus, supports safe cancellation and refuses stale photo/selection results. Existing 4096-side/16-megapixel geometry bounds and eight-bit UI mask precision remain explicit limits. Broader refinement and channels still require further native integration and qualification.

Quick, Object and Magnetic selection now request native coverage from the replayed edited image without a required model. Quick uses brush points, size, edge enhancement and selected-pixel-layer or visible-composite sampling. Object uses a native point/rectangle heuristic; Magnetic uses fastening points, detection width, contrast, feather and edge antialiasing on the visible scene. Selection settings and source/target identity freeze at gesture start; missed heuristics preserve prior coverage. Cropped results return in original coordinates, combine against retained soft masks, and clip subsequent painting. Native smart selections retain raster coverage rather than pretending to expose an editable traced outline. Detection accuracy depends on image contrast and parameters; the retained colored synthetic Magnetic case misses its initial area criterion at default width, while a narrower width passes. Broader real-photo accuracy and interactive tracing remain unqualified. Optional SAM subject selection remains separate.

Selection Inverse/Expand/Contract/Feather/Smooth/Border now modify retained native coverage, with operation-specific bounds, crop clipping, safe dialog cancellation and retryable validation. Magic Wand, Color Range, Grow/Similar and native Subject/Sky heuristics sample the edited native scene or explicit current pixel layer without a required model. Color Range refines the active mask, permits Add to extend it, and preserves a deliberately empty result; missed heuristics preserve the prior mask. Picker samples convert from sRGB into the active 8/16/float working representation before Lab comparison. Optional image-point sampling uses the edited native scene at full precision, including after curves and exposure, instead of matching an original or rounded preview color. Selection changes stay out of the image-filter stack, retain undo/reopening and clip subsequent native painting. Complete component-tool coverage, editable vector/path masks and additional mask tools, live Magnetic tracing/frequency and broader quality/precision gates remain unfinished. Select and Mask outputs and raster layer masks on vector layers are connected below.

The first end-to-end workflow remains template → photo replacement → explicitly installed local background-removal model → masked adjustment → brand text → story reflow → PNG and independently validated print PDF/X-4. The owner authorized continued work through remaining functionality while unresolved oracles are addressed; that sequencing does not waive any release gate.

Saved alpha selections now become real native channels in history checkpoints,
native projects and layered PSD exports. Load participates in selection undo;
rename, replace and delete retain normal document history and reopening.
Pending channel writes refresh only their own still-open dialog; closing it does
not reopen Channels or replace a newer dialog when persistence completes.
Soft coverage, explicitly empty channels, crop, 8/16/float working depths,
filtered/masked scenes and preservation of imported channels are tested.
Imported channels with conflicting names are preserved and additions fail visibly.
Imported alpha controls are connected below; spot-channel controls and complete alpha-tool coverage remain unfinished.
Component viewing/painting and Select and Mask output targets are connected below.

Explicit layer-mask editing now connects Brush/Pencil/Eraser for original,
created pixel, adjustment and imported layers. Pixel masks preserve their
stroke order around moves/transforms, can be disabled without losing their
native data, and survive native/PSD reopening. Imported masks preserve their
enabled/link state and original files. Existing mask records keep their earlier
meaning; newly targeted mask erasing restores coverage. Target/color retention,
lock checks, undo/reopening, native-frame preservation after export and stale
export refusal are exercised by the shared renderer/desktop journey. Its actual
PSD export is reopened by an isolated native worker for pixel/mask comparison.
Other mask tools, channel viewing/painting and broader precision/interoperability
gates remain unfinished. The connected refinement slice below includes raster layer masks on vector layers.

Native project backups now include the retained originals, native import checkpoints,
history-brush snapshots and frozen retouch sampling sources referenced by linked
Photo graphs, including nested component definitions. Each file carries a SHA-256
digest. Native backups use archive version 2 so older readers reject them rather
than discarding their native files; ordinary image-only backups remain version 1.
Restore validates native checkpoint dimensions/depth/layer identities,
remaps storage and snapshot references to fresh IDs, drops derived project-cache
references and removes partially restored data on a reported failure. Existing
projects and source files remain independent. Pending restores keep the backend
busy through the project-record commit, so normal shutdown cannot interrupt that
transaction. Reapplying a restored Photo graph regenerates its local checkpoint. Incomplete older backups with native
references fail with directions to re-export on the source device; ordinary older
image-only backups remain supported. This slice retains the current aggregate
128 MiB native-sidecar limit, 4096-side native workflow limit and existing archive
limits. It does not qualify custom-font portability, large projects, crash recovery
or all cross-version/platform interoperability.


Select and Mask connects the actual local native engine to preview, cancel and Apply.
It supports selection, layer mask, new layer, new layer with mask, new document and
new document with mask outputs, with edge radius, smart radius, smoothing, feather,
contrast, edge shift, all-layer sampling and color decontamination. Decontamination
promotes outputs to a new layer with a mask when required by the native algorithm.
Preview does not mutate the live graph, changed targets/selections invalidate results,
and pending results block normal shutdown until applied or canceled. Setup remains
enforced; canceling an existing result remains possible after settings reopen setup.

Raw pixels retain their working depth in native checkpoint references. Refined masks
retain native coverage and enabled/link state; the current matting algorithm produces
8-bit coverage. Small embedded PNGs are display previews. Refinements retain source group placement,
including group masks and opacity; source deletion and unsupported rearrangement fail
visibly while derived layers still depend on that placement. Refined masks can target
original, own pixel/vector/adjustment and imported layers. Pixel painting, mask painting,
later transforms, Photo Apply, portable archives and local reopening use the same graph.
New-document outputs create separate local design projects. Existing workflow size,
selection-precision, approximate gesture rendering, wider hierarchy and full
interoperability/qualification limits still apply. This is connected functionality,
not a claim of complete Photoshop parity or final release qualification.

The original image can now convert to a retained smart object from Properties or
the Layer workflow. Existing source strokes and masks replay inside its contents;
neighboring Photo layers remain outside. Edit contents opens the same Photo editor,
and Apply returns an undoable replacement to the parent. A new parent mask remains
separate from the contents mask. Replacement, local relinking/refresh and embedding
reuse the existing reviewed snapshot workflow through the stable original target.
Saved and portable documents retain the editable graph; direct painting of converted
original pixels requires Edit contents. Generated painted pixel layers also convert through their existing ordered history.
Contents editing, replacement, reset, local source refresh and embedding retain a stable
pixel target. Source paint and masks remain before conversion; later transforms and masks
apply to the smart instance. New smart object via copy creates an independent generated
pixel instance with retained source history, masks and targeted operations. Editing its
contents preserves the original. Portable archives retain replacements in pixel history.
Contents opening and source replacement discard late responses after the selected target
or view changes. Reset retains embedded source history and resets the outer placement.
Generated shapes and unlinked paths also convert at their ordered vector-transform stage.
Contents remain editable native shapes; later Move-tool drags, nudges and the Transform
workflow affect the outer smart instance. Live dragging uses native composites without
changing history until release; Escape retains the original. Properties directs source
geometry and color edits into contents. Separate masks, replacement, source refresh,
embedding, independent copies and portable restoration use stable vector targets.
Original-image smart objects also support independent copies through a retained native
layer checkpoint. Their contents, scalar/vector masks, appearance and placement stay
editable; copying preserves neighboring layers and source history. Native preflight
commits the copy, cancellation removes its pending checkpoint, and a draft-save failure
retains referenced data for retry. The new copy uses the same smart pixel contents,
transform, source and portable-save workflow. Retained refinements with imported
placement and generated text conversion fidelity remain unfinished.

RGB component painting connects Red, Green and Blue to native Brush, Pencil,
Eraser, Blur, Sharpen, Smudge, Dodge, Burn and Sponge operations. A stroke retains its component, coverage, layer and brush options.
Prepared native output is checked before the live graph commits; cancellation and
changed targets preserve the earlier graph. Color-component edits keep the other
components and image alpha unchanged. The component Eraser paints the retained
white background swatch. Layer-mask painting keeps its separate mask target.
RGB component nudging and Move-tool dragging now connect original and generated
pixel and imported raster layers. Native previews and committed edits share the same ordered replay;
component moves preserve other color planes, image alpha, layer masks and neighboring
layers. Undo, saved locked layers, Photo Apply, portable projects and native PSD/TIFF
round trips retain these edits. Reset layer transforms retains independent component
moves. The current native admission remains RGB, whole-pixel offsets, no active
image selection and a bounded canvas of at most 4 million pixels/4096 per side.
Vector, adjustment and smart-object component targets, selection-scoped
moves, other component tools/transforms and color-sampling selections remain
unfinished; select RGB composite for their existing whole-image workflows.

Grayscale component views are display-only and do not replace native saved or
exported RGB pixels. The selected view persists with the local Photo document.
Component stroke metadata survives native checkpoints, undo/reload, Photo Apply,
PSD export and portable project restoration. This does not qualify full component
tool coverage, complete alpha-tool coverage, spot-channel management or wider HDR and
color interoperability.

Saved alpha-channel editing now retains the original coverage plus Brush, Pencil
and Eraser strokes. These replay into explicit native alpha targets independently
of selected image layers. A read-only bounded scalar preview supplies grayscale
viewing and edited selection loading without image color conversion. RGB image
pixels remain unchanged; native checkpoints and PSD retain the painted channel.
View state survives reopening. Preparation uses the same cancel and changed-target
guards as component strokes. Other alpha tools and spot-channel controls remain
unfinished. Display/selection coverage uses 8-bit PNGs; this does not qualify full
high-precision mask UI, HDR matting or a final release.

Saved-channel Puppet Warp reuses the native solver and scalar-mask renderer with
1–64 editable pins, mode, mesh density, expansion, rotation and depth. Pin coordinates
span the original channel canvas. Preview, Apply, reopening settings, Cancel and Undo
retain the graph; later channel paint keeps its ordering. RGB and neighboring
alpha/spot coverage stay separate, including native PSD/TIFF output. Native admission
requires finite 0–1 coverage inside the original canvas, bounded source/output regions
up to four megapixels/4096 per side and a 256 MiB working-memory budget. Unsupported
signed, extended, off-canvas or oversized sources refuse before changing retained data.

Blur and Sharpen now expose their native Strength controls alongside Smudge.
Remove's explicit enclosed-area choice reaches native replay: enabled repairs
the area inside a closed stroke; disabled removes only the brushed region.
Tool-specific options follow the native commands: Spot Healing retains its three
methods; source alignment belongs to Clone/Healing; Structure/Color adaptation
remain available in Patch and Content-Aware Move. Old preference keys remain
stored, and earlier native Remove strokes keep their default enclosing behavior.
These option corrections do not change the remaining release gates.

Imported PSD/native alpha channels now appear in Channels with stable references to
the retained original: view, load, rename, replace, Brush/Pencil/Eraser painting
and delete share the saved-alpha workflow. Deletions retain an explicit record so
undo and native replay resolve surviving channel indices correctly. Replacement
can deliberately clear all coverage. Native replay checks each original index/name
and refuses references to spot inks or missing channels; it never rewrites the
imported source. Previously saved graphs without frontend channel metadata expose
Manage imported alpha channels from the current native inventory. Save/reload,
native Apply, selection loading and undo/redo use the same renderer in both shells.
Spot inks remain visible as retained metadata with editing explicitly unavailable.
This does not qualify spot editing, complete alpha tools, high-precision coverage
UI, arbitrary channel counts, broad third-party PSD interoperability or final release.

Brush-option persistence compares image changes before awaiting the local save, so a delayed settings write does not resume a full-image comparison during a later stroke. A controlled renderer regression releases that saved-setting request during an alpha gesture and checks that no complete-image serialization occurs.

New saved/imported alpha strokes retain explicit scalar color semantics: a mid-gray swatch paints mid-gray coverage at 8/16/float working depth without RGB gamma conversion. Older strokes without that marker keep their previous replay interpretation. Native/PSD regressions cover both paths; this does not change image-color painting.

Native design PNG now connects the design export registry to a linear-float CPU
scene in an isolated instance of the bundled Photo worker. Retained Photo graphs
replay from their native sources, including masks and HDR samples, before their
checkpoint is placed into the design; the displayed PNG is not the processing
source. Solid backgrounds, connected vector geometry, ordinary positioned text
and the connected blend modes share that scene. Matrix placement, transparent
output, export scaling and saved-design reopening have renderer regressions.
The normal/multiply/screen/overlay/darken/lighten/difference/exclusion source-over
cases are compared with independent float64 formulas. This is scoped evidence,
not full blend/color/typography or compositor qualification.

Design text registers the exact selected local font bytes under private per-face
aliases. The existing qualified WOFF decoder used by print is now also in the
Photo worker. Input and expanded-font limits are enforced; fonts remain internal
to the export worker and cannot shadow active Photo faces. Source preparation
restores other native documents and active selection. Cancellation stops only the
export worker; failed cleanup keeps its job busy and retains its owned files
until Cancel or retrying PNG export finishes cleanup. Setup remains enforced in
both forms, while cleanup remains available after reopening setup.

Unsupported native page content keeps its existing design functionality during
this migration: Download reports a precision limitation and uses the existing
preview renderer for that page. Calls without a place to show that warning fail
visibly. Native processing or file failures never trigger that fallback. Current
limits include gradient/pattern/image backgrounds, clipping/effects, isolated
group opacity/blending, rich/bidirectional/curved text and other unconnected
properties, palette/optimizer options, and pages above the native size/source
bounds. The design editing display and other raster export paths still use
Fabric. This PNG slice does not complete the unified design compositor, native
view/GPU/per-node cache/mipmaps, all format paths, large-file performance or the
remaining release requirements. These remain requirements of the approved brief.


Imported local font files now reach native PDF export without fetching their
embedded data through connect-src. The PNG and PDF paths share bounded local
base64 decoding; remote-font restrictions and CSP remain intact. A real
renderer regression imports WOFF2 through the existing font dialog, applies it\nthrough Use font (including the editor CSS family stack), exports
native PNG and selectable PDF text, and repeats PDF export after reopening.
Desktop journeys also repeat that PDF export after an actual application restart.
This does not qualify all font styles, rich/bidirectional shaping or portable
custom-font project archives.


The native Photo preview and native design PNG renderer now connect the retained
PhotoCraft GPU compositor to the existing Auto/CPU preference. CPU only never
initializes a native compositor GPU device. Auto requires RGBA32F accumulation and preserves U16/F32
color and mask uploads as float textures; unsupported plans or device failures
report a CPU fallback. Settings distinguishes the last Photo frame from the last
design export, including software adapters and fallback reasons.

Native readback processes bounded bands with 32 MiB staging, 128 MiB compositor
residency/cache budget and a separate 16 MiB pattern budget. Preview reduction
averages premultiplied float pixels before sRGB conversion. Contexts/pipelines and
the upstream per-document caches live with the native worker. Replay-based Photo
graph reconstruction and per-export worker lifetime still limit cache reuse across
UI edits. Main design display still uses Fabric; full scene conversion, viewport
mipmaps, persistent design caching, larger source bounds and hardware performance
remain requirements. Software Vulkan parity is not physical-GPU or release proof.

## Current implementation additions awaiting final desktop qualification

Imported native-project and PSD saved paths now enter Photo's Paths panel with
stable indexed identities, including reserved and duplicate names. Curves,
clipping-path identity and flatness survive editing and native/PSD round trips.
Rename, deletion, anchor editing, selection/vector-mask reuse, save/reopen and
Apply use the existing native workflow. Original input bytes and the retained
copy remain separate from the editable checkpoint. Managed editing currently
accepts at most 128 saved paths within the native protocol budget. Native
projects preserve Unicode and long names; PSD export refuses names its legacy
writer cannot retain.

Puppet Warp now connects editable source/destination pins, rotation, depth,
rigid/normal/distort modes, mesh density and expansion to the pinned PhotoCraft
solver. Preview is uncommitted; Apply retains parameters in the graph and
preserves the source inside a native Smart Object. Pin controls support dragging,
keyboard movement, addition and deletion. Focused checks cover native pixels,
native-project reopen, parameter replay, undo/redo and renderer save/reopen.
Puppet Warp PSD export now writes solved mesh descriptors and retains Canvas
solver settings, including embedded source documents. Puppet Warp on linked
work paths and full platform/release qualification remain unfinished.

The owner directs implementation of the complete product before full
qualification. Development runs focused checks; the full desktop workflow is
manual or triggered when the draft PR becomes ready for review. These additions
are development results, not release or two-shell qualification evidence.


Post-deformation painting now uses a native paint container: its visible pixel
surface holds the current deformed content, and a hidden Smart Object retains
the editable source and filters. The outer layer keeps masks, opacity and
appearance once. The float surface is rendered through the existing bounded
compositor without a PNG round trip. Painting, pixel erasing, clone sampling in
all three scopes, and snapshot history painting use the retained native pixels.
Editing an earlier warp replays later strokes at their saved document
coordinates; later moves and warps preserve the retained source. Native
save/reopen, renderer undo/redo, painting after Apply, and source recovery have
focused development checks. The current materialization budget is 16 megapixels,
with no edge over 8192 pixels; larger output fails before mutating the document.
Full cross-application Puppet Warp PSD qualification and the remaining
interoperability, capability and release scope remain unfinished.


Editable Puppet Warp PSD export uses the pinned descriptor writer and native
solver. Standard Puppet Warp mesh records contain the original/deformed vertices,
triangle draw order and pins; a versioned Canvas descriptor field retains solver
mode, density, expansion, pin rotation/depth and interpolation. Import restores
those settings without changing the retained original bytes. Embedded native
documents and PSD/PSB sources are prepared recursively, including hidden
pre-paint sources and smart-filter wrappers. Only in-memory embedded sources are
resolved; filesystem links receive no new access. Rewriting is atomic and bounded
to eight embedded levels, 128 MiB per source and a shared 512 MiB decode allowance.
Unknown Canvas metadata versions fail visibly; foreign templates remain retained.

Focused checks cover 8/16/32-bit export/import, real pin editing and re-export,
stacked warps, nested smart-filter source editing, post-paint hidden sources and
the renderer's PSD export button. The adapter reuses four crates already present
at the same locked upstream revision; no package versions or external tools were
added. These checks establish connected development behavior. Independent PSD
reader/application comparison and both actual desktop shells remain part of final
qualification.


RAW import review now offers the pinned decoder's AHD, MHC and bilinear methods,
with actual sensor previews before opening. Re-decoding retains a distinct import
record and original copy, leaving already-open images unchanged. Sensor decoding
and embedded-preview fallback are recorded as separate stages; fallback remains
visible and requires warning consent. History/sampling identity distinguishes
decoder choices and preview-only sources while the original byte hash stays
unchanged. Portable projects retain the decoder/stage metadata. Restore now uses
separate original/checkpoint filenames and rebuilds saved-path metadata from the
verified checkpoint, repairing legacy PSD clipping metadata in the owned staging
copy when necessary. Original input files and archive payloads stay unchanged.

Puppet Warp now supports explicit automatic or fixed rotation per pin. Legacy
fixed angles remain intact. The pin editor displays image context using native
transform input bounds, including reopened transforms and preview changes; handle
dragging supports Escape cancellation. Automatic rotation survives PSD export and
import. Focused native and renderer checks cover these controls, RAW method
differences, delayed-review cancellation, warning consent, portable metadata and
original retention. Remaining RAW formats, sensor/color reference comparisons,
large-image/performance requirements and full desktop/release qualification remain
unfinished.


Local SAM selection now exposes the existing 64-point foreground/background
contract in the shared native UI. Image clicks or explicit pixel coordinates add
points; users can remove/reset points and rerun an actual mask preview. Changing
points invalidates the previous preview. Apply explicitly accepts the current
result; preview alone does not mutate the image. Saved model provenance retains
the accepted points and is reused when refining a prior selection. Cancel and
Escape stop owned inference and reject late/stale results. Undo and project
save/reopen retain the accepted mask and prompts.

Focused checks use the previously explicitly acquired SAM package, with no new
download or dependency. The actual renderer covers two-point inference, keyboard
coordinates, preview invalidation, explicit Apply, undo/reopen and a delayed
completed-response cancellation. The native model test covers foreground and
background output, installation consent, active worker cancellation, reopening
and removal. The shared final desktop journey includes the point workflow in
both shells; its full execution remains deferred. These development checks do
not resolve the previously recorded runtime/model provenance qualification gap,
general segmentation quality, matting, other optional models or release readiness.


Spot channels now use the shared scalar-channel workflow. Selection coverage can
be saved as a named spot ink with editable RGB alternate color and solidity.
Imported spots expose indexed identities through Channels, including duplicate
original names. Users can adopt, rename, change ink options, load/replace coverage,
paint with Brush/Pencil/Eraser, delete, undo and reopen them. Unchanged adopted
spots retain their native ink definition; changed settings use the native
channel-options command. Channel deletion resolves surviving imported indices.
Coverage stays separate from RGB artwork and is retained in native/PSD exports.
The ink view/Load control describes positive ink coverage; native Load Selection
has its own inverse spot convention.

Focused native checks cover 8/16/32-bit planes, original retention, ink options,
replacement/deletion, malformed metadata, unchanged imported ink definitions and
native/PSD round trips. The shared renderer check covers actual controls,
validation/cancel, scalar painting, undo/reopen and PSD re-import management.
Existing alpha-channel/painting regressions pass. No dependency or worker rebuild
was added. The final standalone/Solutions journey includes the spot workflow but
remains deferred. This does not qualify press color matching, spot PDF separations,
full CMYK color management, independent Photoshop fidelity or release readiness.

Image Size now connects nearest, bilinear, bicubic and Lanczos to the existing
native resampler. Output dimensions are editable, reversible settings applied
after crop, while source coordinates and design placement remain retained. The
last enabled Image Size determines output dimensions. Disabled operations do not
resample. Validation reads the visible controls and rejects fractional/invalid
dimensions, unknown methods and unavailable model processing before mutation.
The current output budget remains 4096 pixels per side and 16 megapixels.

Native projects, PSD and PNG retain the requested pixel dimensions at all three
working depths. The native design compositor resamples its retained Photo source
and compensates the source-to-design matrix so increased resolution does not
enlarge the placed image. Its bicubic placement kernel can change the edge
footprint by one output pixel in the focused upscale cases; interior samples and
physical placement are checked independently. Original input graphs stay intact.

Focused native/design/depth checks and the actual renderer workflow cover the
four methods, nearest source-sample duplication, crop, disabled/latest operations,
native/PSD round trips, fixed design placement, input rejection, editing,
cancel/undo/reopen, PNG export and Apply to design. Both eventual desktop journeys
include the workflow. No dependency/model download or worker rebuild was added.
This resampling slice established the image-size prerequisite. Real-ESRGAN
integration follows below; LaMa and Depth Anything remain unfinished.
Full color, large-image/performance, independent interoperability and final
desktop/release qualification remain required.


Real-ESRGAN General x4 now connects to the same explicit Local Models installer,
with a pinned optional ONNX package, upstream source/license links, integrity
checks, progress, cancellation and removal. The package includes its own LICENSE
and NOTICE. An incomplete installed package remains visible for explicit removal
and reinstall. The app and suite contain no model weights, Python, PyTorch or
BasicSR runtime dependency. Offline export tooling and the BSD-licensed upstream
architecture are retained separately with exact checkpoint/conversion hashes.
The two recorded exports reproduce the same ONNX graph hash.

Image Size can choose the installed model explicitly and retain its revision
with the editable operation. Native replay feeds unquantized sRGB float samples
to CPU inference, retaining scalar alpha separately. Tile padding covers all 34
convolutions. The x4 result can be resized further with native Lanczos to the
chosen output dimensions. A hidden embedded native Smart Object retains the
pre-model source; native/PSD export and contents reopening retain it. Canceling a
delayed model-state response or an owned inference worker cannot commit a stale
operation. Failed owned-file cleanup remains busy and retryable.

The working candidate accepts SDR inputs up to one megapixel and 1024 pixels per
side. It refuses meaningful HDR/out-of-range samples; four float32 ulps at SDR
boundaries accommodate numerical conversion noise without altering the retained
source. Embedded pre-model sources are limited to 128 MiB. Current CPU and output
size limits do not satisfy all large-image/performance requirements. Removing a
model retains originals, graphs and saved native files; replay requires the
matching model again or disabling the upscaling operation.

Focused checks compare actual ONNX output against the pinned PyTorch reference,
check tiled seams beyond the receptive field, exercise 8/16/32-bit native/PSD
round trips, source retention, alpha, invalid/outside-workspace output, explicit
install/repair/removal, pre-worker and live-worker cancellation, and retryable
cleanup. The renderer covers install consent, actual inference, delayed-dialog
cancellation, undo/reopen, PSD, Apply to design, native design PNG and removal
recovery. Shared SAM and ordinary resampling regressions are included.

Native design export now distinguishes a resampled Photo preview from an
additional Fabric crop and normalizes its matrix to retained source coordinates.
Photo Apply preserves both design frame axes when the output aspect ratio
changes. Nonuniform resampling checks verify this behavior. Both final desktop
journeys include Real-ESRGAN, but they remain deliberately unrun in this build
phase. Independent model/runtime provenance, image quality, platform/resource and
packaged desktop qualification remain required, as do the other original
capability and release deliverables.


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


### Retained gradient paint on editable Type runs

The retained text dialog now applies gradient paint to the whole Type layer or
selected Unicode characters. Linear, radial, angle, reflected and diamond paint
share the compositor's native ramp, with up to 64 color/opacity stops, midpoints,
angle, scale, offsets, reverse and dither. Paint is aligned to the complete rendered
text frame; run alpha multiplies its opacity. Keep preserves existing mixed paint,
solid replacement clears the gradient, and opacity-only changes retain its stops.

Native character styles retain paint through text/metric edits, native projects,
copies and Smart contents without replacing Type with pixels. The existing RTL,
justification and non-rigid text renderer supplies glyph and decoration coverage.
Color fonts use their silhouette for gradient paint. Prepared channel ramps avoid
allocating a full extra gradient image.

Canvas PSD round trips use bounded, versioned MqTP metadata with an explicit payload
length, Unicode run validation and zero-alignment checks. Nested Smart sources must
record paint mutations before embedded bytes are serialized. Foreign PSD editors
may fall back to solid Type when editing; this is a Canvas extension, not a claim
of native Photoshop gradient-run editability.

Focused checks cover gradient geometry, mixed alpha, masks, original source bytes,
native archives, Canvas PSD reopening, both adapters, curved justified RTL Smart
contents and the real renderer controls/history/Photo-to-Design path. Representative
wide-gamut float and deep-integer picker checks exercise actual working swatches.
Complete installed-shell/platform/release qualification remains deferred.

Per-run pattern paint and broader remaining editing/interoperability/performance
scope remain open. Signed/HDR text-surface storage is paired with the signed float
text-composition work below; that compositor behavior was separate from the initial
gradient-paint checkpoint.


### Signed float Type coverage in CPU and GPU composition

Float Type composition now retains negative channels through the text-coverage
curve, for solid and gradient paint. CPU composition uses a signed extension of
the existing encode/decode curve only in HDR documents; the GPU kernel mirrors it
under the existing F_HDR flag. Integer behavior and nonnegative computations keep
their original paths. No setting or external program is required.

Native checks compare text-cache colors and alpha with composition over
transparency, verify signed source-over symmetry over transparent/partial/opaque
backdrops, retain the measured integer text-coverage neighbor and compare
nonnegative HDR/integer-path bits. Actual RPC checks preserve signed samples
through native save/reopen and Smart conversion. The shader passes Naga parsing
and validation; a real software Vulkan renderer also matches the CPU display
result within display quantization for signed text over a positive backdrop.

These results concern the text-coverage path. Physical GPU/driver/platform
qualification, broader signed-color/effect/interoperability coverage and full
performance/release qualification remain separate.


### Retained gradient parameter edits and float profile preservation

Edit retained gradient changes only entered parameters: style, angle, scale,
individual X/Y offsets, reverse and dither. Keep preserves mixed run values.
Native stops, opacity stops, midpoints, fallback colors and other formatting retain
their precision. The operation applies to whole Type layers or Unicode ranges;
ranges containing solid paint are rejected visibly instead of partially skipped.

Imported untagged RGB data already uses the assumed sRGB space. Assigning that
profile now leaves paint and pixel data unchanged, with compatible pattern
conversion handled separately. Actual linear-float RGB profile conversion retains
extended text/fill/effect colors, including named-style gradient stops. The default
converter and integer destination keep their existing bounded policy.

Focused checks exercise native HDR stops and fallback colors, mixed gradients,
copied targets, masks, original bytes, refusal/retry, portable archives and Canvas
PSD reopening. Native profile tests cover same-space bit preservation, repeat
no-op, float conversion against the CMS transform and bounded integer output.
Both adapters and the actual renderer edit/history/save/Photo-to-Design path are
checked separately. Full installed-shell/platform/release qualification remains
pending, as does broader color/interoperability/performance coverage.


### Connected retained edits, source reuse and local color lookup

Refined pixel layers can convert to Smart Objects and make independent copies
inside their retained imported parent. Conversion preserves the parent mask and
opacity, raw source, layer masks and pre-conversion edits; replacement and
portable replay retain independent contents. Parent-group conversion with
unmaterialized refinement children still requires chronological replay and is
not enabled by removing its guard.

Photo operation dialogs reject Apply when their image, layer or selection has
changed since opening, including after asynchronous validation. Photo Apply
rejects a completed render if its image or document changed while processing. It preserves the current graph and preview, allowing a retry rather
than attaching the old result to newer edits.

The design preview reuses native Photo source checkpoints across scene rebuilds.
Keys include the edit graph, native render mode, retained source metadata and
source bytes. Missing retained inputs reach the regular failure path. Sources
with local face bindings or dependencies above the cache budget are rebuilt.
The LRU retains at most 32 sources and 64 MiB of compressed native data; pending
candidate data is bounded separately to 64 MiB. Closing the preview or disposing
the service releases its cache. This accelerates source preparation, not the
entire compositor, and is not a minimum-hardware performance qualification.

Color Lookup imports local UTF-8 CUBE, 3DL and LOOK files through the existing
native chooser, with an eight MiB source limit. The pinned native CMS parser
validates the table during an isolated preview before the adjustment commits.
Tables remain embedded in the graph and native adjustment, with intensity,
trilinear/tetrahedral interpolation and dither controls. File removal does not
remove the retained look. PSD has no tetrahedral interpolation setting, so its
export reports that incompatibility; choose trilinear for PSD, or retain a
native project. No external LUT program, model, service or runtime is required.


The adjustment menu now opens connected native workflows for White Balance,
Local Contrast, Shadows/Highlights, Gaussian Blur and Sharpen. White Balance and
Local Contrast use the pinned Camera Raw temperature/tint and clarity processing;
Shadows/Highlights uses its native tone command as a retained Smart Filter.
Gaussian Blur and Sharpen reuse the existing blur and Unsharp Mask controls.
These entries no longer create adjustment records unsupported by the native
adjustment enum. Their settings, layer target, selection mask and opacity remain
editable through the shared smart-filter workflow.

### Immutable coverage and chronological adjustment/channel editing

Normal geometric, smart and bucket selections retain immutable native Gray8
coverage checkpoints, identified by original source, checkpoint hash and canvas
dimensions. SAM, Depth, Refine and region results enter the same retained
selection path. Processing reads the retained coverage; display uses a separate
bounded preview cache. Preview eviction does not change the saved selection.

Coverage preparation records ownership before native output is written. A stale
or canceled operation discards only its unreferenced owned result. Uncertain
document saves preserve the checkpoint for recovery; saved documents and live
undo/redo references prevent premature deletion. Portable projects remap and
verify coverage with its owning original graph, including retained model input
graphs after a processed image becomes the active source.

Generated adjustments and saved channels record typed lifetime events in the
ordered replay. Creation, property changes, mask edits, replacement, transforms
and deletion occur at their recorded time. Earlier Lens filters keep the channel
coverage they originally sampled; a later Lens sees later channel edits.
Imported channel bytes, floating-point coverage, original identities and spot
metadata remain retained while live native channel indices are rebuilt.

Focused real-renderer journeys cover the seven affected selection/model flows,
typed adjustment editing and a connected channel timeline through undo,
save/reopen, Photo Apply and portable restore. Native checks additionally cover
ownership failures, cancellation, stale results, source association and actual
local inference. This does not admit larger originals: the existing
4096-side/16-megapixel and encoded-source bounds remain until their complete
processing and storage paths support larger inputs.

### Native Warp controls and nonlinear bevel gloss

Editable Shape path controls use the pinned native Warp mappings for straight
and curved paths, including preset and custom meshes. Inverse anchor editing
requires a certified unique inverse; folded or uncertifiable fields fail visibly
without changing the graph. Whole-path Shape movement preserves the Warp field
and records a later affine translation. Actual renderer checks cover preset and
custom Warp controls, history, reopening and Photo-to-Design output.

Smart-object controls read the native embedded source Warp and placement.
Whole-path movement through Puppet preserves the stored float64 field instead
of rounding it through a PSD conversion during a read query. The original
curve-count and coordinate checks now pass with exact translated pixels. Four
real-renderer cases cover preset/custom Warp on straight/curved paths through
Puppet, control edits, whole-path movement, history, saved reopening and Photo
Apply. Fresh Puppet solving and actual PSD export retain their existing
canonicalization and validation.

Bevel gloss now remaps lighting while retaining the original light-altitude
neutral threshold. This restores nonlinear contour shading on flat faces, with
native PSD reopening and actual CPU/GPU comparisons. Bevel height-contour Range
and anti-alias rendering remain unfinished; their existing admission guards
remain. These focused checks do not establish complete effect interoperability,
physical GPU performance or installed-shell release qualification.

### Native image color sampling

Photo Color Sampler and Eyedropper now sample the edited native graph using the
pinned engine's alpha-weighted averaging and current-layer or visible-composite
choice. Point, 3, 5, 11 and 31 pixel sample sizes share the native implementation.
Sampling uses original image coordinates and clips averaging at the retained
crop, before optional output resampling. Eyedropper updates the foreground swatch;
Color Sampler reports the sampled values without editing image data.

The response retains working-space RGBA separately from a color-managed sRGB
display swatch. Signed and extended float values remain in the working readout;
display conversion alone is bounded for the color picker. A changed photo,
selected layer, document or active tool rejects an asynchronous result.

Focused native checks cover all four RGB working profiles at 8, 16 and float
depths, averaging, current/composite layer choices, crop, opacity, original data,
session focus and absence of graph publication. These checks do not establish
physical display/proofing or final installed-shell qualification.

### Display-only coated CMYK proof

The existing Photo soft-proof option now uses the pinned CMS coated-CMYK
profile preset, relative colorimetric intent, black point compensation and no
paper simulation. The toolbar identifies the proof view. This uses the bundled
preset; independent press, paper and monitor qualification remains open.

Proofing changes explicit display previews. Working-space pixels, alpha,
native checkpoints and exported/Applied image data remain unproofed. Apply
preserves a valid proof display separately from the encoded working image;
re-entering Photo resumes the requested view. Native checks cover four working
profiles at three depths and actual CPU/GPU display parity. The renderer
journey verifies controls, undo/redo, saved reopening, the independently read
Design asset pixels, completed Design rendering and Photo re-entry.

Custom proof targets, paper/monitor qualification and the remaining color
acceptance requirements are still open.

### Bounded archive staging and native checkpoint sources

File-backed restore now transfers verified files between its owned extraction,
archive stage and final native destinations without duplicating their payload
blocks at each step. Transfers bind file identity, size and content; destination
durability precedes removal of the source name. Cross-filesystem transfer fails
visibly. Only owned staging files qualify; original user files and existing
native records retain their paths and ownership.

Uncertain descriptor closure, native-document ownership or directory durability
retains retryable cleanup before any stage tree is removed. Legacy JSON restore
uses the same owned-stage lifetime rules. Native and actual chooser/portable
journeys verify original bytes, pixels, session focus, rollback, finish and saved
reopening.

The native capability layer also connects the pinned format's bounded directory
checkpoint source to ordinary headless opening, with explicit Save As and its
existing path/blob/manifest limits. Checked regular-file import remains a
separate path. This connects an existing upstream helper; it does not change
the current UI import, archive, source-byte or image-dimension limits.
Regular ZIP checkpoint loading now also reads metadata and referenced entries
from the owned file descriptor. The existing 128 MiB source and geometry limits
remain in force; larger-source admission still requires the remaining work.


### Independent native Adjustment masks and retained brush presets

Copied imported Adjustments can retain their native pixel and Bezier masks
while remaining editable. A dedicated copy event binds the exact source prefix,
native member and immutable checkpoint; later original/copy edits have independent
lifetimes. Portable restore remaps the captured checkpoint and validates that
association before native work. Earlier readers fail visibly on the new event.

The capture uses the existing native copy-to-document operation and a temporary
document containing only the Adjustment and its owned group. It preserves the
full float mask plane and vector path/properties, rather than flattening the
parent image. Focused native checks cover pixel-only, vector-only, combined and
perspective masks, moved/reparented copies, subsequent independent edits,
portable reopening, forged references and uncertain native document ownership.

History Brush and Pattern Stamp now reuse exact pinned named brush presets plus
their retained Brush Studio overrides. Reset and preset application are separate
native calls because the pinned reset operation discards a preset in the same
call. The previous session brush is restored afterward. Focused native checks
compare full preset settings and exact pixels at 8/16/32 depths, pressure,
checkpoint and fresh-worker replay. Existing Art History/retouch limits remain.

### Large originals and retained native sources

Photo imports distinguish original file storage from bounded display previews.
The isolated native worker accepts checked PSD originals up to 1 GiB and PNG
originals within the existing 128 MiB file limit, with a maximum native canvas
of 24 million pixels and 12000 pixels on either side. Display previews remain
bounded to 2048 pixels. Ordinary in-memory source readers retain their existing
128 MiB limit.

Internal native checkpoints use a separate scoped, file-backed role up to
4 GiB. That role requires verified native project content, dimensions and hashes;
a filename or record flag alone does not grant larger admission. Portable
restore validates the same role before publishing an import. Original user files
remain unchanged.

Retained Smart Object sources use immutable native documents, deferred bounded
file reads and owned source staging instead of eagerly duplicating encoded
payloads. Photo-to-Design placement reuses the pinned native placement operation
with exact source and destination document identities. Selection and mask
coverage remains scalar Gray8 at original coordinates; the legacy full RGBA
coverage transport retains its smaller limit.

Isolated workers start the pinned tile residency runtime only after their
owned scratch file and fixed memory/storage policy are verified. Their existing
source cache still charges deep unique storage against its 512 MiB budget and
declines sources that do not fit. Startup recovery removes only journaled stages
whose exact original controller and worker have both exited. Live, unknown or
changed ownership remains visible and retained for recovery.

Focused development checks cover a 24-megapixel selection, painted mask,
undo, portable restore and Photo-to-Design placement, plus a layered PSD near
1 GiB under an actual 4 GiB process address-space limit. These results do not
meet or establish all proposed timing targets. Minimum-hardware, physical GPU,
Windows/macOS runtime, installed-shell and final release qualification remain
required.
