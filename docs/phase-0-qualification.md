> Current milestone: the R9 prototype is explicitly approved and production work is authorized. Native development and both Linux desktop shells have passing scoped evidence. Exact release artifacts, complete independent oracles and target installation remain release gates. The original gate definitions below retain their qualification requirements.

# Canvas — qualification and delivery gates

Status: production implementation and qualification in progress. Scoped results do not establish feature completeness or qualify a release. This document defines the evidence required for those claims.

## Gate order

1. Phase 0 discovery: completed as historical research; superseded by explicit R9 prototype approval and production authorization.
2. Prototype: use the actual tool renderer and qualified SDK 0.1.9 shared standalone/hosted shell with simulated native operations. Source and bridge stay here; register metadata in the existing Solutions prototype. Review mandatory setup in both forms, dismissal/resume, denied folder access, skipped optional models, safe restart, unified settings, nested image layers, resize and export states. Deliver working previews through the existing private review service. No production operation is implied by a simulated result.
3. Explicit design approval: require the owner's instruction approving both previews. Comments, form defaults, Phase 0 acceptance and passing tests do not constitute design approval. SDK prototype approve/check records must match the exact reviewed sources and shell. Changes invalidate the applicable approval.
4. One production vertical slice: template → replace local photo → explicitly installed local background-selection model → adjustment with painted mask → editable brand headline → auto-layout story variant → PNG and independently qualified print PDF/X-4. Include durable save/reopen, undo, setup enforcement, cancellation and safe quit. The owner authorized continued editing, native and print integration while remaining independent oracles are resolved; those unresolved oracles still block their release claims.
5. Remaining v1 capabilities: prioritize with the research ledger, one complete capability at a time, each with its own importer/render/round-trip/performance gates.
6. Release: qualify exact standalone and suite artifacts on each claimed target, then publish immutable artifacts and marketplace metadata. Install and verify on the owner-agreed target. No target selection or native installation has happened in Phase 0.

## Oracle matrix

