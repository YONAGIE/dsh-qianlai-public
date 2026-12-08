// 使用 esbuild 将模块化 TypeScript 前端（client/index.ts 及 10 个子模块 + RPC 共享契约）
// 单文件打包为 DSH 浏览器模块格式 `lib/client.js`（零运行时外部依赖，仅保留宿主的 react/jsx-runtime）。
import { copyFileSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

function loadEsbuild() {
  const pkgReq = createRequire(import.meta.url)
  try {
    return pkgReq('esbuild')
  } catch {
    const vitestPath = pkgReq.resolve('vitest')
    const vitePath = createRequire(vitestPath).resolve('vite')
    return createRequire(vitePath)('esbuild')
  }
}

export async function buildClientBundle(rootUrl = new URL('..', import.meta.url), defines) {
  const esbuild = loadEsbuild()
  const rootDir = fileURLToPath(rootUrl)
  const resolved = defines ?? await (async () => {
    const [{ taxFields }, { taxRegionCities, taxScanCities }] = await Promise.all([
      import('../lib/onboarding-fields.js'),
      import('../lib/tax-portals.js'),
    ])
    return { taxFields, taxRegionCities, taxScanCities: taxScanCities() }
  })()
  const avatar = readFileSync(join(rootDir, 'assets/zhangjie/avatar.png')).toString('base64')
  const welcome = readFileSync(join(rootDir, 'assets/zhangjie/welcome.png')).toString('base64')
  const explain = readFileSync(join(rootDir, 'assets/zhangjie/explain.png')).toString('base64')
  const reassure = readFileSync(join(rootDir, 'assets/zhangjie/reassure.png')).toString('base64')
  const logoHorizontal = readFileSync(join(rootDir, 'assets/brand/qianlai-logo-horizontal.svg')).toString('base64')
  const logoSymbol = readFileSync(join(rootDir, 'assets/brand/qianlai-logo-symbol.svg')).toString('base64')
  const result = await esbuild.build({
    entryPoints: [join(rootDir, 'client/index.ts')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    external: ['react', 'react/jsx-runtime'],
    define: {
      __QIANLAI_AVATAR_DATA_URL__: JSON.stringify(`data:image/png;base64,${avatar}`),
      __QIANLAI_WELCOME_DATA_URL__: JSON.stringify(`data:image/png;base64,${welcome}`),
      __QIANLAI_EXPLAIN_DATA_URL__: JSON.stringify(`data:image/png;base64,${explain}`),
      __QIANLAI_REASSURE_DATA_URL__: JSON.stringify(`data:image/png;base64,${reassure}`),
      __QIANLAI_LOGO_HORIZONTAL_URL__: JSON.stringify(`data:image/svg+xml;base64,${logoHorizontal}`),
      __QIANLAI_LOGO_SYMBOL_URL__: JSON.stringify(`data:image/svg+xml;base64,${logoSymbol}`),
      __QIANLAI_TAX_REGION_CITIES__: JSON.stringify(resolved.taxRegionCities),
      __QIANLAI_TAX_FIELDS__: JSON.stringify(resolved.taxFields),
      __QIANLAI_TAX_SCAN_CITIES__: JSON.stringify(resolved.taxScanCities),
    },
  })
  const bundled = result.outputFiles[0].text
  return [
    '/* Bundled by esbuild from packages/dsh-qianlai/client/index.ts */',
    'window.__ModuleLoader__.load({',
    "  id: 'dsh-qianlai',",
    '  factory: (require) => {',
    '    const module = { exports: {} }',
    '    const exports = module.exports',
    bundled,
    '    return module.exports',
    '  },',
    '})',
    '',
  ].join('\n')
}

const isDirectEntry = process.argv[1] &&
  fileURLToPath(import.meta.url).toLowerCase() === realpathSync(process.argv[1]).toLowerCase()

if (isDirectEntry) {
  const root = new URL('..', import.meta.url)
  const output = await buildClientBundle(root)
  mkdirSync(new URL('lib/', root), { recursive: true })
  writeFileSync(new URL('lib/client.js', root), output, 'utf8')

  // Ship SheetJS CE's official full build and license without rewriting either.
  // A URL dependency is valid for source development but rejected as an archive
  // subdependency by pnpm 12's default supply-chain policy.
  const xlsxRoot = dirname(realpathSync.native(createRequire(import.meta.url).resolve('xlsx')))
  mkdirSync(new URL('lib/vendor/', root), { recursive: true })
  copyFileSync(join(xlsxRoot, 'dist/xlsx.full.min.js'), new URL('lib/vendor/xlsx.cjs', root))
  copyFileSync(join(xlsxRoot, 'LICENSE'), new URL('lib/vendor/xlsx.LICENSE', root))
}
