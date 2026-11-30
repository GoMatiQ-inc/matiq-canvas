# Canvas capability contract

Status is deliberately separated into renderer interaction and qualified production behavior. A visible control is not evidence that its native algorithm or file operation exists.

| Capability from the brief | Current renderer prototype | Production acceptance still required |
|---|---|---|
| Templates and blank/custom documents | Original editable starters, saved templates, format presets | Open documented template format, per-asset provenance and starter library QA |
| Pages/artboards and resize-to-format | Independent page sizes, add/duplicate/delete, anchor constraints and basic row/column reflow | Nested constraint and Flexbox behavior; resize oracles and real-user timed tasks |
| Object editing | Direct move, rotated hit test/resize, rotate, numeric transforms, flip, snapping guides, clipboard, arrange/distribute | Large-document performance, native coordinate/input and all platform checks |
| Layers/groups | Select/add to selection, reorder, hide/lock, group/ungroup, descendant transforms and undo | Nested blend/isolation/locks, complete group transforms and compositor goldens |
| Text | Editable text, local/bundled fonts, size/spacing/alignment, bold/italic/underline/case, curved text preview | Rich text ranges, bidi/line-break conformance, HarfBuzz shaping and precise font metrics/export |
| Vector paths/shapes | Rectangle/ellipse, pen polyline, brush path, fill/stroke/gradient/shadow | Bézier node editing, boolean geometry, full SVG import/export and resvg references |
| Components | Save selected objects, insert independent editable copies | Linked masters, propagation, overrides and nested instances |
| Brand management | Multiple brands, logo variants, named colors, typography, explicit local-font import, assets, guidelines and branded templates | Native brand storage/assets and portable kits, rule enforcement, color profiles and linked-document updates |
| Images/smart objects | Embedded-image scene and inner pixel/adjustment/mask/retouch stack | Actual 32-bit linear tiled compositor, mipmaps, per-node cache and color management |
| Selections | Rectangle/ellipse/lasso, replace/add/subtract/intersect, actual mask pixels, clipped painting | Antialiasing, feather/expand/contract, wand/color-range/ML, sparse tiles and native oracles |
| Adjustments | Reversible layer controls, editable levels/curves UI, CSS preview approximations | Qualified per-pixel algorithms; adjustment masks and ordered compositing; RAW decoding |
| Painting/retouch | Brush opacity, selection-clipped strokes, source-sample clone preview, mask painting, approximate healing | Brush pressure/hardness/latency, clone/heal fidelity, Poisson/PatchMatch and content-aware fill |
| Local ML | Explicit optional-choice workflow; requests are simulated | Model/license/weight manifests, explicit acquisition, inference, CPU fallback and cancellation |
| Import | Explicit browser-local image and font files; validated brand JSON | PSD/SVG/PDF/RAW and common raster parsers, fuzzing, documented limits and warning on lossy import |
| Export | Options and validation for PNG/JPEG/WebP/AVIF/SVG/PDF/PSD; encoding simulated | Real encoders, transparency, page ranges, CMYK/bleed/crop marks and independently validated PDF/X-4 |
| Save/history/recovery | Browser-local drafts/projects/brands; reversible document edits; prior-demo migration; save-failure/quit scenarios | Atomic native project writes, ZIP JSON/assets format, migrations, autosave/crash replay, recovery after process/OS failure |
| Setup and packaging | Same SDK setup helper in both shells; every section reviewed, resume/denial and mock backend gating | SDK production setup-state helpers/backend enforcement; native prerequisites, permissions and safe restarts |
| Distribution/updates | Public tool source, No-Sale license, required notices, reusable prototype, suite metadata registration | Signed/notarized standalone and .mqt artifacts, marketplace release inventory, safe independent updates and native install verification |

The current milestone is an expanded interaction prototype, not a finished Canva/Photoshop replacement. None of the production acceptance cells above are waived by this document or by upstream test claims. After approval, implement the brief's one vertical slice first: template → photo replacement → explicitly installed local background-removal model → masked adjustment → brand text → story reflow → PNG and independently validated print PDF/X-4. Advance only after its specified oracles pass.
