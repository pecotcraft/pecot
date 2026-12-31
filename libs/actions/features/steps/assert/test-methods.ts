// Scenario のタグから、実行の方法を決める
import { Before, type World } from '@cucumber/cucumber'

import { setTestMethod } from '../../support/test-methods.js'

Before({ name: 'ワークフローの式を評価する', tags: '@component' }, function (this: World) {
  setTestMethod(this, 'expression')
})

Before({ name: 'ワークフローの式を評価し、action を起動する', tags: '@component-integration' }, function (this: World) {
  setTestMethod(this, 'action')
})

Before({ name: 'runner のテストダブルでワークフローを実行する', tags: '@system' }, function (this: World) {
  setTestMethod(this, 'runner')
})

Before({ name: '実物の GitHub でワークフローを実行する', tags: '@github' }, function (this: World) {
  setTestMethod(this, 'github')
})
