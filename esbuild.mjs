// Bundles the plugin into a single CommonJS file. Hyper loads the same file in
// the Electron main process and in the renderer, so everything the host
// provides (electron, react) stays external.
import {build, context} from 'esbuild';

const options = {
  entryPoints: ['src/index.ts'],
  outfile: 'dist/index.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron', 'react', 'react-dom'],
  sourcemap: 'inline',
  logLevel: 'info'
};

if (process.argv.includes('--watch')) {
  const ctx = await context(options);
  await ctx.watch();
} else {
  await build(options);
}
