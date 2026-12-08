# Native print qualification

These are synthetic development fixtures, not an alternative Canvas implementation.
They use the selected vendored print libraries. Canvas exports now use these libraries through the bundled print worker; the
fixture remains an independent synthetic regression input.

Run the retained writer regressions:

    cargo test --manifest-path vendor/designcraft/Cargo.toml -p designcraft-pdf --lib --locked

Build and generate a deterministic vector/text PDF fixture:

    cargo build --manifest-path test/qualification/print-fixture/Cargo.toml --locked
    test/qualification/print-fixture/target/debug/canvas-print-qualification /temporary/path/candidate.pdf

When CARGO_TARGET_DIR is set, use its debug/canvas-print-qualification executable.
Supply an independently acquired Kura 1.4.1 executable explicitly:

    python3 test/qualification/pdfx-checker.py --checker /path/to/kura --candidate /temporary/path/candidate.pdf --report /temporary/path/result.json

No command downloads the checker or launches a service. Kura remains a separate
AGPL development tool and is never a Canvas dependency or redistributed component.
The checker must accept the original and a legal variant without optional
BleedBox, then reject six mandatory-fault mutations. The original bytes must
remain unchanged. A passing smoke suite does not establish full standard
coverage, visual equivalence, shaping accuracy or final app qualification.

The Hayro interpreter used by one upstream color test does not apply PDF/X output
intents. That test explicitly creates an output-intent-aware proof derivative in
memory and checks its CMYK result; the derivative is not delivered as PDF/X.
The independent checker always receives the unmodified export.

Writer qualification: 144 library tests and eight checker cases pass against the
recorded source. There is no production PDF/X release claim.

Connected export proof requires pypdf 6.4.0, pypdfium2 5.0.0 and Pillow 11.3.0 in a development-only Python environment. Set CANVAS_PDF_PROOF_PYTHON to that interpreter and run npm run test:native with the actual bundled workers. These are never runtime dependencies.

## Explicit optional-model CI qualification

The development workflow acquires all four existing pinned candidates into a
create-new disposable job directory with
`node test/qualification/acquire-models.cjs --explicit-qualification-consent DESTINATION EXPORT_PYTHON`.
This is a qualification command, never app setup or package installation.
It verifies every model, license and notice against the existing model manifests.
SAM, LaMa and Depth use their existing pinned Hugging Face revisions. LaMa and
Depth license/notice copies here preserve the exact already-qualified package
bytes; their source and candidate limitations are recorded in each notice.

Real-ESRGAN uses the existing pinned upstream release checkpoint and vendored
architecture, then runs `scripts/models/export-realesrgan.py` in an isolated
CPU-only development environment from `realesrgan-export-requirements.txt`.
The generated ONNX model, reference input and conversion metadata must match the
retained pinned conversion. The independent reference output uses the bounded
raw float comparison described below. Weights and export runtimes
are neither committed nor bundled with Canvas.

CI retains the 150-second SAM inference check, then runs the complete
`test/models/*.test.cjs` suite sequentially with a 1200-second outer limit.
This full-suite envelope matches the bounded four-package qualification route;
it does not increase individual test deadlines or weaken consent, license,
integrity, cancellation or pixel checks. All four model roots and the current
native worker are also passed to both actual desktop journeys. Models remain
optional user imports; this CI acquisition does not install them into an app.

### Bounded independent reference-output qualification

The ONNX model, reference input, license, notice, weights and conversion metadata
retain their existing exact checks. The fixed synthetic baseline
`reference/realesrgan-output.f32` also remains byte-pinned at 42,432 bytes and
SHA-256 `0f77908fc1b03f295acf85dcdf22bdf92dfc9736e7a2190b046e1717ed1f2df0`.
Only the freshly generated PyTorch output is compared numerically: its exact
shape/size must be `[1,3,52,68]` / 42,432 bytes, all values must be finite, and
the maximum absolute difference of RAW float32 values must be strictly less than
the existing runtime test bound `3e-5`. No values are clamped for this check.
Acquisition records the actual fresh output SHA, fixed baseline SHA and measured
delta. It retains that fresh file for the unchanged independent ONNX/seam tests;
the baseline is never substituted or overwritten.

CI run [48050205014](https://github.com/GoMatiQ-inc/matiq-canvas/actions/runs/48050205014)
provided the regression witness: the same exact input/model/provenance produced
10,608 finite values, with 9,967 values differing and raw max difference
`2.0265579223632812e-6`. Its SHA is
`2b1d224c5e6a268eca15c8ba7a7a6d587f64d9e655408a2b146eaf7f1052741a`.
The captured 42,432-byte synthetic tensor and source/hash provenance are retained
beside the baseline. Neither contains model weights or user image data. The old
hash-only checker rejected this tensor. Local CPU-dispatch controls did not
reproduce the difference; the exact CI CPU/kernel cause remains unproven.

Rejected references still produce `reference-diagnostic.json` beside bounded
`realesrgan-export.log` for the existing failure-only CI artifact. Diagnostic
reads check regular-file type and use no-follow, nonblocking descriptors with a
42,433-byte buffer (including one overflow byte). The fixed baseline must have
exact type/size/hash. Oversized or nonregular output produces metadata only
(`rawRead:false`, size/type, no raw SHA or numeric difference); its raw bytes
are not read or deleted. A missing/corrupt baseline or diagnostic-write failure
does not mask the original failure. Nonfinite, short, long or out-of-bound
reference output remains rejected.
