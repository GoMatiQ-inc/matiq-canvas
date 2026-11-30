# Canvas

Local design documents with non-destructive image editing, planned as one implementation for a standalone desktop app and an installable MatiQ Solutions package.

**Current milestone: Phase 0 evidence and design, awaiting owner review. No application or prototype has been implemented.**

- [Evidence, ranking and source ledger](docs/phase-0-evidence.md)
- [Architecture and project decisions](docs/phase-0-design.md)
- [Qualification and delivery gates](docs/phase-0-qualification.md)

The desktop integration targets the current [MatiQ Solutions SDK 0.1.7](https://github.com/GoMatiQ-inc/matiq-solutions/blob/main/packages/sdk/README.md). This is separate from the Go MatiQ platform feature SDK. The Electron shell remains the host; a Rust image engine is proposed behind its existing adapter.

## License

Publicly available, source-available software under the MatiQ No-Sale License, whose approved text is in [LICENSE](LICENSE). Personal and internal business use are allowed. Paid resale, paid access, paid hosted subscriptions and paid bundling of the software are prohibited. Charging for work products created using the software is permitted by the license. This is not an OSI open-source license. Retain [NOTICE](NOTICE). Third-party components keep their own licenses.

## Approval sequence

Review Phase 0 before any app code. Next, review a repository-owned renderer prototype inside the exact SDK standalone and Solutions shells. Explicit approval of both previews is required before production behavior. Feedback alone is not approval. Generated exports stay ignored; the suite holds repository metadata only.
