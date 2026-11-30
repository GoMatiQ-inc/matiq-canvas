# Canvas

Local design documents with non-destructive image editing, planned as one implementation for a standalone desktop app and an installable MatiQ Solutions package.

**Current milestone: interactive renderer prototype for standalone and hosted Solutions review. Production native behavior remains unimplemented and unapproved.**

- [Evidence, ranking and source ledger](docs/phase-0-evidence.md)
- [Architecture and project decisions](docs/phase-0-design.md)
- [Qualification and delivery gates](docs/phase-0-qualification.md)

The desktop integration targets the current [MatiQ Solutions SDK 0.1.7](https://github.com/GoMatiQ-inc/matiq-solutions/blob/main/packages/sdk/README.md). This is separate from the Go MatiQ platform feature SDK. The Electron shell remains the host; a Rust image engine is proposed behind its existing adapter.

## License

Publicly available, source-available software under the MatiQ No-Sale License, whose approved text is in [LICENSE](LICENSE). Personal and internal business use are allowed. Paid resale, paid access, paid hosted subscriptions and paid bundling of the software are prohibited. Charging for work products created using the software is permitted by the license. This is not an OSI open-source license. Retain [NOTICE](NOTICE). Third-party components keep their own licenses.

## Approval sequence

Review the repository-owned renderer prototype inside the exact SDK standalone and Solutions shells. The Phase 0 documents are supporting research; they are not an additional approval checkpoint. Explicit approval of both previews is required before production behavior. Feedback alone is not approval. Generated exports stay ignored; the suite holds repository metadata only.

## Reuse the prototype

Use Node >=22.12 and the released SDK 0.1.7 dependencies in package.json. Build against a registered Solutions checkout:

```sh
npm run prototype -- --suite /path/to/matiq-solutions
```

Set `MATIQ_SOLUTIONS_PROTOTYPE` to reuse that checkout. Restore local mappings for every existing registered tool before building the full suite. Generated `.prototype/` output and local mappings are ignored. The SDK supplies both shared shells, assets and the production setup presentation helper. `src/` is the one reusable renderer; `prototype/bridge.js` supplies simulated native operations and separate standalone/hosted browser state. `src/tool.cjs` fails visibly because native behavior has not been authorized.

Open the generated suite index, choose Canvas through Marketplace, explicitly install the demo, then Open. Standalone uses `tools/com.matiq.canvas/index.html?mode=standalone`. Every settings section must be reviewed on first Open. Preview scenarios include denied storage, restart/resume, failed save and safe quit. This tool does not record.

The preview supports authored template selection, replacing original SVG demo artwork, a simulated background mask/model install, exposure/saturation preview, mask paint overlay, editable headline/font, brand palette, story resizing, undo/redo, browser-local recovery and simulated PNG/print-PDF export. Native files, ML inference, float compositor, PDF/X-4 encoding and OS grants are not implemented. The unchanged suite prototype resets its demonstration installed-app list on full page reload; Canvas setup and project draft still resume from browser storage after reopening.

Run the focused prototype tests against an authorized served SDK export:

```sh
CANVAS_PREVIEW_URL=https://your-authorized-preview/path/to/export npm run test:prototype
```

Tests use isolated temporary browser profiles with finite timeouts and verify their owned browser processes are gone before removing profiles. Browser checks qualify the interaction prototype, not native artifacts. Native qualification follows approval.
