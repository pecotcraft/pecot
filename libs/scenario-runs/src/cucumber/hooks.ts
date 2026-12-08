import { After, setDefaultTimeout, Status } from '@cucumber/cucumber'

import { recordCuj } from '../commands.js'
import { REPO_ROOT } from './world.js'
import type { ScenarioWorld } from './world.js'

// 子のセッションは数分を要する。Cucumber.js の既定の 5 秒では足りない
setDefaultTimeout(30 * 60 * 1000)

After({ name: '実行の記録を書き込む' }, function (this: ScenarioWorld, { pickle, result }) {
  if (this.streamFile === undefined && this.commands.length === 0) {
    return
  }
  const record = recordCuj({
    repositoryRoot: REPO_ROOT,
    scenario: pickle.uri,
    result: result?.status === Status.PASSED ? 'passed' : 'failed',
    stream: this.streamFile,
    commands: this.commands,
    executedAt: this.startedAt,
  })
  this.attach(JSON.stringify(record, undefined, 2), { mediaType: 'application/json', fileName: '実行の記録' })
})
