import { After, setDefaultTimeout, Status } from '@cucumber/cucumber'

import { recordAssert } from '../../commands.js'
import { REPO_ROOT, repositoryFeature } from '../run-directory.js'
import type { AssertWorld } from './world.js'

// コマンドは数分を要することがある。Cucumber.js の既定の 5 秒では足りない
setDefaultTimeout(30 * 60 * 1000)

After({ name: '実行の記録を書き込む' }, function (this: AssertWorld, { pickle, result }) {
  const feature = repositoryFeature(pickle.uri)
  if (feature === undefined || this.commands.length === 0) return
  const record = recordAssert({
    repositoryRoot: REPO_ROOT,
    feature,
    name: pickle.name,
    result: result?.status === Status.PASSED ? 'passed' : 'failed',
    commands: this.commands,
    executedAt: this.startedAt,
  })
  if (record !== undefined) this.attach(JSON.stringify(record, undefined, 2), { mediaType: 'application/json', fileName: '実行の記録' })
})
