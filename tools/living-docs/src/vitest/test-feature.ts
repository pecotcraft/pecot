// テストのファイルが確かめる機能の識別子を、Allure の feature のラベルで残す。書き方は .claude/rules/test-report-labels.md の「機能の指定」。
// interface-env: NX_TASK_TARGET_TARGET
import { feature } from 'allure-js-commons'
import { beforeEach } from 'vitest'

import { isAllureEnabled } from './allure-reporter.js'

export function testFeature(id: string): void {
  // reporter の無いところで呼ぶと、allure-js-commons が呼ぶたびに警告を標準出力に出す。
  if (!isAllureEnabled(process.env)) return
  beforeEach(async () => {
    await feature(id)
  })
}
