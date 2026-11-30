# Canvas

Local design documents with non-destructive image editing, planned as one implementation for a standalone desktop app and an installable MatiQ Solutions package.

**Current milestone: interactive renderer prototype for standalone and hosted Solutions review. Production native behavior remains unimplemented and unapproved.**

- [Evidence, ranking and source ledger](docs/phase-0-evidence.md)
- [Architecture and project decisions](docs/phase-0-design.md)
- [Qualification and delivery gates](docs/phase-0-qualification.md)
- [Video/repository inspection and actual reuse](docs/reuse.md)
- [Complete capability contract and remaining work](docs/capabilities.md)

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

The expanded preview has a 16-tool editing toolbar; canvas selection, drag/resize/rotation and keyboard transforms; editable text, shapes, paths and brush strokes; visibility, locks, reordering, grouping, resize constraints and group auto-layout; independent pages and reusable local components. Brands is a separate management workspace for multiple identities, logo variants, named palettes, typography roles, assets, guidelines and branded templates. Double-click images to open their own pixel/retouch, adjustment and mask stack, with crop, clone/heal, curves/levels and other adjustment controls. Browser previews show the interaction model; native image-processing fidelity is not claimed. Native files, ML inference, float compositor, PDF/X-4 encoding and OS grants are not implemented. The unchanged suite prototype resets its demonstration installed-app list on full page reload; Canvas setup and project draft still resume from browser storage after reopening.

Run the focused prototype tests against an authorized served SDK export:

```sh
CANVAS_PREVIEW_URL=https://your-authorized-preview/path/to/export npm run test:prototype
```

Tests use isolated temporary browser profiles with finite timeouts and verify their owned browser processes are gone before removing profiles. Browser checks qualify the interaction prototype, not native artifacts. Native qualification follows approval.

## Prototype limitations

Content-aware fill records a reversible simulated request. Healing, sharpening, RAW development, color adjustments and mask compositing are browser approximations or explicit native-operation simulations, not qualified algorithms. Imported prototype images are limited to 1.5 MB for browser storage. Components create editable instances; synchronized master/override propagation is not implemented. Auto-layout is a small row/column subset; it is not full CSS Flexbox conformance. RAW/PSD/PDF decoding, profile-correct compositing, native files and model inference remain behind the design-approval gate. No recording is part of Canvas.

Prototype v2 reads prior demo data without overwriting the earlier preview’s storage key. It migrates editable document content, retains legacy draft/save copies, and asks only for the newly introduced editing preference when prior setup was complete. Run `npm run test:model` for geometry, grouping/locks, resizing, migration and brand behavior; `npm run test:prototype` exercises both shells plus browser-state migration.

The repository-reuse revision adds smart snapping guides, contextual editing controls, accurate rotated geometry, grouped transforms, internal clipboard/context actions, text-on-path preview, bounded image-selection coverage with clipped painting, and explicit local brand-font import. `src/editing.mjs` includes attributed MIT adaptations from VectorCraft and PhotoCraft; upstream notices are packaged with both review forms. Local font files are limited to 2 MB and selection previews to 4 megapixels.
