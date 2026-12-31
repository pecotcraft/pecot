import { devNull } from 'node:os'
import path from 'node:path'

import { scenarioIdentityListener } from './scenario-identity-listener.mjs'
import { takeTestLevelTags } from './test-levels.mjs'

const shared = import.meta.dirname

// .feature を置くディレクトリの cucumber.mjs が返す profile。default は @eval の無い Scenario を assert で判定する。
// eval は @eval の Scenario を claude plugin eval で判定する。resultsDir を省くと Allure に書かない。parallel は default の同時に流す数
export function featureProfiles({ directory, resultsDir, parallel }) {
  const format = ['progress']
  const formatOptions = {}
  if (resultsDir !== undefined) {
    // allure の reporter は結果を resultsDir に書き、標準出力には何も書かない
    format.push(['allure-cucumberjs/reporter', devNull])
    Object.assign(formatOptions, { resultsDir, listeners: [scenarioIdentityListener] })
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
  const levels = takeTestLevelTags()
  const assert = profile('assert', levels === '' ? 'not @eval' : `not @eval and ${levels}`)
  return { default: parallel === undefined ? assert : { ...assert, parallel }, eval: profile('eval', '@eval') }
}
