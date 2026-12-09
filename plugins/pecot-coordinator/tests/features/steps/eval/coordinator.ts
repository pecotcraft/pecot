import path from 'node:path'

import { defineEvalContext } from '../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

defineEvalContext(/^coordinator が pecot-coordinator を読み込んでいる$/, (setup) => {
  setup.loadPlugin('pecot-coordinator')
  setup.addMocks(path.join(SUPPORT, 'mocks'))
})
