# Canvas

Local design documents with non-destructive image editing, using one implementation for a standalone desktop app and an installable MatiQ Solutions package.

**Current milestone: R9 prototype explicitly approved on 2026-11-30; production integration is in progress. Native Photo, scoped storage and print exports pass development tests in both actual desktop shells; no desktop release is qualified yet.**

See [native development and exact limitations](native/README.md). The approved prototype is retained at tag `canvas-prototype-approved-20261130`.

- [Evidence, ranking and source ledger](docs/phase-0-evidence.md)
- [Architecture and project decisions](docs/phase-0-design.md)
- [Qualification and delivery gates](docs/phase-0-qualification.md)
- [Video/repository inspection and actual reuse](docs/reuse.md)
- [Complete capability contract and remaining work](docs/capabilities.md)

The desktop integration targets the current [MatiQ Solutions SDK 0.1.9](https://github.com/GoMatiQ-inc/matiq-solutions/blob/main/packages/sdk/README.md). This is separate from the Go MatiQ platform feature SDK. The Electron shell remains the host; the reused Rust image engine runs behind its existing adapter.

## License

Publicly available, source-available software under the MatiQ No-Sale License, whose approved text is in [LICENSE](LICENSE). Personal and internal business use are allowed. Paid resale, paid access, paid hosted subscriptions and paid bundling of the software are prohibited. Charging for work products created using the software is permitted by the license. This is not an OSI open-source license. Retain [NOTICE](NOTICE). Third-party components keep their own licenses.

## Approval sequence

Review the repository-owned renderer prototype inside the exact SDK standalone and Solutions shells. The Phase 0 documents are supporting research; they are not an additional approval checkpoint. Explicit approval of both previews is required before production behavior. Feedback alone is not approval. Generated exports stay ignored; the suite holds repository metadata only.

The original R9 design approval stays unchanged. Production packaging uses the SDK's separate implementation authorization receipt; it does not create another design approval or replace native/release qualification.

## Reuse the prototype

Use Node >=22.12 and the released SDK 0.1.9 dependencies in package.json. Build against a registered Solutions checkout:

```sh
npm run prototype -- --suite /path/to/matiq-solutions
```

Set `MATIQ_SOLUTIONS_PROTOTYPE` to reuse that checkout. Restore local mappings for every existing registered tool before building the full suite. Generated `.prototype/` output and local mappings are ignored. The SDK supplies both shared shells, assets and the production setup presentation helper. `src/` is the one reusable renderer; `prototype/bridge.js` supplies simulated native operations and separate standalone/hosted browser state. `src/tool.cjs` now opens the native production adapter; prototype exports continue to use the separate simulated bridge.

Open the generated suite index, choose Canvas through Marketplace, explicitly install the demo, then Open. Standalone uses `tools/com.matiq.canvas/src/index.html?mode=standalone`. Every settings section must be reviewed on first Open. Preview scenarios include denied storage, restart/resume, failed save. This tool does not record.

The design workspace embeds the full Doory renderer in the desktop shell. It provides its real Fabric canvas, text and object controls, layers, grouping, pages, image crop/filters, local fonts, seventeen editable templates and 572 generated CC0 graphics/shapes. The Canvas adapter supplies local prototype documents, assets and brand kits. Brands has dedicated identity, logo, palette, typography, asset, guideline and template sections. Doory retains its Attribution Assurance License and prominent startup credit; see [vendor patches](vendor/doory/PATCHES.md).

Photo connects to selected design images through Edit in Photo and Apply preview to design. Its Photo workspace exposes 69 tool choices in 21 families, variant flyouts, keyboard cycling and contextual controls. It includes editable pixel/vector layers, adjustment layers, image/adjustment masks, alpha channels, saved paths and anchor editing, brush presets/dynamics, smart-operation settings and undo history. Applying preserves the image identity and placement, stores the editable graph and original, and supports design undo/redo. In prototype exports, the returned PNG is a renderer approximation capped at four million pixels. Production Apply uses the bundled native compositor, currently limited to originals of 4096 pixels per side. In prototype exports, its PhotoCraft capability browser is a source-derived reference for proposed native operations, explicitly marked as simulated. The prototype does not execute PhotoCraft or demonstrate feature parity with Photoshop. Production Apply connects the documented adjustments, painting, pixel layers, editable shapes/paths/type and affine transforms, twenty smart filters, masks and crop, retaining editable native checkpoints. RAW/PSD import/export and explicit local SAM installation/selection are connected. See native/README.md for exact supported settings, evidence and remaining release gates; other requests fail visibly until integrated.

Run the focused prototype checks against a current SDK export:

```sh
CANVAS_SDK_EXPORT=/path/to/matiq-solutions/.prototype npm run test:prototype
npm run test:model
npm run test:depth
```

The prototype tests create a finite loopback fixture and isolated browser profiles, exercise both shell modes, and verify owned process and port cleanup. Set CANVAS_CHROMIUM only to reuse an existing compatible test browser. Passing these checks is interaction evidence, not native desktop release qualification.

## Prototype limitations

The native adapter remains behind the explicit design approval gate. Photo processing, OS permissions, model installation, native project files, PSD/RAW decoding and print colour qualification are simulated or unimplemented. No model is downloaded and no account is required. Doory renderer exports are ordinary renderer output, not qualified PDF/X-4 or native PSD output. Older prototype documents remain preserved in their original format and can be exported from Projects; automatic conversion is intentionally omitted because it could lose unsupported layers. Standalone and hosted review data are isolated. No recording is part of Canvas.

Create groups templates into browsable rows by purpose, including pitch decks, email layout concepts, stories and social posts. Original starters in templates/ are tool-owned editable documents under the repository license; their previews are generated from the same document data. Email concepts are design documents; responsive email HTML and email sending are outside this prototype.

The integration audit covers both shells: setup locking/reopen, cross-workspace shortcut isolation, shared assets, brand role sizes/fonts and metadata preservation, template refresh, project backup/import, dependency-safe deletion, file validation/retry, photo graph save/resume and compact layouts. Projects can import .mqcanvas/.doory archives; exporting a backup requires a successful current save. Deleting a project retains shared library files and protects images used by saved templates.

Projects supports creating, renaming and deleting folders, moving designs, and filtering by folder. Deleting a folder moves its designs to Personal. Assets supports saving selections as reusable components, inserting independently editable copies, updating future inserts, renaming and removing definitions. Component images remain protected when their source project is deleted. Earlier text/shape/path/image/group components can be restored into editable copies while preserving their original records; unsupported data fails visibly and stays exportable. Photo drafts, linked image graphs, folders and components persist separately for each shell mode. Production integration is authorized; final release qualification remains outstanding.

The Photo menu exposes Select and Mask, Color Range, filter families with effect-specific settings, layer styles, transform/warp, RAW development, image color/depth, local-model choices and import/export reviews. Common raster painting, masks, vector overlays, sampled selections, gradients and limited filter/tonal approximations render locally. Other native tools retain editable settings and target geometry with explicit simulation labels; a command request is not a processed image. PSD/RAW/PDF import reviews retain choices without fabricating decoded layers; Photo export reviews retain print/color settings without claiming native encoding. See [prototype coverage](prototype/coverage.md).

Design Layout sets object anchors and group flow. Resize design reuses Doory’s magic-resize mapping, extends it with saved constraints/reflow, and can preserve the original as another project. Assets offers independent copies and explicit linked component instances; Refresh components updates the opened design and preserves local field overrides. This is prototype behavior, not a qualified native layout engine or a background propagation service.

Native region retouch connects Normal/Content-Aware Patch in Source and Destination modes and Content-Aware Move/Extend, including native drop scaling, flips and rotation. Normal Patch samples its current layer; content-aware operations can retain current/below/all-layer source scenes. Region pixels and selection coverage are validated before commit; cancellation leaves the document unchanged while pending native computation finishes safely. Selection undo/redo and saved-photo loading are covered by development checks. This does not establish final artifact, large-image or full selection-precision qualification.
