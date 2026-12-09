/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { existsSync } from 'node:fs'

import { After, Before, setDefaultTimeout, Status } from '@cucumber/cucumber'
import { PickleStepType } from '@cucumber/messages'

import { recordCuj } from '../commands.js'
import { createdItems } from '../domain/stream.js'
import { closeCreated } from '../infra/sandbox-snapshot.js'
import { REPO_ROOT } from './world.js'
import type { ScenarioWorld } from './world.js'

// 試験のスレッドと本番の作業の観測は、記録を取るスレッドの答えを待つ。Cucumber.js の既定の 5 秒では足りない
setDefaultTimeout(120 * 60 * 1000)

Before({ name: 'Scenario の名前と Given の文を読む' }, function (this: ScenarioWorld, { pickle }) {
  this.scenarioName = pickle.name
  this.featureUri = pickle.uri
  this.givenTexts.push(...pickle.steps.filter(step => step.type === PickleStepType.CONTEXT).map(step => step.text))
})

After({ name: '実行の記録を書き込む' }, function (this: ScenarioWorld, { pickle, result }) {
  if (this.streamFile === undefined && this.commands.length === 0) {
    return
  }
  // セッションを読めなかったときと、観測する場面がまだ無いときは、記録する中身が無い
  if ((this.streamFile !== undefined && !existsSync(this.streamFile)) || result?.status === Status.SKIPPED) {
    return
  }
  const isPassed = result?.status === Status.PASSED && this.cleanupFailure === undefined
  const record = recordCuj({
    repositoryRoot: REPO_ROOT,
    scenario: pickle.uri,
    result: isPassed ? 'passed' : 'failed',
    stream: this.streamFile,
    commands: this.commands,
    executedAt: this.startedAt,
  })
  this.attach(JSON.stringify(record, undefined, 2), { mediaType: 'application/json', fileName: '実行の記録' })
})

// After は定義の逆の順に動く。記録より先に片付け、接頭辞の無い書き込みを記録の結果に入れる
After({ name: '検証用の書き込みを片付ける' }, async function (this: ScenarioWorld) {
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
