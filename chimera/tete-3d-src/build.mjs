import * as esbuild from 'esbuild';
await esbuild.build({
  entryPoints: ['src/head3d.ts'], bundle: true, format: 'iife', minify: true, target: 'es2020',
  outfile: process.argv[2], nodePaths: ['/home/claude/build/node_modules'], legalComments: 'eof',
  plugins: [{ name: 'no-wasm-url', setup(b) {
    b.onResolve({ filter: /\.wasm\?url$/ }, a => ({ path: a.path, namespace: 'stub' }));
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default ""', loader: 'js' }));
  } }],
  logLevel: 'warning',
});
