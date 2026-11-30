# Canvas — Phase 0 evidence

Research date: November 30, 2026. This is a bounded discovery study, not a population survey or a feature-completeness claim.

## Findings

The sampled reports most often concern dependable text and export, reversible image edits, and interaction friction. This supports building a small complete document workflow before adding many filters. A friendly canvas that changes fonts or colors at export would fail its central purpose.

The requested first slice remains: template → replace photo → local background mask → adjustment and painted mask → brand headline → story resize → PNG and PDF/X-4. Frequency informs sequencing after that slice; it does not remove explicit brief requirements. Background removal has a smaller count in this sample but is explicitly required. Components, raw, print and PSD are substantial work, not incidental format checkboxes.

## Sampling and limits

Searches combined product tracker domains with text/export, CMYK/PDF, non-destructive/mask, resize/layout, save/recovery and background-removal terms, plus Canva-alternative and Photoshop-migration discussions. Retain a record when a user or plugin author describes a concrete task, failure or workaround. Deduplicate by issue/thread URL; code each relevant capability once per record. Comments are context, not additional votes. This purposely selected sample is biased toward the searched capabilities and heavily represents Penpot and Photopea. Counts measure recurrence within 24 selected reports, not customer market share, independent users, prevalence or unmet current demand. Historical fixed and closed reports remain useful regression scenarios.

Primary sources only support technical conclusions. User threads support stated needs, not technical truth or competitors' present capabilities. No private files or tracker attachments were downloaded or redistributed. Public sources are linked and briefly paraphrased.

