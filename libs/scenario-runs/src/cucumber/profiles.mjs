import { devNull } from 'node:os'
import path from 'node:path'

const shared = import.meta.dirname

// .feature を置くディレクトリの cucumber.mjs が返す profile。default は @eval の無い Scenario を assert で判定する。
// eval は @eval の Scenario を claude plugin eval で判定する。resultsDir を省くと Allure に書かない
export function featureProfiles({ directory, resultsDir }) {
  const format = ['progress']
  const formatOptions = {}
  if (resultsDir !== undefined) {
    // allure の reporter は結果を resultsDir に書き、標準出力には何も書かない
    format.push(['allure-cucumberjs/reporter', devNull])
    Object.assign(formatOptions, { resultsDir })
  }
  const profile = (kind, tags) => ({
    import: [
      path.join(shared, 'tsx-register.mjs'),
      path.join(shared, 'layer-label.ts'),
      path.join(shared, kind, 'index.ts'),
      path.join(directory, 'steps', kind, '**/*.ts'),
    ],
    paths: [path.join(directory, '**/*.feature')],
    tags,
    format,
    formatOptions,
  })
  return { default: profile('assert', 'not @eval'), eval: profile('eval', '@eval') }
}
