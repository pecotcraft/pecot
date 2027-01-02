import { When } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { checkFiles } from './check.js'
import { CHECK_STEP, stateOf } from './state.js'

When(/^開発者が、(?:文書|2 つの文書|コード|文書とコードのファイル|JSON と YAML|3 つのファイル|\.feature) ?を text-rules で検査する$/, CHECK_STEP, async function (this: World) {
  const state = stateOf(this)
  await checkFiles(state)
})

When('pecot-visual のファイルの検査が、文書を text-rules で検査する', CHECK_STEP, async function (this: World) {
  const state = stateOf(this)
  await checkFiles(state)
})