Coverage: Penpot 8 records; Photopea 5; Krita tracker 1 and user discussion 1; Inkscape 1; pixls.us 2; Scribus tracker 2 and forum 2. GIMP tracker reads for [#12252](https://gitlab.gnome.org/GNOME/gimp/-/issues/12252) and [#453](https://gitlab.gnome.org/GNOME/gimp/-/issues/453) returned HTTP 406. They are excluded from the counts. The [official GIMP development update](https://www.gimp.org/news/2026/08/16/dev-update-august-2026/) supplies context, while pixls.us reports supply indirect demand. Scribus live tracker returned an anti-bot denial; E12/E13 rely on indexed primary content, with that limitation visible. No access controls were bypassed. Thus direct GIMP tracker mining is incomplete; this is a provisional ranking with a disclosed coverage gap.

## Frequency ranking

| Capability tag | Distinct sampled reports | Auditable records |
|---|---:|---|
| export | 8 / 24 | E01, E02, E03, E04, E05, E12, E14, E15 |
| text | 7 / 24 | E01, E02, E03, E04, E06, E18, E19 |
| non-destructive | 6 / 24 | E07, E08, E09, E10, E11, E14 |
| usability | 6 / 24 | E06, E15, E16, E17, E18, E24 |
| color | 3 / 24 | E05, E14, E15 |
| layout | 3 / 24 | E19, E20, E21 |
| recovery | 3 / 24 | E09, E13, E22 |
| brand | 2 / 24 | E16, E20 |
| privacy | 2 / 24 | E17, E24 |
| reuse | 2 / 24 | E11, E22 |
| background | 1 / 24 | E23 |
| interop | 1 / 24 | E18 |
| performance | 1 / 24 | E06 |
| retouch | 1 / 24 | E23 |

Counts overlap because one failure can involve text and export. Adjacent tags such as non-destructive and recovery are not combined into a larger invented score. There is no sampled evidence here to rank animation, catalog management or full generative image creation above the requested work.

## Scope disposition

| Capability | Disposition | Reason |
|---|---|---|
| Text editing, fonts, shaping, export consistency | v1; first slice | Highest repeated functional theme; layout/export share glyph runs |
| Reliable PNG and print PDF/X-4 | v1; first slice | Explicit slice; independent conformance is a release gate |
| Smart objects, layers, adjustments, masks, blend modes | v1; first slice proves one adjustment/mask | Reversible editing is central; later v1 slices deepen the same model |
| Templates, pages, brand colors/fonts/logos | v1; first slice uses one authored template | Small local starter set; no online stock browser |
| Constraints, auto-layout, resize to format | v1; first slice | Test text reflow and image crop anchors rather than scale coordinates blindly |
| Undo, durable save, autosave and recovery | v1; first slice | Data safety before expanding editing tools |
| Local background removal and assisted selection | v1; explicitly installed model | Manual masks remain usable without any model |
| Clone/heal, content-aware fill, filter depth | Later within v1, after first slice | Algorithms and model licenses need separate proof |
| Single-image raw development as embedded layer | Later within v1 | Retain raw bytes and reversible parameters; no catalog |
| PSD/SVG/PDF imports; JPEG/WebP/AVIF/SVG/PSD exports | Later within v1 | Explicit fidelity subsets; unsupported features surfaced |
| Reusable components and richer template library | Later within v1 | No remote sharing/collaboration service |
| SAM 2 refinement, LaMa, Real-ESRGAN, Depth Anything | Staged v1 candidates | Each optional; no blanket model downloads or unsupported model promises |
| Video/animation; photo catalog and batch raw | Out of v1 | Explicit brief exclusions |
| Cloud accounts, telemetry, cloud inference, subscription | Out of scope | Local-only editing; no account requirement |

## Source ledger

| ID | Community | Observation and original source | Access evidence |
|---|---|---|---|
| E01 | Penpot | [Font substitution clips exported text](https://github.com/penpot/penpot/issues/10208) | Primary page/index read |
| E02 | Penpot | [PDF loses text and changes image size](https://github.com/penpot/penpot/issues/1871) | Primary page/index read |
| E03 | Penpot | [PDF export requested with selectable text](https://github.com/penpot/penpot/issues/1062) | Primary page/index read |
| E04 | Penpot | [Selectable SVG text export requested](https://github.com/penpot/penpot/issues/11385) | Primary page/index read |
| E05 | Inkscape | [CMYK JPEG becomes inverted in PDF](https://gitlab.com/inkscape/inbox/-/issues/9164) | Primary page/index read |
| E06 | Krita | [Text editing latency and interaction complaint; resolved intentional](https://bugs.kde.org/show_bug.cgi?id=518179) | Primary page/index read |
| E07 | Photopea | [Vector mask on adjustment layer fails](https://github.com/photopea/photopea/issues/8350) | Primary page/index read |
| E08 | Photopea | [Smart-filter raster mask editing fails](https://github.com/photopea/photopea/issues/2830) | Primary page/index read |
| E09 | Photopea | [Smart-object save complaint; not a blanket current failure](https://github.com/photopea/photopea/issues/8991) | Primary page/index read |
| E10 | pixls.us | [Plugin author and users discuss editable adjustment stacks](https://discuss.pixls.us/t/adjustment-layers-in-gimp-3-2-a-plugin/61055) | Primary page/index read |
| E11 | pixls.us | [Reuse editable effects between layers](https://discuss.pixls.us/t/new-plugin-copy-paste-fx-for-gimp-3-2/60787) | Primary page/index read |
| E12 | Scribus tracker | [Transparent images print incorrectly; historical duplicate](https://bugs.scribus.net/view.php?id=11065) | Indexed primary content; live anti-bot denial |
| E13 | Scribus tracker | [Unsaved drafts lack crash recovery; historical fixed report](https://bugs.scribus.net/view.php?id=10887) | Indexed primary content; live anti-bot denial |
| E14 | Scribus forum | [Exclusion blend differs in print PDF](https://forums.scribus.net/index.php?topic=6390.0) | Primary page/index read |
| E15 | Scribus forum | [PDF/X-4 unavailable without document color setup](https://forums.scribus.net/index.php?topic=3536.0) | Primary page/index read |
| E16 | Canva users | [Simple interface and palette matching retain user](https://www.reddit.com/r/canva/comments/1fcak3y/are_there_any_good_cheaper_alternatives_to_canva/) | Primary page/index read |
| E17 | Canva users | [Hands-on poster design desired in private alternative](https://www.reddit.com/r/selfhosted/comments/1xmp21h/any_valid_canva_alternative/) | Primary page/index read |
| E18 | Krita users | [Text editing friction and PSD text rasterization](https://www.reddit.com/r/krita/comments/1desk0u/) | Primary page/index read |
| E19 | Penpot | [Text metrics stale after automatic sizing](https://github.com/penpot/penpot/issues/10207) | Primary page/index read |
| E20 | Penpot | [Flex auto-sizing and token/text setters silently fail](https://github.com/penpot/penpot/issues/8520) | Primary page/index read |
| E21 | Penpot | [Image fit, crop and anchoring requested](https://github.com/penpot/penpot/issues/9965) | Primary page/index read |
| E22 | Penpot | [Component edit causes autosave failure](https://github.com/penpot/penpot/issues/12773) | Primary page/index read |
| E23 | Photopea | [Faster background removal requested; user also discusses inpainting/upscale](https://github.com/photopea/photopea/issues/5219) | Primary page/index read |
| E24 | Photopea | [Explicit opt-out from cloud AI requested](https://github.com/photopea/photopea/issues/8291) | Primary page/index read |

The same tags and URLs are in [evidence.json](evidence.json) so counts can be recomputed. No ranking derives from vendor feature checklists.

## Vendor checklist cross-check

After demand coding, cross-check only the requested task vocabulary against [Canva resize help](https://www.canva.com/help/resize/), [Canva background-removal help](https://www.canva.com/help/background-remover/), and [Photoshop non-destructive editing help](https://helpx.adobe.com/photoshop/desktop/create-manage-layers/create-layer-compositions/non-destructive-editing-techniques.html). These pages do not contribute to counts and do not authorize copied interfaces, trademarks or assets.
