# Canvas renderer integration

Upstream: https://github.com/shaongitbd/doory at a05f1a86ecf8b7769b6329387f071b3ca988e126.

Doory retains its original signed Attribution Assurance License. Canvas-owned integration code retains the MatiQ No-Sale License. The running editor displays the required Doory credit.

Narrow changes: bundle the upstream backend/data/size_presets.json catalogue as offline.json and use it locally; isolate preview IndexedDB names by shell mode; omit audio, video, animation and comments panels; restrict export registrations to still images, SVG and PDF; remove collaboration/presentation/timeline actions, notes toggles and page timing; load embedded local fonts through ArrayBuffer; scope keyboard and clipboard events to a visible, unlocked editor; enable local project backup when supplied by the adapter and block it if saving failed; allow Canvas to retain asset-library files when a project is removed so saved templates keep their images. Canvas supplies local document, asset, font, brand, template and element services through the existing adapter contract. No Django server, remote stock search, account or model service is configured.

The tool-owned adapter, entry point, catalogue generator and desktop shell controller are outside this vendor directory. Generated renderer bundles and catalogues are ignored. PhotoCraft native work is deferred until prototype approval; its command reference is a simulated UI reference, not native execution.

Preserve Canvas-owned canvasPhoto and canvasComponent object metadata in the existing serializer and object types. This keeps original images, editable Photo graphs and component provenance through saves, undo/redo and project archives; rendering stays in the single tool-owned integration.

Preserve Canvas layout/constraint metadata alongside Photo/component metadata. The tool-owned resize entry reuses upstream magicResize rather than replacing its mapping, then applies explicit anchors and group flow. Tool-owned linked-instance refresh operates on serialized documents and retains local overrides.

Production integration adds a `native` local-store mode so the existing repository crosses Canvas’s scoped bridge instead of IndexedDB. Persistence/quota helpers do not report browser storage for that mode. The exporter accepts a host file-delivery callback, and its existing download dialog awaits it so native cancellation or disk failure cannot report a successful export. File generation remains upstream code.

Canvas native PDF integration adds an optional adapter PDF writer and PDF/X-4 standard to the existing export path. The Download print section describes the bundled local writer, selectable text, vector graphics and managed RGB/output-intent policy when that adapter is active; simulated prototype export keeps the browser description. The native writer and font identity mappings live outside this vendor directory.

Canvas includes fonts used only by nested clipping text in the existing font-discovery path. The same retained local faces are loaded before measurement and included when collecting document font uses. General object traversal remains unchanged.

Canvas applies the existing kind hydration/dehydration hooks to clipping objects as well as visible group children. Derived text curves, font/style metadata and local source identities therefore survive mask save/reopen through the same serializer.

- Prepare nested clip objects through the same local source resolution and image-filter hooks as visible objects before Fabric reconstruction.
- Retain explicit image clip trees when no declarative frame/slot replaces them; preserve frame/slot regeneration behavior.

- Retain tool-owned text warp metadata through serialization and text style history; add preset/bend/distortion/orientation controls using the shared Canvas transform validation. Switching to path curvature clears preset deformation.

- Connect preset text warp controls to the shared native paragraph bounds, retaining positioned lines, rich paints, undo/redo and saved metadata.

- Export accepts an optional tool-owned world-space group appearance composer alongside existing clip wrappers. It receives ordered child SVG parts from the disposable export canvas, while only that cloned group's background, shadow, clip, opacity and blend are cleared for the owned compositor. Ordinary objects, sibling fonts and document serialization retain their original paths.

- Optional native SVG page composition retains ordered original object SVG and actual solid page backdrop, with original child/group blend modes captured before changing disposable clone appearance. The tool-owned compositor admits proven normalized vector scenes and retains explicit limits for links, image/HDR sources and unowned effects. Existing font embedding, resource resolution, page clip and metadata remain on the existing export path.

- Native vector page composition opts into strict local font embedding with bounded per-font streaming and cumulative serialized SVG/font bytes. Missing font resources fail visibly; ordinary exports retain upstream best-effort font behavior.

- The owned vector page blend route requests geometricPrecision for its retained SVG text. This keeps the exact text/font/positions while matching the native compositor's unhinted outline geometry; ordinary uncomposed SVG text rendering is unchanged.

