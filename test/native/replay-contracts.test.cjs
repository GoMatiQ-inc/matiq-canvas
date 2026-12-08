// Keep replay schemas and desktop gesture contracts in native qualification.
for(const file of [
 'photo-replay','photo-gradient-replay','photo-global-operation-replay',
 'photo-style-replay','photo-filter-lifetime','photo-sibling-order',
 'photo-base-mask-lifetime','photo-root-clear-lifetime','vector-journey-contract',
 'transformed-paths-contract','model-points-contract','portable-restart-contract','portable-project-contract','desktop-native-transport-contract','filter-targets-contract','desktop-qualification-workflow'
])require('../'+file+'.test.cjs');
require('../../scripts/source-qualification.test.cjs');
require('../../scripts/ci-ubuntu-mirror.test.cjs');
require('../../scripts/release-wiring.test.cjs');
