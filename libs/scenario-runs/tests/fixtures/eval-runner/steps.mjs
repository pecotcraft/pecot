// 実行した Scenario の .feature のパスを記録し、どの step も成功させる
import { appendFileSync } from 'node:fs'
import path from 'node:path'

import { Before, Given, Then, When } from '@cucumber/cucumber'

Before(function ({ pickle }) {
  appendFileSync(path.join(import.meta.dirname, 'executed.txt'), `${pickle.uri}\n`)
})

Given('作業のブランチに commit がある', function () {})
Given('計画がある', function () {})
When('利用者が PR を作るよう頼む', function (_request) {})
Then('PR が作られる', function () {})
