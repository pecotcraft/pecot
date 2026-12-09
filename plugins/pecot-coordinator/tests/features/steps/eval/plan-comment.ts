import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

defineEvalContext(/^利用者が claude\.ai のプロジェクトの coordinator で (\S+) を読み込んでいる$/, (setup, [plugin = '']) => {
  setup.loadPlugin(plugin)
  setup.addScaffold('coordinator', readFileSync(path.join(SUPPORT, 'scaffold', 'coordinator.sh'), 'utf8'))
})

defineEvalContext(/^スレッドが Issue #13 に ## Story と ## Rules を持つ計画のコメントを投稿し、承認のカードを提示して待っている$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks'))
})
