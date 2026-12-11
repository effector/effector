const path = require('path')
const {build} = require('esbuild')

const root = path.resolve(__dirname, '../..')
const outdir = path.join(__dirname, 'dist')

build({
  entryPoints: [path.join(__dirname, 'demo.ts')],
  outfile: path.join(outdir, 'demo.js'),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: ['es2020'],
  sourcemap: true,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': '"development"',
  },
  alias: {
    'effector/inspect': path.join(root, 'src/effector/inspect.ts'),
    'effector/inspector': path.join(root, 'src/inspector/index.ts'),
    effector: path.join(root, 'src/effector/index.ts'),
  },
}).catch(error => {
  console.error(error)
  process.exit(1)
})