| Area | Required evidence | Limits and failure policy |
|---|---|---|
| SVG/vector | Pinned resvg corpus references plus supported SVG2/WPT cases | resvg is a reference implementation, not proof of all SVG2; unknown resources/features surface visibly |
| Text | HarfBuzz fixture glyph IDs, clusters/advances with declared tolerance; pinned Unicode bidi/linebreak tests | Pin test data to the engine Unicode version; add selection/caret, mixed scripts, fallback and font export cases |
| Blend/PSD | W3C formula tests; openly redistributable PSD cases against stored composite | Test profiles, blend spaces, groups, alpha and masks; psd-tools repository license alone does not prove each fixture's rights |
| GPU | Every production kernel vs independently authored slow float64 reference, seeded edge cases, NaN/zero-alpha/HDR/tile seams | No production-kernel reuse inside reference; log absolute/relative error and color metrics |
| Color | ICC transforms vs pinned lcms2, independent CIEDE2000 implementation | Use published reference data and synthetic transforms. Camera ColorChecker comparison also needs verified illumination/exposure/chart conditions; not a universal camera accuracy claim |
| PDF render | PDFium and Ghostscript raster comparisons with matching page boxes/profiles | Visual agreement does not establish PDF/X-4 conformance; check actual font/vector preservation too |
| PDF/X-4 | ISO 15930-7:2010 requirements, embedded output intent/profile, fonts, page/bleed/trim boxes, transparency/blend space and metadata, independently tested negative files | [veraPDF](https://docs.verapdf.org/validation/) covers PDF/A and PDF/UA, not a documented PDF/X-4 validator. krilla does not advertise validated PDF/X-4 output. An independent complete X-4 checker remains an unresolved capability; partial linting cannot close this gate |
| Import robustness | cargo-fuzz/libFuzzer for every parser, checked size/decompression/recursion limits; corpus regressions | Fuzz corpus and toolchains pinned; bounded jobs and cleanup; no unlicensed/personal fixtures |
| Save/recovery | Process kill during each save stage; disk full, permission revoke, worker crash, unnamed document, journal truncation, update rollback | Old saved file survives; recoverable unsaved work retained; visible failure, no fake save success |
| Setup | Standalone and suite first-open; every section, explicit skips; close/reopen; denial; prerequisites changed; backend invocation before complete | UI dismissal cannot bypass readiness; selected optional capability verified before use; correct OS host name |
| Native lifecycle | Dirty work, cancel/quit, successful save/quit, failed save/no exit; hide/show and update restart | Tool not a recorder; no capture grants. Worker shutdown finite and independently checked |
| Cross-platform | Native artifact tests and golden images on macOS, Windows and Linux with GPU vendor coverage and CPU-only | One OS/GPU pass cannot qualify another. Current upstream Mac shell evidence is not Windows/Linux evidence |
| Performance | Fixed hardware, exact build/profile, pinned fixture sizes, warm/cold p50/p95/p99 and peak memory | Targets in design document; no benchmark passes claimed from arithmetic or mocks |
| Usability | Timed first-slice tasks with real Canva and Photoshop users, compared to those tools with authorized local test files | Proposed pilot: 3 users of each background; log actions, failures and help. Small pilot is formative, not statistical proof; no participants tested yet |

Proposed image gates: exact structural counts and text/glyph layout first; deterministic CPU kernels within declared numeric tolerances (initial float tolerance 1e-5 absolute plus 1e-4 relative, per-operation review required); color-managed SDR reference cases mean ΔE2000 <=1 and p99 <=2, SSIM >=0.99. Antialiased boundaries use an explicitly generated edge mask, never a whole-image waiver. Pin [FLIP](https://github.com/NVlabs/flip) metric version and tune a threshold on approved fixtures before using it as a gate; no arbitrary universal FLIP score is asserted. No metric excuses missing objects, wrong text, wrong profiles or lost edits.

## Print qualification gap and decision

The brief's requested veraPDF oracle cannot substantiate PDF/X-4 by itself. Keep veraPDF when claiming a supported PDF/A/UA output, and require an independent X-4-specific conformance tool/test profile for print. Investigate existing authorized tooling before any purchase. No paid validator, standard purchase or new cloud validation service is authorized here. A purpose-built subset checker plus PDFium/Ghostscript can assist development but must not be sold as full compliance. If no adequate zero-cost or already-authorized verifier exists, the print workflow remains unqualified and Phase 1 cannot be declared complete. Do not quietly replace PDF/X-4 with a generic “print PDF.”

## Model and licensing gap

No production model is selected just by a repository name. Verify exact weights/conversions and license/NOTICE before exposing install, compare provider outputs to the reference, check no unexpected network traffic, cancellation and CPU memory use. RCD's GPL-3.0 reference is evidence for algorithm design, not a redistributable No-Sale component. LibRaw optional code and Ghostscript use/distribution need their own license review. Prefer keeping reference-only validators outside the distributed app. Never relicense third-party code or models under the MatiQ license.

## Final release proof

Use existing CI and signed release/update mechanisms, not new infrastructure. Build once from the approved source and qualified dependencies; derive the signed .mqt from the same standalone resources with pack-app, not a copied implementation. Test that interrupted/tampered installs retain the active version, only installed IDs update, permission increases prompt, incompatible migrations reject, dirty work blocks restart, user documents survive upgrade/uninstall and the next host opens the preserved data. Record artifact hashes, commit, dependency/model manifest, OS/hardware, installer signature and native acceptance results. Publish marketplace metadata only after the relevant native acceptance. No repeated signing/notarization during small-source debugging.

## Phase 0 completion record

Completed: bounded public demand study, countable source ledger, SDK/release inspection, architecture/defaults, setup design, scope sequencing, performance targets and qualification plan. Public source begins with the approved license/NOTICE and package metadata. Application implementation remains absent. Direct GIMP tracker coverage, exact model artifacts, PDF/X-4 conformance capability, minimum-hardware timing, native cross-platform coverage and real-user usability evidence remain explicitly unresolved. Review of this proposal permits the next prototype stage only if the owner says so; production behavior still requires separate approval of both working previews.
