> Current milestone: the owner approved the R9 desktop prototype and authorized production and release work. The frozen approval is retained in prototype/approval.json; the current implementation receipt is prototype/production.json. The proposal and research below are historical context, not an active approval hold.

# Canvas — Phase 0 design proposal

Status: approved prototype; production implementation and qualification in progress. Name: **Canvas**. Repository: **GoMatiQ-inc/matiq-canvas**. Proposed tool ID: `com.matiq.canvas`. One source implementation, two distribution forms.

## Proposed project decisions

| Decision | Recommended default | Qualification or tradeoff |
|---|---|---|
| Minimum hardware | 8 GB RAM, 4 logical CPU cores, integrated GPU, 1920×1080 display, SSD | GPU is optional for correctness. 16 GB recommended for 24 MP multi-layer work. Performance on the minimum remains unmeasured |
| Platform target | macOS arm64 first; Windows x64 and Linux x64 supported only after their own native qualification | No claim that the current Mac suite qualifies another OS |
| License | Existing MatiQ Solutions No-Sale License 1.0, unchanged, plus NOTICE and package metadata | Publicly available, source-available; third-party licenses remain separate |
| Scope | v1 documents plus image editing; single raw as layer | No video, animation, catalog or batch raw workflow |
| Privacy | No account, telemetry, cloud inference or editing-network dependency | Explicit install/update acquisition uses existing host mechanisms; offline import path must remain available |
| Assets | Small authored starter set; per-asset provenance | No downloaded stock library or fonts on first open |
| Design | Exact SDK compact shell, branding, navigation and unified settings | Tool name omits MatiQ; hosted settings gear opens Canvas within Solutions Settings |

The phrase “no network” is interpreted for the tool's editing/runtime: no remote content, URL import, web fonts, sync, telemetry or cloud inference. The existing suite marketplace/update process remains an explicit host action. A fully disconnected user can supply verified packages and models locally. This interpretation is a proposed decision for confirmation, not silently granted network permission. No model or runtime package is installed by this research.

## Historical desktop SDK discovery

