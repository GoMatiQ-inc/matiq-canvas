# Video and repository reuse review — 2026-11-30

The three supplied videos were reviewed using their creator descriptions, chapters and full available transcripts. Repository code and license files were inspected separately. Video statements and upstream test counts are not Canvas qualification evidence.

## Sources and pinned revisions

| Video | Actual source | Inspected revision | Finding |
|---|---|---|---|
| [Code Bear: ArtCraft](https://www.youtube.com/watch?v=T0rgndq5w_o) | [PhotoCraft](https://github.com/storytold/photocraft) | `6c28867ac04c8fd88c8b3b09039f18c5ba63b18f` | Layered Rust image editor; separate engine, algorithms, compositor and format crates. |
| Same video | [VectorCraft](https://github.com/storytold/vectorcraft) | `35aafebd0e16334608aef814e081086a9156f649` | Rust vector tools and independent geometry, including snapping. |
| Same video | [DesignCraft](https://github.com/storytold/designcraft) | `f038b2c0c31f5f0e8532f8d70d6b4ad8ca3d0911` | Page composition, typography, prepress and format candidates. |
| [Akash Ingole: REA recreation](https://www.youtube.com/watch?v=YmXykjyFz2A) | [REA](https://github.com/morluto/rea) | `4b19f283d349cfa32589122635a084e9d87067f4` | Investigation tooling, not a reusable Canva editor. The creator describes the result as a static look-alike and supplies no generated-editor repository link in the description. |
| [Kru Mark: Doory first look](https://www.youtube.com/watch?v=c_3Uft3-5Qw) | [Doory](https://github.com/shaongitbd/doory) | `a05f1a86ecf8b7769b6329387f071b3ca988e126` | React/Fabric design editor with Django account/server features. Useful interaction and implementation reference. |

## Reused in this renderer revision

`src/editing.mjs` adapts these small, UI-independent algorithms under the upstream MIT option:

- VectorCraft [`crates/geom/src/snap.rs`](https://github.com/storytold/vectorcraft/blob/35aafebd0e16334608aef814e081086a9156f649/crates/geom/src/snap.rs): nearest target inside a tolerance. Canvas adds page/object edge and center candidates and on-canvas guides. Tolerance remains constant in screen pixels as zoom changes; selected descendants are excluded from targets.
- PhotoCraft [`crates/algo/src/selection/combine_mask.rs`](https://github.com/storytold/photocraft/blob/6c28867ac04c8fd88c8b3b09039f18c5ba63b18f/crates/algo/src/selection/combine_mask.rs): Replace/Add/Subtract/Intersect coverage rules. Canvas uses bounded dense masks for the renderer prototype and clips paint/retouch strokes with them. This does not port PhotoCraft's sparse tile implementation, antialiasing or native compositor.

Original MIT texts remain in `licenses/photocraft-MIT.txt` and `licenses/vectorcraft-MIT.txt`; NOTICE records the reuse. These files are included in both generated review exports and the standalone package file inventory. The root MatiQ No-Sale License remains unchanged. Upstream components retain their original MIT permissions; MatiQ's restrictions describe MatiQ's own software, not a relicensing of those components.

The current prototype vendors the attributed Doory renderer. Its [GPG-signed Attribution Assurance License](https://github.com/shaongitbd/doory/blob/a05f1a86ecf8b7769b6329387f071b3ca988e126/LICENSE) requires retaining that signed text and prominent author identification each launch for binary redistribution. The prototype retains the signed license and visible startup credit. Its underlying MIT Fabric dependency is a separate reuse option, not an excuse to remove Doory attribution from copied Doory code.

## What the demos change in Canvas

Doory's `frontend/src/editor/engine/snapping.ts`, `crop.ts`, `panels/brandOps.ts` and `frontend/package.json` were inspected. They support a contextual editing workflow, smart guides, direct object controls and brand operations. Canvas integrates the React/Fabric renderer through its local adapter inside the qualified Electron SDK. Django, hosted accounts and server services are not configured.

The revised prototype adds contextual text/color/style controls, underline/case, text on a curved path, flip/shadow, arrange/distribute, internal copy/cut/paste/select-all, right-click actions and space-to-pan. Rotated hit tests and resize anchors are calculated in object coordinates. Groups transform their descendants together. Image selections use actual rectangle, ellipse or lasso geometry with replace/add/subtract/intersection and selection-clipped painting. Brand typography supports explicit local font import with a recorded license/source and browser-local reload.

The REA video reinforces the need to test behavior behind the interface. Its tooling is not installed or shipped in Canvas; no proprietary application code, icons or UI assets were copied.

## Native reuse candidates after explicit design approval

| Required capability | Source seam to evaluate | Required proof before claiming support |
|---|---|---|
| Float, tiled non-destructive compositing, masks and blend modes | PhotoCraft `crates/color`, `raster`, `doc`, `compose`; `craft-cms` | W3C formulas, PSD composite diffs, float64 CPU/GPU comparison, ICC/lcms2 comparisons. |
| Clone, healing, filters, selections and single-image RAW | PhotoCraft `crates/algo`, `engine-paint`, `raw`; pinned craft-develop dependencies | Selection/brush pixel oracles, published algorithm fixtures, redistribution/licensing audit of the complete dependency closure. |
| PSD/PSB and common raster import/export | PhotoCraft `crates/io` and its pinned `craft-psd`/codec dependencies | Redistributable real-file corpus, importer fuzzing, roundtrip/composite comparisons, memory bounds and malformed-file rejection. |
| Vector paths and SVG | VectorCraft geometry/path operations; compare resvg/usvg as planned | resvg reference renders, transform and text preservation, SVG input limits. |
| Text, print and PDF/X-4 | DesignCraft text/compose/pdf and pinned craft-pdf/prepress dependencies | Unicode/HarfBuzz conformance; veraPDF plus Ghostscript/pdfium comparisons; ICC output intent, bleed and crop marks. |
| Components/constraints/brand links | Canvas serialized document extensions and the reused Doory renderer | Master/instance override propagation, nested constraints, source-preserving undo and migrations. |
| Local ML | Existing brief's SAM 2, LaMa, Real-ESRGAN and Depth Anything candidates | Weight-specific license check, explicit install/size choice, cancellation, CPU fallback and offline validation. No weights installed by this prototype. |

PhotoCraft's engine facade now re-exports engine-core, engine-paint and engine-vector. The inspected algo crate is egui-free but depends on several other crates; the io crate has an explicitly experimental editable-PDF feature. These are integration candidates, not drop-in guarantees. Source inspection does not establish a stable API, security, performance, complete license closure or cross-platform correctness. Do not import the ArtCraft UI, updater, account/network facilities or agent/MCP features into Canvas.

## Scope and evidence

Full v1 means design documents plus non-destructive image editing, including single-image RAW, brand management and the requested interop/print workflows. Video, animation, photo-library/batch-RAW workflows, cloud collaboration, hosted accounts and server services remain outside the supplied brief. These videos do not silently expand that scope.

See [capabilities.md](capabilities.md) for the actual implementation boundary and [phase-0-qualification.md](phase-0-qualification.md) for native oracles. The owner explicitly approved the R9 prototype on 2026-11-30, authorizing production integration.

## Desktop prototype integration

Doory renderer revision a05f1a86ecf8b7769b6329387f071b3ca988e126 is retained under its signed Attribution Assurance License, with attribution and dependency notices in licenses/doory. Canvas supplies local simulated desktop services through its existing EditorAdapter contract. PhotoCraft v0.23.1 (45066c48292e92229ada3459a83453439514c83d) supplies the source-derived capability reference; the production worker now reuses its headless automation, compositor, color and codec crates. Prototype exports retain simulated native operations. See [native integration](../native/README.md) for actual connected behavior and limits. No final desktop release qualification is claimed.

## Production integration after R9 approval

The shared desktop adapter uses the released SDK setup helpers and scoped native storage. Photo Apply processes exposure, painted masks and nondestructive crop in float sRGB, saves an editable `.pcraft` checkpoint, and returns a profiled PNG to the existing design object. Generated native binaries stay ignored. The headless worker opens no TCP or MCP service. Its exact dependency closure is pinned by `native/engine/Cargo.lock`; complete redistribution notices and every target artifact still require release qualification.

SAM 2.1 Tiny is an optional qualification candidate at the revision and hashes in `models/sam2.1-tiny.json`. Its exact conversion preprocessor specifies 1024-square RGB, planar channel normalization and 256-square mask logits. After explicit model acquisition, the real CPU test checks foreground mask intersection-over-union against a known fixture. It does not establish real-photo quality or approve conversion provenance. No weights are committed or bundled. Model behavior follows the [SAM2 processor contract](https://huggingface.co/docs/transformers/main/model_doc/sam2); root licensing does not replace upstream model terms.

## Native print libraries in qualification

Selected DesignCraft 0.22.0 libraries at f038b2c0c31f5f0e8532f8d70d6b4ad8ca3d0911 are retained in vendor/designcraft with their MIT OR Apache-2.0 terms, source hashes and scoped patches. No upstream application, updater or service is included. The root MatiQ No-Sale License remains unchanged. The color-profile correction and omission of optional CIDSet fields pass 144 retained library regressions and eight independent checker smoke cases. The Hayro screen test uses a separately identified output-profile proof copy; this is not a claim about all PDF viewers. These libraries now serve the existing Download workflow through a bundled owned print worker, with fonts supplied explicitly and managed SVG color; see native/README.md for the connected behavior and remaining qualification boundaries. Kura is separately acquired development-only validation tooling, never a runtime dependency or bundled application. Run test/qualification/pdfx-checker.py with an explicitly supplied checker and candidate; it does not download or install tools. Complete print, font, color and artifact qualification remains pending.

## Native text flow coverage

The PhotoCraft text crate at revision 45066c48292e92229ada3459a83453439514c83d is retained in `vendor/photocraft-text` under its original MIT OR Apache-2.0 terms. A scoped multi-warp API accumulates all path segments in each native color coverage pass before compositing. This preserves overlapping glyph coverage instead of layering independent text images. Canvas-owned placement and paint-group integration stays in the tool's native worker and compositor.

The standalone crate manifest keeps the pinned dependency versions. Its build reuses byte-identical retained DesignCraft fonts and the unchanged upstream SCOWL dictionary with original notices. Provenance and modified file hashes are recorded in `vendor/photocraft-text/UPSTREAM.json`. No upstream application, account, network service or optional model is added.

The renderer keeps the original editable text and path. Native checks compare segmented paths with an unsplit reference, including reverse travel, alignment, RTL, shared endpoints, closed-loop overlap, repeated colors, opacity, tracking and retained transforms. These are development regressions; independent typography/color and final desktop artifact qualification remain required.


The Background TIFF path integration in native/engine/src/tiff_paths.rs calls the
pinned PhotoCraft public document_to_psd_with, ImageSourceData, resource serializer
and TIFF codec APIs. This preserves Background records and saved paths without an
upstream IO fork or a new dependency. The helper follows the pinned TIFF writer's
merged-transparency marker convention when saved alpha/spot samples are present.
The existing PhotoCraft MIT OR Apache-2.0
licenses and attribution apply to those libraries; Canvas-owned glue remains
under the MatiQ No-Sale License.

The RGB profile/depth integration in native/engine/src/color_profiles.rs reuses
PhotoCraft's CMS profile model and public document converter at the same pin.
Its color-surface traversal follows the upstream engine image_cmds coverage for
raster content, cached fills/text/shapes/Smart Objects and video frames, excluding
scalar masks. Original PhotoCraft MIT OR Apache-2.0 terms and licenses remain
retained; NOTICE identifies the adapted traversal. Canvas-owned integration and
the combined tool retain the MatiQ No-Sale License. No library or model was added.

RGB working swatches and pattern samples reuse the same pinned PhotoCraft CMS
transform cache, with explicit native and kernel-encoded tint representations.
Photo Filter preset RGB triplets match the pinned engine presets. No profiles,
libraries, fonts, tools or models are downloaded by selecting a working space.
Original dependency terms and Canvas's root MatiQ No-Sale License are unchanged.


Local Color Lookup integration calls the pinned PhotoCraft engine's
lookup_from_params and CMS lutfile parsers for CUBE, 3DL and LOOK data. Canvas
owns explicit file choice, bounded embedded payloads, stale-target checks,
editable adjustment controls and source-preview caching. The existing upstream
CMS/engine attribution and licenses apply; no upstream application or external
runtime is added.
