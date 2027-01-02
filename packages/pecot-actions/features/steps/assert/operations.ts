// 利用者とスキルの操作で、ワークフローを実行する step。実行の方法は、Scenario のテストレベルで決まる
import { Given, Then, When, type World } from '@cucumber/cucumber'

import { closePrerequisite, createOpenPull, installWorkflow, MERGE_TIMEOUT, pushCommit, requestReview, requireNotReviewed, requireVariable, requirePullSynced, startAttach, startBranch, startMerge, startOperation, startPull, startRender, startSettings, startStack, startSync, startWaitingPull } from '../../../../../tools/scenario-runs/src/cucumber-github/workflows.js'
import { commentEvent, CONTRIBUTOR, DEPENDABOT, dispatchEvent, issueClosedEvent, MAINTAINER, pullRequestEvent, pullRequestFactsOf, READER } from '../../support/events.js'
import type { EventFactory } from '../../support/events.js'
import { ATTACH_BRANCH, ISSUE, PARENT_PULL_REQUEST, PULL_REQUEST, RENDER_BRANCH, TASK_BRANCH } from '../../support/repository-responses.js'
import { SANDBOX_TIMEOUT, sandboxWorldOf, testMethodOf } from '../../support/test-methods.js'
import { templateOf } from '../../support/workflow-file.js'
import { placeTemplate, receiveEvent, registerApp, requireJob, runGithubOpsAction } from './workflow-conditions.js'
import { FIELD_OPTIONS, finishManually, NEW_FIELDS, placeWorkflow, prepareRepositorySettings, prepareWorkflowSetup, pushAfterComment, requireAppRegistered, requireConcurrentSync, requireReviewed, runOnEvent, startManualSync, startOtherSync, startWaitingSync } from './workflow-runs.js'

const DEPENDABOT_BRANCH = 'dependabot/npm_and_yarn/x'
const RENOVATE = 'renovate[bot]'

async function start(world: World, create: EventFactory): Promise<void> {
  const method = testMethodOf(world)
  if (method === 'runner') {
    await runOnEvent(world, create)
    return
  }
  receiveEvent(world, create)
  if (method === 'action') await runGithubOpsAction(world)
}

// Given

Given(/^利用者のリポに、(ボードの同期|GitHub の操作|引き継ぎ|自動レビュー)のワークフローがある$/, { timeout: SANDBOX_TIMEOUT }, async function (this: World, name: string) {
  const template = templateOf(name)
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await installWorkflow(sandbox, template)
    return
  }
  if (testMethodOf(this) === 'runner') await placeWorkflow(this, `${template}.yml`)
  else placeTemplate(this, template)
})

Given('GitHub App の設定が登録されている', function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    requireVariable(sandbox, 'PECOT_WORKFLOW_APP_CLIENT_ID')
    return
  }
  if (testMethodOf(this) === 'runner') requireAppRegistered(this)
  else registerApp(this)
})

Given(/^(?:開いている|人の作成した) PR がある$/, async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await createOpenPull(sandbox)
    return
  }
  const { author, state } = pullRequestFactsOf(this)
  if (state !== 'open' || author.type !== 'User') throw new Error('PR が、人の作成した開いている PR ではありません')
})

Given('下書きの PR がある', function (this: World) {
  pullRequestFactsOf(this).isDraft = true
})

Given('閉じた PR がある', function (this: World) {
  pullRequestFactsOf(this).state = 'closed'
})

Given('fork のリポのブランチの PR がある', function (this: World) {
  pullRequestFactsOf(this).forkOwner = CONTRIBUTOR
})

function setBot(world: World, login: string): void {
  pullRequestFactsOf(world).author = { type: 'Bot', login }
}

Given('bot の作成した PR がある', function (this: World) {
  setBot(this, DEPENDABOT)
  pullRequestFactsOf(this).branch = DEPENDABOT_BRANCH
})

Given('`{word}` の作成した PR がある', function (this: World, login: string) {
  setBot(this, login)
})

Given('手動で開始したボードの同期が、実行中になっている', async function (this: World) {
  await startManualSync(this)
})

Given('PR の作成で開始したボードの同期が、待機中になっている', { timeout: SANDBOX_TIMEOUT }, async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await startWaitingPull(sandbox)
    return
  }
  startWaitingSync(this)
})

// When

When('利用者が、PR を作成する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startPull(sandbox)
    return
  }
  await start(this, pullRequestEvent('opened', MAINTAINER, pullRequestFactsOf(this)))
})

When('利用者が、別の PR を作成する', async function (this: World) {
  await startOtherSync(this)
})

When('利用者が、下書きの PR を作成する', async function (this: World) {
  const pull = pullRequestFactsOf(this)
  pull.isDraft = true
  await start(this, pullRequestEvent('opened', MAINTAINER, pull))
})

When('外部の人が、fork のリポから PR を作成する', async function (this: World) {
  const pull = pullRequestFactsOf(this)
  Object.assign(pull, { forkOwner: CONTRIBUTOR, author: { type: 'User', login: CONTRIBUTOR } })
  await start(this, pullRequestEvent('opened', CONTRIBUTOR, pull))
})

When('Dependabot が、PR を作成する', async function (this: World) {
  setBot(this, DEPENDABOT)
  const pull = pullRequestFactsOf(this)
  pull.branch = DEPENDABOT_BRANCH
  await start(this, pullRequestEvent('opened', DEPENDABOT, pull))
})

When('Renovate が、PR を作成する', async function (this: World) {
  setBot(this, RENOVATE)
  await start(this, pullRequestEvent('opened', RENOVATE, pullRequestFactsOf(this)))
})

