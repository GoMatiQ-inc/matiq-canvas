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
The generated ONNX model, independent float reference files and conversion
metadata must match the retained pinned conversion. Weights and export runtimes
are neither committed nor bundled with Canvas.

CI retains the 150-second SAM inference check, then runs the complete
`test/models/*.test.cjs` suite sequentially with a 1200-second outer limit.
This full-suite envelope matches the bounded four-package qualification route;
it does not increase individual test deadlines or weaken consent, license,
integrity, cancellation or pixel checks. All four model roots and the current
native worker are also passed to both actual desktop journeys. Models remain
optional user imports; this CI acquisition does not install them into an app.

### Reference-output mismatch diagnostics

Acquisition still rejects any different SHA-256 for the synthetic PyTorch
reference output, including a one-ULP difference. On that failure only, it writes
`reference-diagnostic.json` beside the bounded `realesrgan-export.log`, preserving
the generated reference/input/conversion files for the existing failure-only CI
artifact. The diagnostic records actual SHA, byte count, shape/finite checks and
maximum absolute difference against `reference/realesrgan-output.f32`.
That 42,432-byte synthetic tensor is copied unchanged from the retained verified
baseline, SHA-256
`0f77908fc1b03f295acf85dcdf22bdf92dfc9736e7a2190b046e1717ed1f2df0`;
it contains no model weights or user image data.

The existing runtime comparison bound `<3e-5` is reported as diagnostic context
only; it is not an acquisition acceptance criterion. Model, input, license,
notice and conversion provenance checks remain exact. Local AVX512, AVX2 and
fallback controls did not reproduce the failed CI hash; no specific CPU/kernel
cause or CI numerical difference is established without the actual failed output.
A missing/corrupt baseline or failed diagnostic write never replaces the original
integrity failure.

Diagnostic reads use a regular-file check and a bounded, no-follow descriptor
read of at most 42,433 bytes (one overflow byte). The canonical baseline must be
a regular file of exactly 42,432 bytes before it is opened. Oversized or
nonregular generated output produces metadata only (`rawRead:false`, size/type,
no SHA or numeric difference); its raw bytes are not read or deleted.
