# Photo and design prototype coverage

This is an interaction prototype in both qualified desktop shells. The toolbar is Canvas-owned and follows the 69 tool choices / 21 families in the inspected [PhotoCraft registry](https://github.com/storytold/photocraft/blob/45066c48292e92229ada3459a83453439514c83d/crates/ui-egui/src/state/tool.rs) and [family layout](https://github.com/storytold/photocraft/blob/45066c48292e92229ada3459a83453439514c83d/crates/ui-egui/src/panels/toolbar.rs). Original notices remain retained. This does not claim Photoshop parity or qualification of PhotoCraft's engine.

## Tool families

Click a family button to use its remembered variant. Use its arrow or right-click for variants, the Tool variant selector for a direct change, Shift plus its shortcut to cycle, or All tools to search every choice. The compact bar scrolls rather than hiding whole families. Contextual settings are retained with the document and copied into each edit operation.

| Family | Shortcut | Tool choices |
| --- | --- | --- |
| Move | V | Move, Artboard |
| Marquee | M | Rectangular selection, Elliptical marquee, Single row marquee, Single column marquee |
| Lasso | L | Lasso selection, Polygonal lasso, Magnetic lasso |
| Smart selection | W | Object selection, Quick selection, Magic wand |
| Crop and slices | C | Crop, Perspective crop, Slice, Slice select |
| Frame | K | Frame |
| Sample and measure | I | Eyedropper, Color sampler, Ruler, Note, Count |
| Retouch | J | Spot healing brush, Remove, Healing brush, Patch, Content-aware move, Red eye |
| Paint | B | Brush, Pencil, Color replacement, Mixer brush |
| Stamp | S | Clone stamp, Pattern stamp |
| History brush | Y | History brush, Art history brush |
| Eraser | E | Eraser / mask, Background eraser, Magic eraser |
| Fill | G | Gradient, Paint bucket |
| Blur and smudge | R | Blur, Sharpen, Smudge |
| Dodge and burn | O | Dodge, Burn, Sponge |
| Pen | P | Pen / path, Freeform pen, Curvature pen, Add anchor point, Delete anchor point, Convert point |
| Type | T | Text, Vertical type, Horizontal type mask, Vertical type mask |
| Path selection | A | Path selection, Direct selection |
| Shape | U | Rectangle, Ellipse, Triangle, Polygon, Star, Line, Custom shape |
| Hand | H | Hand / pan, Rotate view |
| Zoom | Z | Zoom |

## Connected renderer workflows

- Paint, pencil, clone/heal approximations, image and adjustment masks, selection clipping, opacity and reversible edits retain their original image.
- Rectangular/elliptical/row/column selections, polygon outlines and sampled-color selection create actual local selection masks. Color selection supports replace/add/subtract/intersect and contiguous color sampling. Native edge finding/refinement is simulated.
- Alpha channels save/reload selections; paths retain points. Anchor edits and direct-selection dragging update linked vector geometry. Curved-path previews approximate the curve. Boolean path operations retain native requests rather than claiming exact geometry.
- Text and shape layers created inside Photo remain in its image graph, appear in Layers, expose editable properties and reach the returned PNG. Their text/shape/position/opacity remain editable after applying and reopening.
- Smart-filter and tonal-brush placement has limited renderer approximations. Gaussian blur, tonal transfer, saturation and gradients illustrate placement; they do not reproduce qualified native compositing or ordered smart-filter semantics.
- Select and Mask, Color Range, layer styles, transform/warp, RAW, color model/depth/profile, brush dynamics and filter-specific dialogs preserve editable settings. Each native-only operation retains its target geometry/selection, enabled state and order. Native-only commands remain explicitly simulated.
- Native import review retains file metadata and selected handling; it does not fabricate decoded PSD/PDF/RAW layers. Photo export review retains format/range, transparency, depth, output profile/intent, print bleed/marks and layer preservation. The separate design renderer still produces ordinary raster/SVG/PDF files.
- SAM 2, LaMa, Real-ESRGAN and Depth Anything choices require explicit simulated acquisition. Cancel leaves the model unchosen. No weights, account or remote processing are used; exact weight/license/hardware manifests require qualification before production.

## Design integration

The full Doory renderer remains the design editor. Canvas adds selected-object anchors and group row/column flow. Resize design uses upstream magic resizing plus explicit anchors/reflow, with an option to retain the original project. Independent component copies stay independently editable. Explicit linked instances can refresh in the opened document, updating unchanged fields and retaining local field overrides. Background propagation into closed projects and nested-instance qualification are not claimed.

Photo-to-design application preserves image identity/placement, original bytes and the editable graph across undo/redo, saving, reopening and archive restore. Folders, brands, assets and template sections remain connected. All generated exports are ignored; Solutions keeps registration metadata only.

## Evidence boundaries

Tests exercise every tool choice through the visible chooser, variant/shortcut behavior, representative gestures and parameter persistence, channels/path geometry, returned PNG pixels, native-operation settings, model consent/cancel, import/export choices, save failure/retry, reopening, linked overrides and constrained resize in both shells. Passing interaction tests is not native algorithm, color, format, hardware or performance evidence. Required production oracles and the explicit prototype approval gate remain in force.
