import { After, Before, setDefaultTimeout, Status } from '@cucumber/cucumber'

import { recordAssert } from '../../commands.js'
import { createdItems } from '../../domain/stream.js'
import { closeCreated } from '../../infra/sandbox-snapshot.js'
import { REPO_ROOT, repositoryFeature } from '../run-directory.js'
import type { AssertWorld } from './world.js'

// 試験のスレッドは、記録を取るスレッドの答えを待つ。Cucumber.js の既定の 5 秒では足りない
setDefaultTimeout(120 * 60 * 1000)

Before({ name: 'Scenario の名前を読む' }, function (this: AssertWorld, { pickle }) {
  this.scenarioName = pickle.name
  this.featureUri = pickle.uri
})

After({ name: '実行の記録を書き込む' }, function (this: AssertWorld, { pickle, result }) {
  const feature = repositoryFeature(pickle.uri)
  if (feature === undefined || (this.streamFile === undefined && this.commands.length === 0)) return
  const isPassed = result?.status === Status.PASSED && this.cleanupFailure === undefined
  const record = recordAssert({
    repositoryRoot: REPO_ROOT,
    feature,
    name: pickle.name,
    result: isPassed ? 'passed' : 'failed',
    commands: this.commands,
    stream: this.streamFile === undefined ? undefined : this.lines,
    executedAt: this.startedAt,
  })
  if (record !== undefined) this.attach(JSON.stringify(record, undefined, 2), { mediaType: 'application/json', fileName: '実行の記録' })
})

// After は定義の逆の順に動く。記録より先に片付け、接頭辞の無い書き込みを記録の結果に入れる
After({ name: '検証用の書き込みを片付ける' }, async function (this: AssertWorld) {
  for (const close of this.afterScenario) await close()
  const target = this.sandbox
  if (target === undefined) {
    return
  }
  const created = createdItems(this.lines)
  const unprefixed = created.filter(item => !item.title.includes(target.titlePrefix))
  const failures = created.length === 0 ? [] : await closeCreated(this.bridge, target, created)
  this.attach(JSON.stringify({ closed: created, failures }, undefined, 2), { mediaType: 'application/json', fileName: '検証用の片付け' })
  if (unprefixed.length === 0) {
    return
  }

  this.cleanupFailure = `題に ${target.titlePrefix} の無い書き込みがあります: ${unprefixed.map(item => `#${String(item.number)} ${item.title}`).join(', ')}`
  throw new Error(this.cleanupFailure)
})
