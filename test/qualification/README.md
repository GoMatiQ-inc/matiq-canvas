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
