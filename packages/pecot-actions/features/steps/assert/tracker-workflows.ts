/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時ディレクトリの下だけに書き込む */
// Tracker に反映する、利用者のワークフローを、runner のテストダブルで実行する step
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, When, type World } from '@cucumber/cucumber'

import { SURFACE_LABEL } from '@pecot/workflow-core/domain/issue-surface-tracker.js'
import { ALERT_LABEL } from '@pecot/workflow-core/domain/security-tracker.js'
import { DEFAULT_API_VERSION } from '@pecot/workflow-core/infra/github/client.js'
import { schemaStubOption } from '../../support/developer-tree.js'
import { dispatchEvent } from '../../support/events.js'
import { publicSchema } from '../../support/public-schema.js'
import { setSchemaLog } from '../../support/received-requests.js'
import { dependabotAlertLists, dependabotPullRequests, newTracker, securityTracker, SURFACE_FILE, trackerWorkflow } from '../../support/tracker.js'
import { parseWorkflowFile } from '../../support/workflow-file.js'
import { RESPONSE_DELAY_MILLISECONDS, runOnEvent, stateOf } from './workflow-runs.js'

const DEPENDABOT_LABEL = 'dependabot-pr'
const RECORDED_FIELDS = ['repositoryId', 'title']
const ADDED_FIELD = 'body'

async function runTrackerWorkflow(world: World, source: Parameters<typeof trackerWorkflow>[0]): Promise<void> {
  const state = stateOf(world)
  state.workflow = await parseWorkflowFile('tracker.yml', trackerWorkflow(source))
  state.secrets = { ...state.secrets, BOARD_TOKEN: 'board-token' }
  await runOnEvent(world, dispatchEvent())
}

Given('リポに、判断が必要な Dependabot の PR がある', function (this: World) {
  stateOf(this).responses.push(dependabotPullRequests())
})

Given('そのリポに、Dependabot の PR の Tracker は無い', function (this: World) {
  stateOf(this).responses.push(...newTracker(DEPENDABOT_LABEL))
})

Given('リポに、GitHub の Issue の機能の一覧がある', function (this: World) {
  const items = [...RECORDED_FIELDS.map(field => `graphql:CreateIssueInput.${field}`), 'rest:POST /repos/{owner}/{repo}/issues#title']
  const sources = { graphql: 'https://docs.github.com', rest: 'https://raw.githubusercontent.com', rest_api_version: DEFAULT_API_VERSION, fetched_at: '2026-01-01T00:00:00.000Z' }
  stateOf(this).files.set(SURFACE_FILE, JSON.stringify({ sources, items }))
})

Given('リポに、セキュリティの alert の Tracker がある', function (this: World) {
  stateOf(this).responses.push(...securityTracker())
})

// Tracker の本文には、どの alert も記載しない
Given('その Tracker に記載されていない Dependabot alert がある', function (this: World) {
  stateOf(this).responses.push(...dependabotAlertLists())
})

// Given が用意しなかった応答は、alert が 1 件あり、Tracker の無いリポのものにする
When('利用者のワークフローが、セキュリティの alert の一覧を Tracker に反映する', async function (this: World) {
  stateOf(this).responses.push(...dependabotAlertLists(), ...newTracker(ALERT_LABEL))
  await runTrackerWorkflow(this, 'security')
})

When('利用者のワークフローが、Dependabot の PR の一覧を Tracker に反映する', async function (this: World) {
  await runTrackerWorkflow(this, 'dependabot')
})

When('利用者のワークフローが、GitHub の Issue の機能の変更を Tracker に反映する', async function (this: World) {
  const state = stateOf(this)
  const [schema, log] = [path.join(state.root, 'schema-stub.json'), path.join(state.root, 'schema-requests.jsonl')]
  writeFileSync(schema, JSON.stringify(publicSchema([...RECORDED_FIELDS, ADDED_FIELD])))
  setSchemaLog(this, log)
  state.nodeOptions = schemaStubOption(schema, { log, delayMilliseconds: RESPONSE_DELAY_MILLISECONDS })
  state.responses.push(...newTracker(SURFACE_LABEL))
  await runTrackerWorkflow(this, 'issue-surface')
})