Inspected current Solutions main at `bed3ce20864dbf237a08610ef199bd6268d2eca7`; SDK/shell/runtime version 0.1.7, released as [sdk-v0.1.7](https://github.com/GoMatiQ-inc/matiq-solutions/releases/tag/sdk-v0.1.7) from `546f3945937d31ffe4cd10ac0f2e9371ab83d4e0`. The [SDK publish](https://github.com/GoMatiQ-inc/matiq-solutions/actions/runs/45512262021) and [current foundation checks](https://github.com/GoMatiQ-inc/matiq-solutions/actions/runs/45542789003) passed; these are upstream evidence only, not Canvas qualification. Read [SDK README](https://github.com/GoMatiQ-inc/matiq-solutions/blob/main/packages/sdk/README.md), [architecture](https://github.com/GoMatiQ-inc/matiq-solutions/blob/main/docs/ARCHITECTURE.md), generator, runtime setup and shell setup before proposing new helpers.

Keep Electron, the JavaScript renderer and existing desktop adapter. SDK generator currently pins Electron 45.2.3 and electron-builder 26.18.0, with Node >=22.12 for tooling. Pin published 0.1.7 tarballs and integrity in the later lockfile; do not use a moving checkout as a release dependency. Do not introduce Tauri, a new UI framework, a platform backend, or the Go MatiQ feature SDK.

The adapter exports activate(host), loads one renderer in host.view, registers narrow tool-prefixed commands with host.handle, and uses host.window only to parent native dialogs. Renderer stays sandboxed/context-isolated. The Rust engine runs as a tool-owned child over bounded framed stdio, started by the adapter; no loopback server. IPC passes validated commands and bounded tile buffers, not arbitrary paths or shell commands. Selected file handles/capabilities scope file access. Engine isolation reduces crash impact; it is not a claim of a hostile-code sandbox.

Standalone and hosted forms load the same renderer and adapter. Shared shell assets supply branding/fonts/icons. Navigation uses the existing sidebar button discovery/data-matiq-nav contract; data-matiq-settings routes to the tool settings section. No tool implementation enters the Solutions repository. Suite metadata references this repository, signed releases and prototype registration only.

The same signed native resources produce the standalone artifact and `pack-app` .mqt package. Keep projects/setup under host.dataDir or an explicitly selected project directory and models under host.sharedModelRoot when provided. Independent tool updates apply only to installed IDs, stage until safe restart, preserve data and require qualified migrations/permission review. Hiding a tool preserves active work; pending saves, dirty edits, inference and downloads set busy. dispose waits for owned workers; errors keep work available for retry.

## Engine choices and rejected shortcuts

| Area | Proposed choice | Why and boundary |
|---|---|---|
| Document/image engine | Rust with wgpu acceleration plus production CPU fallback | Typed edit graph and explicit resource ownership; same semantics on both paths |
| Vector rasterization | Evaluate current Vello CPU/GPU pair; pin only after a focused alpha/color/tile test | Current upstream describes compute-only Vello as experimental. Use rasterized vector coverage within Canvas compositing, not a second image compositor |
| Alternative | Skia only if Vello integration fails required cases | Mature CPU/GPU option but large native integration. Do not ship two vector stacks speculatively |
| Text | Parley + its current HarfRust/Fontique/Skrifa/ICU4X stack, compared with HarfBuzz reference tests | Current Parley is not a rustybuzz adapter. Avoid wiring two shaping engines together without need |
| Layout | taffy with explicit supported Flexbox subset | Reflow text with the same metrics as export; compare layout fixtures with browser reference |
| SVG | usvg/resvg parsing and reference renders | Disable scripts, remote resources and external entity/file loading; document unsupported SVG features |
| PDF export | krilla candidate, positioned glyph API | Its listed validated modes are PDF/A and PDF/UA, not PDF/X-4. Output intents/boxes/blending/metadata require a dedicated proof before print release |
| Color | lcms2 ICC transforms at ingest/display/export boundaries | ICC v2/v4 profiles; preserve source/output profiles and rendering intent |
| Raw | LibRaw extraction, reversible develop node | Review exact CDDL/LGPL build obligations; do not assume every optional decoder/demosaicer is covered |
| Local ML | ONNX Runtime CPU, optional qualified Core ML/DirectML/CUDA | Provider availability is not model compatibility. Each exported model needs its own outputs, memory and fallback tests |

Primary references: [Vello](https://github.com/linebender/vello), [Parley stack](https://github.com/linebender/parley), [taffy](https://github.com/DioxusLabs/taffy), [resvg](https://github.com/linebender/resvg), [krilla](https://github.com/LaurenzV/krilla), [Little CMS](https://www.littlecms.com/), [LibRaw](https://www.libraw.org/about), [ONNX execution providers](https://onnxruntime.ai/docs/execution-providers/). These are candidates, not installed or benchmarked dependencies.

## Document and file model

A document contains stable-ID pages/artboards with independent sizes, ordered nodes, physical units and color settings. Nodes include vector paths/shapes, rich-text runs, embedded images, groups and component definitions/instances. Brand kits reference local colors, font identities and logo assets. Constraints record anchors, min/max size, crop/focal point and the supported flex properties; resize creates another format variant without destroying the source page. Component overrides are explicit, not duplicated detached trees by default.

Every image node points to an embedded smart object: immutable original asset bytes plus its own ordered edit graph. Nodes include pixel layers, painted/vector masks, adjustment layers, transforms, blends, filters, clone/heal patches, content-aware patches, selections and optional raw-develop parameters. Editing one object opens its scoped stack in the inspector; outer document composition stays intact. Shared assets use content hashes, while linked instances have explicit edit/shared semantics. The first slice needs only its image, mask, one adjustment, text and layout nodes; broader types land in later v1 slices.

The open `.mqcanvas` format is a ZIP containing manifest.json, stable ordered JSON document/graph records, embedded profiles and content-addressed assets. Source raw/image bytes never change. Use deterministic entry ordering/canonical JSON, schema versions and validated migrations. A ZIP is not itself a line-diffable Git file: the documented unpacked JSON+assets representation is the diffable form. No claim that compressed binary diffs are readable. Save by writing a validated sibling temporary archive, syncing data and atomically replacing; failures retain the old file and retryable edits. Recover unnamed documents too, using a local append-only command journal plus periodic snapshots. Autosave is distinct from explicit Save and does not overwrite an imported original.

Untrusted ZIPs/imports enforce entry-count, decompression, memory and geometry limits; reject traversal, cycles and unexpected external resources. Unknown mandatory schema versions open no writable session. Preserve older data through migration rollback; do not activate old engine code against newer incompatible files.

Imports planned within v1: PSD, SVG, PDF, common raster and single raw. Exports: PNG, JPEG, WebP, AVIF, SVG, PDF including CMYK/bleed/crop marks/PDF/X-4, and PSD. PNG/PDF-X4 belong to the first production slice. PDF import does not recover a complete source design model. PSD begins with documented supported pixel/group/mask/blend cases; unsupported text, effects or adjustments get a visible compatibility report and explicit composite fallback, never a false lossless claim. Editable PSD export covers only proven mappings; uncertain mappings block that export or require an explicit rendered fallback. Native `.mqcanvas` is the fidelity master.

## One color-managed compositor

One tool-owned edit graph governs preview, CPU/GPU execution and raster outputs. Use linear-light RGBA float32 working tiles, premultiplied alpha, explicit source-to-working/display/output transforms and mipmapped tile caches. Start with 256×256 tiles, dependency/revision-based invalidation, bounded CPU/GPU LRU caches and dirty-region recomputation. Bounds/caches are implementation proposals subject to measurements, not framework abstractions to build before the slice.

A 24 MP float32 RGBA plane is about 384 MB (366 MiB); ten full-frame intermediates already consume about 3.6 GiB before the shell/models. Tiling, eviction and on-demand resolution are necessary on 8 GB hardware. GPU-unavailable paths use the same graph and production float32 CPU routines. Independent float64 routines serve correctness tests and must not call the production kernels.

Linear compositing alone cannot promise PSD fidelity: legacy documents may specify different blend spaces, alpha treatment, group pass-through and effects. Track blend-space/profile policy explicitly per imported graph where representable, compare to stored composites, and report unsupported semantics. Do not silently apply linear W3C formulas and call a mismatch a tolerated import. SVG/PDF color behavior and print output can also require explicit conversions. Vector/text exports reuse the resolved graph/glyph layout; image/effect regions may rasterize at declared resolution while keeping unaffected vectors and text.

## Standards and algorithm mapping

| Capability | Normative/public contract | Algorithm or reference implementation |
|---|---|---|
| Vectors, pages, shapes and SVG | [SVG 2](https://www.w3.org/TR/SVG2/) | usvg/resvg fixtures; vector coverage then Canvas compositor |
| Rich text, fonts, bidi, wrapping | [OpenType](https://learn.microsoft.com/en-us/typography/opentype/spec/), [UAX #9](https://www.unicode.org/reports/tr9/), [UAX #14](https://www.unicode.org/reports/tr14/) | HarfBuzz expected shaping; Parley/HarfRust; matching Unicode-version conformance files |
| Resize/constraints/auto-layout | [CSS Flexbox](https://www.w3.org/TR/css-flexbox-1/) supported subset | taffy; measured text and browser layout fixtures |
| Masks, adjustments, opacity, groups, blends | [W3C Compositing and Blending](https://www.w3.org/TR/compositing-1/), [PSD format](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/) | Independent float64 blend tests; psd-tools fixtures with verified per-file rights |
| Color and print | [ICC.1 specifications](https://www.color.org/icc_specs2/), [ISO 32000](https://pdfa.org/resource/iso-32000-2/), [PDF/X-4 ISO 15930-7:2010](https://pdfa.org/iso-status/) | lcms2; independently rendered PDF plus separate X-4 conformance checks. PDF/X-4 uses PDF 1.6, not arbitrary PDF 2.0 output |
| Clone/heal | W3C alpha/color rules for integration | [Perez et al., Poisson Image Editing, 2003](https://www.cs.jhu.edu/~misha/ReadingSeminar/Papers/Perez03.pdf); explicit boundary conditions and solver residual tests |
| Content-aware fill | Native patch node preserves originals | [Barnes et al., PatchMatch, 2009](https://gfx.cs.princeton.edu/pubs/Barnes_2009_PAR/index.php); deterministic seeded tests. Paper access does not grant implementation rights |
| Edge-aware mask refinement | Alpha semantics and declared working color space | [He et al., Guided Image Filtering](https://kaiminghe.github.io/publications/eccv10guidedfilter.pdf); constant/edge/feather fixtures |
| Tone/detail filters | ICC-managed working space and specified parameters | [Paris et al., Local Laplacian Filters, 2011](https://people.csail.mit.edu/sparis/publi/2011/siggraph/); halo/edge and CPU-reference comparisons |
| Single raw layer | [Adobe DNG specification page](https://www.adobe.com/si/support/downloads/dng/dng_sdk.html), ICC.1 | LibRaw; [RCD reference](https://github.com/LuisSR/RCD-Demosaicing) is GPL-3.0 and is not approved to bundle. Choose a verified compatible demosaic implementation or obtain a compatible permission; do not copy this code |
| Save/recovery/history; components/brand kits/templates | Tool-owned versioned open format; font/asset licenses | Command journal replay, migration/atomic-save fault injection, stable IDs and explicit component overrides; no external standard falsely claimed |
| PNG/JPEG/WebP/AVIF | Their published codec formats and ICC metadata rules | Maintained compatible encoders; independent decode and metadata tests |
| Assisted selection/background mask | Model preprocessing/output contract plus W3C alpha | SAM 2 mask inference plus guided refinement; threshold/soft-matting behavior explicitly tested, not conflated |
| Removal/upscale/depth | Specific model card and artifact license | LaMa, Real-ESRGAN and Depth Anything V2 candidate reference outputs; see license table |

## Local models and asset licenses

No model installation is automatic. Model review must pin upstream repository revision, exact weight filename/hash/size, license, provenance, conversion recipe/opset, external-data files, runtime/providers and notices. Missing artifact-specific rights block its listing. A repository license alone does not certify every converted weight or training corpus.

| Candidate | Verified upstream license evidence | Proposed disposition |
|---|---|---|
| SAM 2 / 2.1 | [Upstream](https://github.com/facebookresearch/sam2) states model checkpoints and code Apache-2.0; demo pieces have separate notices | Tiny image selection candidate; local ONNX export/provider proof pending; segmentation is not a full hair-matting solution |
| Background removal | No new unverified weight selected | Start with explicit subject selection → SAM mask → refinement; accept/reject automatic foreground quality with image tests before calling it one-click removal |
| LaMa | [Repository license](https://github.com/advimman/lama/blob/main/LICENSE) Apache-2.0 | Later removal candidate; exact downloaded checkpoint/converted artifact rights and output equivalence still pending |
| Real-ESRGAN | [Upstream](https://github.com/xinntao/Real-ESRGAN) BSD-3-Clause | Later upscale candidate; each weight/conversion and dependency notice audited |
| Depth Anything V2 | [Upstream license section](https://github.com/DepthAnything/Depth-Anything-V2#license) distinguishes Apache-2.0 Small from CC-BY-NC-4.0 Base/Large/Giant | Small only as later business-use candidate. Do not include the noncommercial larger weights in the default internal-business-compatible offering |

Use OFL fonts only after verifying the actual font license, not because a font appeared in a search/catalog. Keep license files alongside distributable font files; local proprietary fonts need user-provided rights and embedding checks. Start with self-authored template graphics. For any Openverse/Wikimedia asset, verify the individual item is CC0 and record creator/source/license/retrieval/hash; catalog membership is insufficient. Lucide/Tabler icons retain their licenses/notices and are used only for tool content; shared shell assets remain the design source. No Adobe/Canva names, logos, icons or copied UI enter the product.

## Beginner and expert workflow

Three-click result means a first visible design, measured after setup and with an installed local template: (1) choose template, (2) choose Replace photo and select a local file, (3) apply. File-dialog navigation and headline typing are disclosed actions; export, background refinement and setup are not deceptively included in the three-click claim. Test actual actions rather than redefining clicks after measurement.

Default workspace shows pages, canvas and a small contextual inspector. Selecting text exposes font/size/content; selecting an image exposes replace/crop/background mask and adjustments. Layers opens the full outer stack; entering an image exposes its inner stack with mask selection clearly indicated. Undo descriptions name the action and target. No separate “pro mode” data model, copied competitor UI, or mandatory AI panel.

## First-run setup in both forms

Use tool-owned step definitions with existing `@matiq-solutions/runtime/setup.cjs` createSetup and `@matiq-solutions/shell/setup.mjs` mountSetup, later prototype using shared setup-preview helper and simulated native checks. Do not create another wizard framework.

1. Storage and recovery: choose project/recovery locations; verify real write/sync/rename/access and enough free storage. Denial leaves setup incomplete with a retry or another-location choice.
2. Rendering: verify CPU path and GPU support, explicitly select automatic acceleration or CPU. A failed GPU check offers verified CPU; never mark an unavailable provider as passed.
3. Color/print: review working/display policy and explicitly configure or skip an optional printer profile. Missing printer profile blocks print export, not normal editing after setup. Revisiting print activates its prerequisite check.
4. Fonts/assets: select bundled licensed fonts or explicit local additions, review embedding constraints, and confirm starter content choice.
5. Optional models: explicitly skip or select an identified model; show license, size, disk/RAM and CPU/provider requirements before any install. Skipping completes this section without pretending the capability is available.
6. Privacy/updates: review local-only operation and choose offline/manual acquisition or explicit host-managed acquisition. No account field is required.
7. Summary: verify all sections and selected-capability checks before completion.

Use the same steps/settings in standalone and hosted forms. Persist progress before advancing; resume after reopen or safe restart. Dismissal leaves workspace inert and every normal native command guarded by assertReady. Backend validate must recheck current prerequisites, not trust saved UI values. Invalidate affected checks after a folder/profile/model/provider change, preserving unrelated valid sections. Error messages name the action needed. Escape, Finish later and Quit never unlock editing.

Identify the actual host application for OS file permissions: Canvas in standalone; MatiQ Solutions when hosted, using verified host identity rather than inference from an arbitrary URL. Do not request microphone, camera, recording or screen permissions: this is a design/image tool. No recording workflow is proposed, so recording-specific quit strings/tests do not apply. Unsaved editing still requires safe Save/Discard/Cancel with save failure retaining work and keeping the app open.

## Proposed performance budgets

These are hypotheses and acceptance targets, not achieved results. All measurements include shell/worker overhead; baseline hardware must be named before claiming a pass.

| Scenario on minimum hardware | Proposed target and method |
|---|---|
| 500 mixed objects, 1080p viewport, pan/zoom | GPU warm-cache p95 frame interval <=16.7 ms; report p99 and dropped frames; CPU fallback correct with proposed <=33.3 ms p95 target |
| 24 MP image, one adjustment slider | Warm visible preview p95 <100 ms; proxy preview explicitly indicated; full-resolution result <=1 second is a separate target |
| Painted mask | Input-to-visible-stroke p95 <16 ms GPU / <33 ms CPU, high-speed native timing where possible; refine full-quality tiles asynchronously |
| 1 GB PSD | Metadata/first composite <=10 seconds, fully editable supported layers <=60 seconds, bounded memory/spill; reject resource-exhausting inputs visibly |
| Memory | Working target <=3 GiB resident tool budget at baseline; one model at a time; low-memory eviction/spill without corrupting work |
| Background selection | 1024px proxy <=5 seconds GPU / <=20 seconds CPU, cancelable; no hardware promise until measured |
| Autosave | <=2 seconds after idle; durable recovery loses <=2 seconds of acknowledged editing in ordinary crash tests; disk-full visibly retains unsaved data |

A 16 ms brush response plus 60 fps complete rendering on all CPU-only machines is not presently substantiated. Keep accuracy mandatory, measure GPU and CPU separately, and disclose any budget miss rather than silently lowering a target. 8 GB is proposed minimum usability, not an unbounded 1 GB-file guarantee.
