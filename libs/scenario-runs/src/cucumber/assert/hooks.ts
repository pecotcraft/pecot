import { After, setDefaultTimeout, Status } from '@cucumber/cucumber'

import { recordAssert } from '../../commands.js'
import { REPO_ROOT, repositoryFeature } from '../run-directory.js'
import type { AssertWorld } from './world.js'

// step は、記録を取るスレッドの答えを待つ。Cucumber.js の既定の 5 秒では足りない
setDefaultTimeout(120 * 60 * 1000)

After({ name: '実行の記録を書き込む' }, function (this: AssertWorld, { pickle, result }) {
  const feature = repositoryFeature(pickle.uri)
  if (feature === undefined || this.commands.length === 0) return
  const isPassed = result?.status === Status.PASSED && this.cleanupFailure === undefined
  const record = recordAssert({
    repositoryRoot: REPO_ROOT,
    feature,
    name: pickle.name,
    result: isPassed ? 'passed' : 'failed',
    commands: this.commands,
    executedAt: this.startedAt,
  })
  if (record !== undefined) this.attach(JSON.stringify(record, undefined, 2), { mediaType: 'application/json', fileName: '実行の記録' })
})

// After は定義の逆の順に動く。記録より先に、検証用の書き込みを片付ける
After({ name: '検証用の書き込みを片付ける' }, async function (this: AssertWorld) {
  for (const close of this.afterScenario) await close()
})
