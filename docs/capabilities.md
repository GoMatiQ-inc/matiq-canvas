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

The current milestone is an expanded interaction prototype, not a finished Canva/Photoshop replacement. None of the production acceptance cells above are waived by this document or by upstream test claims. After approval, implement the brief's one vertical slice first: template → photo replacement → explicitly installed local background-removal model → masked adjustment → brand text → story reflow → PNG and independently validated print PDF/X-4. Advance only after its specified oracles pass.
