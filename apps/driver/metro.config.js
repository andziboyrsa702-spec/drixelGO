const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.projectRoot = projectRoot;
config.server = {
  ...config.server,
  unstable_serverRoot: projectRoot,
};
config.watchFolders = [
  path.resolve(monorepoRoot, 'packages/shared'),
  path.resolve(monorepoRoot, 'node_modules'),
];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];
config.resolver.extraNodeModules = {
  '@drixgo/shared': path.resolve(monorepoRoot, 'packages/shared/src'),
};
config.resolver.sourceExts = [...new Set([...config.resolver.sourceExts, 'cjs'])];
config.resolver.unstable_enablePackageExports = false;

module.exports = config;
