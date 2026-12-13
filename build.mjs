import * as esbuild from 'esbuild';

await esbuild.build({
  entryPoints: ['game.js'],
  bundle: true,
  format: 'iife',
  target: ['es2019'],
  minify: true,
  legalComments: 'none',
  outfile: 'game.bundle.js',
  logLevel: 'info',
});
