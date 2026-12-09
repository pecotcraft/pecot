import path from 'node:path'

import { defineEvalContext } from '../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

defineEvalContext(/^ボードに Ready の Issue が無く、動いているスレッドと開いている PR も無い$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-epic-request'))
})
