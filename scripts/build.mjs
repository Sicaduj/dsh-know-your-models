import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const rootDir = fileURLToPath(new URL('..', import.meta.url))

await build({
  absWorkingDir: rootDir,
  entryPoints: ['src/host/index.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: 'index.js',
  external: ['@deepseek-ai/dsh-llm-pi-ai/*'],
  legalComments: 'none',
})

await build({
  absWorkingDir: rootDir,
  entryPoints: ['src/client/index.js'],
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: ['es2022'],
  outfile: 'client.js',
  external: ['react', 'react/jsx-runtime'],
  legalComments: 'none',
  banner: {
    js: "window.__ModuleLoader__.load({ id: 'dsh-model-discovery-metadata', factory: function(require) { var module = { exports: {} }; var exports = module.exports;",
  },
  footer: {
    js: 'return module.exports; } });',
  },
})