- Owned group SVG effects may return a bounded exterior-shadow descriptor to the existing group/page composer. Nested group callbacks preserve that descriptor so an exterior shadow uses its own Normal blend against the actual preceding paint, source content uses the retained group blend, and opacity mixes the complete effect stack once. Ordinary string callbacks and uncomposed exports keep their existing behavior.
- Native text overrides may carry the same exterior descriptor without replacing ordinary string overrides. Text clips/backgrounds retain the native outer-wrapper ownership; exact font filtering uses map membership only and keeps ordinary embedding behavior.
- Linear native SVG export can supply original-image overrides beside native text overrides. Only independently admitted source bytes and geometry are substituted on the detached clone; existing page/group composition preserves paint order and effects, and ordinary export routes keep their image embedding behavior.
- On detached native-page SVG clones, retained gradient stop opacity is folded into its RGBA color before serialization because the pinned Fabric writer emits color and offset only. This preserves alpha multiplied by any existing color alpha without changing gradient coordinates, source documents, opaque stops or ordinary export routes.
- The detached-clone gradient stop normalization also runs for ordinary SVG/PDF serialization, retaining the original source records and geometry. Opaque stops remain untouched; gradient alpha is encoded in the RGBA color consumed by the pinned SVG writer.
- PDF serialization explicitly checks gradient working-color transparency before output: opaque and fully transparent gradients remain vectors, while intermediate/mixed alpha refuses until the PDF compositor preserves native linear working colors. Native replacement glyph/image paint overrides are excluded from this ordinary-clone check because their own print admission already owns the emitted paint.

- Project backup commands accept a completed native save or canceled chooser beside the browser Blob result. Browser and desktop entry readers share document migration and fresh-ID restoration; failed publication removes and verifies its project record before native or asset cleanup, and failed cleanup after a committed restore preserves the new project.
- Native image overrides may use a per-image derived appearance only after the export job returns exact source indices, finite normalized F32 linear-sRGB range proof, canonical dimensions, source scale and bounded PNG data. Original Photo graphs and source assets remain unchanged; unproved input ICC/HDR/profile and geometry cases still refuse rather than using display-clamped pixels.

Canvas passes an explicit native analytic-gradient PDF context only for a verified single vector paint over its actual opaque page background. Detached gradient stop normalization then retains alpha for the bundled writer, which independently validates the serialized SVG and emits calculator shading. Other PDF transparency guards and all SVG routes remain unchanged. Original gradient records, object/group clips, fonts and source documents stay editable.

Canvas forwards an optional source-owned analytic overlap request for one gradient/glyph paint over up to three measured earlier solid rectangles. The native writer derives each region from the actual source geometry/colors and retains vector PDF forms, clips and RGB profiles. Shared ancestor isolation and unsupported effects remain explicit refusals. Validated opaque RGB vector-region pages declare their existing source ICC working space for PDF/X-4 while retaining the CMYK print output intent. Other export requests omit this field.

- SVG downloads use the existing safe HTTP(S) link serializer. Native appearance exports retain a separate invisible interaction overlay from original geometry and native warped glyph outlines, outside filter definitions. It preserves painter-order blockers, nearest ancestor link inheritance and original geometric clips. Images use original transformed crop rectangles, never page-space derived field bounds; exterior shadows have no hit region. Unsafe URLs and unproved linked image-mask geometry fail visibly. PDF admission and link behavior remain unchanged.
- Non-inverted native text clipping sources reuse their existing white, effect-free native glyph contours for a separate hit-only clipPath. Appearance masks stay unchanged. Owned hit wrappers replace the detached object's original source clip while preserving logical image crop geometry. Inverted and fractional image-derived clipping sources retain explicit interaction refusals.

- Binary current-job native image-mask coverage can supply lossless row-run hit geometry on its original pixel grid. Both the native pre-encoding binary witness and decoded alpha0/255 are required; fractional coverage is never thresholded. Original appearance-mask PNGs, source resources and paint order stay unchanged, with cumulative pixel/contour/serialization limits and explicit inverted-mask refusal.

Retained linear SVG appearance can source a bounded, normalized native pattern color field behind the original native glyph or vector fill/stroke contours. Each field binds the original local static sRGB PNG, full paint transform/repeat identity and page frame; original geometry, clipping, links and source data remain editable. Ordinary expanded gradient strokes reuse the native union contours and existing analytic SVG gradient painter. Unknown ICC/HDR/edited pattern sources and unconnected object effects/backgrounds retain explicit guards; PDF admission is unchanged.

Identical native pattern fields share a defs/use resource across paint parts while preserving the pre-concatenation sixty-four MiB reservation. Optional bounded pattern windows retain canonical native PNG coordinates separately from their exact integral page origin; only the sampling matrix is translated in the disposable native field document. Ordinary SVG page-size/bleed presentation and PDF admission remain unchanged.
