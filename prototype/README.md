# Canvas renderer prototype

The SDK 0.1.7 builds the actual src/ renderer with prototype/bridge.js, using its exact shared standalone and hosted shells. The bridge simulates native operations and persists only demo browser state, separately for each mode. No weights, OS permissions, accounts or native project files are created.

The tool-owned setup-steps.json is passed to the existing production mountSetup helper through the simulated desktop bridge. Its command boundary enforces incomplete setup, selected print prerequisites and explicit model-install consent. Production createSetup integration will follow approval, not a second setup implementation.

Review both forms before applying the design. approval.json stays draft. Never infer approval from feedback or passing tests. See the root README for build and test instructions.

Original sample artwork in src/assets is authored for this project and distributed under the repository license. Shared fonts and branding come from the SDK shell and retain their licenses.

The revised renderer has document objects and independent pages, a full editing toolbar, direct manipulation, nested image stacks, brand management, assets/components and project organization. Its model is in src/model.mjs; src/editor.mjs owns editor interactions and src/app.js composes the tool-owned workspaces. Shared SDK shell/setup files remain unchanged. Browser approximations are not native correctness evidence.