When('利用者が、その PR をレビュー可能にする', async function (this: World) {
  const pull = pullRequestFactsOf(this)
  pull.isDraft = false
  await start(this, pullRequestEvent('ready_for_review', MAINTAINER, pull))
})

When('利用者が、その PR のブランチに commit を push する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    pushCommit(sandbox)
    return
  }
  await start(this, pullRequestEvent('synchronize', MAINTAINER, pullRequestFactsOf(this)))
})

async function merge(world: World): Promise<void> {
  const sandbox = sandboxWorldOf(world)
  if (sandbox !== undefined) {
    await startMerge(sandbox)
    return
  }
  await start(world, pullRequestEvent('closed', MAINTAINER, pullRequestFactsOf(world)))
}

When(/^利用者が、(?:その )?PR をマージする$/, { timeout: MERGE_TIMEOUT }, async function (this: World) {
  await merge(this)
})

When('利用者が、ブランチ `{word}` の PR をマージする', { timeout: MERGE_TIMEOUT }, async function (this: World, branch: string) {
  const pull = pullRequestFactsOf(this)
  if (pull.branch !== branch) throw new Error(`用意した PR のブランチが、${branch} でなく ${pull.branch} です`)
  await merge(this)
})

When('利用者のワークフローが、その PR を指定して `session-finish` を実行する', async function (this: World) {
  await finishManually(this)
})

When(/^(書き込みの権限を持つ人|読み取りの権限だけを持つ人)が、その PR に `(.+)` とコメントする$/, async function (this: World, person: string, body: string) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requestReview(sandbox, body)
    return
  }
  await start(this, person === '書き込みの権限を持つ人' ? commentEvent(MAINTAINER, 'MEMBER', body) : commentEvent(READER, 'COLLABORATOR', body))
})

When('利用者が、レビューが開始される前に、その PR のブランチに commit を push する', async function (this: World) {
  pushAfterComment(this)
  await start(this, commentEvent(MAINTAINER, 'MEMBER', '@pecotbot review'))
})

When('利用者が、#{int} を閉じる', async function (this: World, number: number) {
  await start(this, issueClosedEvent(number))
})

When('利用者が、前提の Issue を PR 無しで閉じる', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    closePrerequisite(sandbox)
    return
  }
  await start(this, issueClosedEvent(ISSUE))
})

When('利用者が、ボードの同期を手動で開始する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startSync(sandbox)
    return
  }
  await start(this, dispatchEvent())
})

async function operate(world: World, operation: string, parameters: string): Promise<void> {
  await start(world, dispatchEvent({ operation, params: parameters }))
}

When('スキルが、導入の設定を診断する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startOperation(sandbox, 'workflow-doctor', {})
    return
  }
  if (testMethodOf(this) === 'runner') prepareWorkflowSetup(this)
  await operate(this, 'workflow-doctor', '{}')
})

When('スキルが、Issue のブランチを作成する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startBranch(sandbox)
    return
  }
  await operate(this, 'link-branch', JSON.stringify({ issue: ISSUE, branch: TASK_BRANCH }))
})

When('スキルが、JSON でない引数で、Issue のブランチを作成する', async function (this: World) {
  await operate(this, 'link-branch', '{issue:')
})

When('スキルが、Markdown を描画する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startRender(sandbox)
    return
  }
  await operate(this, 'markdown-render', JSON.stringify({ branch: RENDER_BRANCH }))
})

When('スキルが、親と子の PR をスタックに登録する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startStack(sandbox)
    return
  }
  await operate(this, 'stack-register', JSON.stringify({ pr: PULL_REQUEST, parent_pr: PARENT_PULL_REQUEST }))
})

async function createFields(world: World, names: readonly string[]): Promise<void> {
  const changes = names.map(name => ({ action: 'create', name, options: FIELD_OPTIONS.map(option => ({ name: option })) }))
  await operate(world, 'project-fields', JSON.stringify({ project: 3, changes }))
}

When('スキルが、ボードに欄を作成する', async function (this: World) {
  await createFields(this, ['size'])
})

When('スキルが、ボードに 2 つの欄を作成する', async function (this: World) {
  await createFields(this, NEW_FIELDS)
})

When('スキルが、PR に画像を添付する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startAttach(sandbox)
    return
  }
  await operate(this, 'pr-attach', JSON.stringify({ pr: PULL_REQUEST, branch: ATTACH_BRANCH }))
})

When('スキルが、リポの設定を取得する', async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    startSettings(sandbox)
    return
  }
  prepareRepositorySettings(this)
  await operate(this, 'repo-settings', '{}')
})

// Then

Then(/^(?:先に作成した )?PR の同期のチェックが、成功になる$/, { timeout: SANDBOX_TIMEOUT }, async function (this: World) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requirePullSynced(sandbox)
    return
  }
  await requireConcurrentSync(this, 'pull')
})

Then('別の PR の同期のチェックが、成功になる', async function (this: World) {
  await requireConcurrentSync(this, 'other-pull')
})

Then(/^PR (がレビューされる|はレビューされない)$/, { timeout: SANDBOX_TIMEOUT }, async function (this: World, result: string) {
  const sandbox = sandboxWorldOf(this)
  if (sandbox !== undefined) {
    await requireNotReviewed(sandbox)
    return
  }
  const isReviewed = result === 'がレビューされる'
  if (testMethodOf(this) === 'runner') requireReviewed(this, isReviewed)
  else requireJob(this, 'review', isReviewed)
})
