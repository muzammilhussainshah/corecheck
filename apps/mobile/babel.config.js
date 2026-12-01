module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // zod (used by @corecheck/shared) re-exports with `export * as`.
  plugins: ['@babel/plugin-transform-export-namespace-from'],
};
