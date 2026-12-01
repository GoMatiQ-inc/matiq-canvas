# Native integration in development

Canvas reuses PhotoCraft's automation, compositor, codecs and color engine at the exact commit in `engine/Cargo.toml` and `Cargo.lock`. The root MatiQ No-Sale License governs Canvas-owned code; upstream code keeps its original license and attribution in `licenses/` and `NOTICE`. This is publicly available, source-available software.

Build with Rust 1.95 and a compatible C/C++ toolchain: `npm run build:native`. `CARGO_TARGET_DIR` reuses a compatible existing Cargo target. `-- --debug` stages a development engine. Run these commands under the development host's storage guard. The script stages one native executable under ignored `native/bin/<platform>-<arch>/`; the standalone app and suite package use that same resource through the SDK's package-from-app workflow.

Set `CANVAS_NATIVE_ENGINE` to the built executable and run `npm run test:native`. These tests require the real worker. They cover float compositing against an independent sRGB reference, native painted masks, editable checkpoint reopen, crop, SDK setup enforcement, dirty-state protection, atomic storage recovery and process-transport failure handling. Adapter tests use a host fixture and do not qualify an installed desktop shell.

The first connected native Photo path handles exposure adjustments, painted masks and nondestructive crop in sRGB float documents. Originals above 4096 pixels per side and other retained edit types fail visibly during Apply until their native integration is qualified. The renderer's other Photo controls remain prototype behavior. The approved prototype is preserved by the `canvas-prototype-approved-20261130` tag and its existing review artifacts.

Optional SAM 2.1 files are never bundled or downloaded by tests. `models/sam2.1-tiny.json` pins a qualification candidate, not an approved production installer. After explicit acquisition, set `CANVAS_SAM2_ROOT` to its verified directory and run `npm run test:local-model`. The test evaluates a known foreground and must exceed 0.95 mask intersection-over-union. Real photograph quality, conversion licensing provenance and the production installation/selection UI still require qualification.

No standalone installer, suite package, native OS integration or PDF/X-4 output is qualified by these development tests. Final shipping also requires the exact changed source to pass both native shells and the existing release/update checks.

## Dependency notices

`licenses/native/components.json` records the currently collected target, Cargo lock hash, component versions, source and notice-text hashes. `LICENSE-TEXTS.txt` retains the original texts, including vendored notices. Exact-commit supplements in `licenses/native-supplements/` cover license files omitted by published crate archives; their sources and hashes are in `licenses/native-license-sources.json`. Other target closures still require collection and review before redistribution.

Generate target-filtered Cargo metadata with `cargo metadata --manifest-path native/engine/Cargo.toml --locked --filter-platform <target> --format-version 1`, save it outside tracked source, then run `python3 scripts/native-notices.py --metadata <file> --target <target>`. This reads installed sources and pinned supplements; it downloads nothing and fails on missing texts or changed supplements. The model conversion provenance remains a separate gate.
