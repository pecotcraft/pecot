import { When } from '@cucumber/cucumber'

import { checkFiles } from './check.js'
import type { TextRulesWorld } from './world.js'

When(/^開発者が、(?:文書|2 つの文書|コード|文書とコードのファイル|JSON と YAML|3 つのファイル|\.feature) ?を text-rules で検査する$/, async function (this: TextRulesWorld) {
  await checkFiles(this)
})

When('pecot-visual のファイルの検査が、文書を text-rules で検査する', async function (this: TextRulesWorld) {
  await checkFiles(this)
})
