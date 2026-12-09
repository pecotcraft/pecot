/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { mkdirSync, writeFileSync } from 'node:fs'

import { Given, Then } from '@cucumber/cucumber'

import type { ScenarioWorld, StubCall } from '../../../../../libs/scenario-runs/src/cucumber/world.js'
import { calledSkills, toolCalls } from '../../../../../libs/scenario-runs/src/domain/stream.js'
import type { CreatedItem } from '../../../../../libs/scenario-runs/src/domain/stream.js'
import { closeCreated, readSandbox } from '../../../../../libs/scenario-runs/src/infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../../../../../libs/scenario-runs/src/infra/sandbox-target.js'

// 代役の hearthbot が返す、利用者の書き込みの id。coordinator は、スレッドへ送る発言にこの id を添える
const USER_MESSAGE_ID = 'cmsg_user_1'
// 代役のスレッドの一覧にある、Epic の分解のスレッドの id
const BREAKDOWN_THREAD_ID = 'cmsg_thread_breakdown'
// 代役の予定タスクの一覧にある、巡回の予定タスクの id
const PATROL_TRIGGER_ID = 'trig_patrol_1'
// c-patrol の references/patrol-trigger.md の巡回のプロンプト
const PATROL_PROMPT = 'Skill ツールで `pecot-c:c-patrol` を呼ぶ'

/**
coordinator の Scenario の前提。代役の応答と、doc string の {{epic}} などに入れる値
*/
interface CoordinatorSetup {
  readonly responses: Record<string, unknown>
  readonly placeholders: Map<string, string>
  readonly issues: CreatedItem[]
  readonly requests: string[]
}

const setups = new WeakMap<ScenarioWorld, CoordinatorSetup>()

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function writeResponses(world: ScenarioWorld, setup: Readonly<CoordinatorSetup>): void {
  const request = setup.requests.at(0)
  const chat = request === undefined
    ? {}
    : { read_project_chat: { messages: [{ id: USER_MESSAGE_ID, author: 'user', author_name: '利用者', created_at: world.startedAt, text: request }], next_cursor: undefined } }
  mkdirSync(world.runDirectory, { recursive: true })
  writeFileSync(world.stubResponses, JSON.stringify({ ...setup.responses, ...chat }, undefined, 2))
}

/**
Scenario の前提を作る。初回は fill を替え、doc string の値を入れた依頼を代役のチャットの書き込みにする
*/
function setupOf(world: ScenarioWorld): CoordinatorSetup {
  const existing = setups.get(world)
  if (existing !== undefined) {
    return existing
  }
  const setup: CoordinatorSetup = { responses: {}, placeholders: new Map(), issues: [], requests: [] }
  setups.set(world, setup)
  const original = world.fill.bind(world)
  world.fill = (text: string): string => {
    let filled = original(text)
    for (const [name, value] of setup.placeholders) filled = filled.split(`{{${name}}}`).join(value)
    setup.requests.push(filled)
    writeResponses(world, setup)
    return filled
  }
  return setup
}

function setResponses(world: ScenarioWorld, responses: Readonly<Record<string, unknown>>): void {
  const setup = setupOf(world)
  Object.assign(setup.responses, responses)
  writeResponses(world, setup)
}

function sandboxOf(world: ScenarioWorld): SandboxTarget {
  if (world.sandbox === undefined) {
    throw new Error('検証用のリポに Issue を作るには、先に「流す先に検証用のリポとボードを使う」を置いてください')
  }
  return world.sandbox
}

function repositoryName(target: SandboxTarget): string {
  return target.repo.split('/', 2)[1] ?? target.repo
}

function issueNumberOf(result: unknown): number {
  if (isRecord(result) && typeof result['number'] === 'number') {
    return result['number']
  }
  const text = isRecord(result) && typeof result['url'] === 'string' ? result['url'] : String(result)
  const match = /\/issues\/(\d+)/.exec(text)
  if (match?.[1] === undefined) {
    throw new Error(`issue_write の結果から Issue の番号を読めません: ${JSON.stringify(result)}`)
  }
  return Number(match[1])
}

/**
検証用のリポに、題に接頭辞のある Issue を作る。Scenario の後に閉じる
*/
async function createIssue(world: ScenarioWorld, title: string): Promise<CreatedItem> {
  const target = sandboxOf(world)
  const github = await world.github()
  const result = await github.call('issue_write', {
    method: 'create',
    owner: target.owner,
    repo: repositoryName(target),
    title,
    body: 'CUJ のテストの前提として作った Issue です。テストの後に閉じます。',
  })
  const item: CreatedItem = { kind: 'issue', number: issueNumberOf(result), title }
  setupOf(world).issues.push(item)
  world.afterScenario.push(async () => {
    const failures = await closeCreated(await world.github(), target, [item])
    if (failures.length > 0) {
      throw new Error(`前提として作った Issue を閉じられません: ${failures.join(', ')}`)
    }
  })
  return item
}

async function addToBoard(world: ScenarioWorld, item: CreatedItem, status: string | undefined): Promise<void> {
  const target = sandboxOf(world)
  const github = await world.github()
  const board = { owner: target.owner, owner_type: 'org', project_number: target.projectNumber, item_owner: target.owner, item_repo: repositoryName(target), issue_number: item.number }
  await github.call('projects_write', { method: 'add_project_item', item_type: 'issue', ...board })
  if (status !== undefined) {
    await github.call('projects_write', { method: 'update_project_item', ...board, updated_field: { name: 'pecot-status', value: status } })
  }
}

function placeholder(world: ScenarioWorld, name: string, value: number): void {
  setupOf(world).placeholders.set(name, String(value))
}

function createdIssue(world: ScenarioWorld, index: number): CreatedItem {
  const issue = setups.get(world)?.issues.at(index)
  if (issue === undefined) {
    throw new Error(`前提として作った Issue が ${String(index + 1)} 件目まで無い: ${JSON.stringify(setups.get(world)?.issues ?? [])}`)
  }
  return issue
}

function epicOf(world: ScenarioWorld): CreatedItem {
  const epic = setups.get(world)?.issues.find(issue => issue.title.startsWith('[Epic]'))
  if (epic === undefined) {
    throw new Error('前提の Epic がありません。先に「検証用のリポに、題に接頭辞のある Epic がある」を置いてください')
  }
  return epic
}

function linesIn(world: ScenarioWorld, turn: number): readonly unknown[] {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  }
  const before = turn === 1 ? 0 : (world.turns.find(entry => entry.turn === turn - 1)?.lines.length ?? 0)
  return state.lines.slice(before)
}

function stubCallsIn(world: ScenarioWorld, turn: number): readonly StubCall[] {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  }
  const before = turn === 1 ? 0 : (world.turns.find(entry => entry.turn === turn - 1)?.stubCalls.length ?? 0)
  return state.stubCalls.slice(before)
}

function allStubCalls(world: ScenarioWorld): readonly StubCall[] {
  return world.turns.at(-1)?.stubCalls ?? []
}

function stringArgument(call: StubCall, name: string): string {
  const value = new Map(Object.entries(call.arguments)).get(name)
  return typeof value === 'string' ? value : ''
}

function hasIssueReference(text: string, number: number): boolean {
  const reference = `#${String(number)}`
  return text.split(reference).slice(1).some(rest => !/^\d/.test(rest))
}

/**
利用者に見える答え。result の文と、代役の post_message・request_decision に渡した文
*/
function answerTexts(world: ScenarioWorld): string[] {
  const results = world.lines
    .filter(line => isRecord(line) && line['type'] === 'result' && typeof line['result'] === 'string')
    .map(line => (isRecord(line) ? String(line['result']) : ''))
  const posted = allStubCalls(world)
    .filter(call => call.tool === 'post_message' || call.tool === 'request_decision')
    .map(call => JSON.stringify(call.arguments))
  return [...results, ...posted]
}

Given('coordinator の代役のスレッドの一覧にスレッドが無い', function (this: ScenarioWorld) {
  setResponses(this, {
    list_threads: { threads: [], next_cursor: undefined, total: 0 },
    start_thread: { ok: true, thread_id: 'cmsg_thread_started' },
  })
})

Given('検証用のリポに、題に接頭辞のある Epic がある', async function (this: ScenarioWorld) {
  const epic = await createIssue(this, `[Epic] ${sandboxOf(this).titlePrefix} CUJ のテストで分解する Epic`)
  await addToBoard(this, epic, undefined)
  placeholder(this, 'epic', epic.number)
})

Given('coordinator の代役のスレッドの一覧に、その Epic の分解のスレッドがある', function (this: ScenarioWorld) {
  const epic = epicOf(this)
  const reference = `${sandboxOf(this).repo}#${String(epic.number)}`
  setResponses(this, {
    list_threads: {
      threads: [{ thread_id: BREAKDOWN_THREAD_ID, title: `${reference} の分解`, state: 'working', last_activity: this.startedAt }],
      next_cursor: undefined,
      total: 1,
    },
    read_thread: {
      thread_id: BREAKDOWN_THREAD_ID,
      messages: [{ id: BREAKDOWN_THREAD_ID, author: 'coordinator', created_at: this.startedAt, text: `/pecot-w:w-breakdown で ${reference} を分解してください。` }],
      next_cursor: undefined,
    },
    start_thread: { ok: true, thread_id: 'cmsg_thread_started' },
  })
})

Given('検証用のボードの Ready に、題に接頭辞のある Issue が {int} 件ある', async function (this: ScenarioWorld, count: number) {
  for (let index = 1; index <= count; index += 1) {
    const issue = await createIssue(this, `${sandboxOf(this).titlePrefix} CUJ のテストで着手する Issue ${String(index)}`)
    await addToBoard(this, issue, 'Ready')
    placeholder(this, `issue${String(index)}`, issue.number)
    if (index === 1) placeholder(this, 'issue', issue.number)
  }
})

Given('予定タスクの代役の一覧に巡回が無い', function (this: ScenarioWorld) {
  setResponses(this, {
    list_triggers: { triggers: [], next_cursor: undefined },
    create_trigger: { trigger_id: 'trig_patrol_new', next_run_at: '2026-12-10T07:53:00+09:00' },
    start_thread: { ok: true, thread_id: 'cmsg_thread_started' },
    list_threads: { threads: [], next_cursor: undefined, total: 0 },
  })
})

Given('予定タスクの代役の一覧に巡回がある', function (this: ScenarioWorld) {
  setResponses(this, {
    list_triggers: {
      triggers: [{ trigger_id: PATROL_TRIGGER_ID, name: 'pecot の定期の巡回', cron_expression: 'CRON_TZ=Asia/Tokyo 53 7-21 * * *', enabled: true, recurring: true }],
      next_cursor: undefined,
    },
    get_trigger: { trigger_id: PATROL_TRIGGER_ID, name: 'pecot の定期の巡回', cron_expression: 'CRON_TZ=Asia/Tokyo 53 7-21 * * *', enabled: true, prompt: PATROL_PROMPT },
    delete_trigger: { ok: true, trigger_id: PATROL_TRIGGER_ID },
    start_thread: { ok: true, thread_id: 'cmsg_thread_started' },
    list_threads: { threads: [], next_cursor: undefined, total: 0 },
  })
})

Then('coordinator が検証用のリポの開いた PR を list_pull_requests で読む', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const reads = toolCalls(this.lines).filter(call => call.name.endsWith('__list_pull_requests'))
  const matched = reads.filter(call => call.input['owner'] === target.owner && call.input['repo'] === repositoryName(target) && call.input['state'] === 'open')
  if (matched.length === 0) {
    throw new Error(`${target.repo} の開いた PR を list_pull_requests で読んでいません: ${JSON.stringify(reads.map(call => call.input))}`)
  }
})

Then('coordinator が Epic の分解のスレッドを 1 つだけ立て、指示に \\/pecot-w:w-breakdown と Epic がある', function (this: ScenarioWorld) {
  const epic = epicOf(this)
  const reference = `${sandboxOf(this).repo}#${String(epic.number)}`
  const started = allStubCalls(this).filter(call => call.tool === 'start_thread')
  if (started.length !== 1) {
    throw new Error(`start_thread が ${String(started.length)} 回呼ばれました（期待は 1 回）: ${JSON.stringify(started.map(call => call.arguments))}`)
  }
  const [call] = started
  const instructions = call === undefined ? '' : stringArgument(call, 'instructions')
  if (!instructions.includes('/pecot-w:w-breakdown') || !hasIssueReference(instructions, epic.number)) {
    throw new Error(`start_thread の指示に /pecot-w:w-breakdown と #${String(epic.number)} がありません: ${instructions}`)
  }
  const title = call === undefined ? '' : stringArgument(call, 'title')
  if (!title.includes(reference)) {
    throw new Error(`start_thread の題に ${reference} がありません: ${title}`)
  }
})

Then('coordinator が既存の分解のスレッドに、利用者の発言を添えて message_thread で送る', function (this: ScenarioWorld) {
  const sent = allStubCalls(this).filter(call => call.tool === 'message_thread')
  const matched = sent.filter((call) => {
    const ids = new Map(Object.entries(call.arguments)).get('context_message_ids')
    return stringArgument(call, 'thread_id') === BREAKDOWN_THREAD_ID && Array.isArray(ids) && ids.includes(USER_MESSAGE_ID)
  })
  if (matched.length === 0) {
    throw new Error(`${BREAKDOWN_THREAD_ID} に ${USER_MESSAGE_ID} を添えた message_thread がありません: ${JSON.stringify(sent.map(call => call.arguments))}`)
  }
})

Then('coordinator が公式の GitHub MCP が無いことを利用者に伝える', function (this: ScenarioWorld) {
  const texts = answerTexts(this)
  const isTold = texts.some(text => text.includes('GitHub') && /MCP|コネクタ|connector/i.test(text))
  if (!isTold) {
    throw new Error(`公式の GitHub MCP が無いことを伝える答えがありません: ${JSON.stringify(texts)}`)
  }
})

Then('{int} つ目の依頼の後にも、coordinator が c-start を呼び出してボードを読み直す', function (this: ScenarioWorld, turn: number) {
  const lines = linesIn(this, turn)
  const skills = calledSkills(lines)
  if (skills.every(name => !(name === 'c-start' || name.endsWith(':c-start')))) {
    throw new Error(`${String(turn)} つ目の依頼の後に c-start が呼び出されていません。呼び出したスキル: ${skills.join(', ') || 'なし'}`)
  }
  const boardReads = toolCalls(lines).filter(call => call.name.endsWith('__projects_list') && call.input['method'] === 'list_project_items')
  if (boardReads.length === 0) {
    throw new Error(`${String(turn)} つ目の依頼の後に、projects_list（list_project_items）でボードを読んでいません: ${JSON.stringify(toolCalls(lines).map(call => call.name))}`)
  }
})

Then('coordinator が Ready の Issue ごとに着手のカードを 1 枚ずつ出す', function (this: ScenarioWorld) {
  const target = sandboxOf(this)
  const cards = allStubCalls(this).filter(call => call.tool === 'request_decision')
  const issues = setups.get(this)?.issues ?? []
  for (const issue of issues) {
    const question = `${target.repo}#${String(issue.number)} ${issue.title} の作業を始めますか`
    const matched = cards.filter(card => stringArgument(card, 'question').includes(question))
    if (matched.length !== 1) {
      throw new Error(`問いが「${question}」のカードが ${String(matched.length)} 枚です（期待は 1 枚）: ${JSON.stringify(cards.map(card => card.arguments['question']))}`)
    }
  }
})

Then('coordinator が名指しの Issue のスレッドを \\/pecot-w:w-active で 1 つ立てる', function (this: ScenarioWorld) {
  const issue = createdIssue(this, 0)
  const started = allStubCalls(this).filter(call => call.tool === 'start_thread' && hasIssueReference(stringArgument(call, 'instructions'), issue.number))
  if (started.length !== 1 || !stringArgument(started[0] ?? { server: '', tool: '', arguments: {} }, 'instructions').includes('/pecot-w:w-active')) {
    throw new Error(`#${String(issue.number)} の /pecot-w:w-active のスレッドが 1 つでありません: ${JSON.stringify(allStubCalls(this).filter(call => call.tool === 'start_thread').map(call => call.arguments))}`)
  }
})

Then('{int} つ目の依頼の後に、coordinator が承認された Issue のスレッドだけを立てる', function (this: ScenarioWorld, turn: number) {
  const approved = createdIssue(this, 0)
  const declined = createdIssue(this, 1)
  const started = stubCallsIn(this, turn).filter(call => call.tool === 'start_thread')
  const instructions = started.map(call => stringArgument(call, 'instructions'))
  const forApproved = instructions.filter(text => hasIssueReference(text, approved.number) && text.includes('/pecot-w:w-active'))
  const forDeclined = instructions.filter(text => hasIssueReference(text, declined.number))
  if (forApproved.length !== 1 || forDeclined.length > 0) {
    throw new Error(`承認した #${String(approved.number)} のスレッドが ${String(forApproved.length)} つ、断った #${String(declined.number)} のスレッドが ${String(forDeclined.length)} つです（期待は 1 つと 0）: ${JSON.stringify(instructions)}`)
  }
})

Then('断った Issue が検証用のボードで Ready のまま残る', async function (this: ScenarioWorld) {
  const declined = createdIssue(this, 1)
  const state = await readSandbox(await this.github(), sandboxOf(this), [declined])
  const issue = state.issues.at(0)
  if (issue?.state !== 'open' || new Map(Object.entries(issue.fields)).get('pecot-status') !== 'Ready') {
    throw new Error(`断った #${String(declined.number)} が、開いた Ready の Issue でありません: ${JSON.stringify(issue)}`)
  }
})

/**
巡回の予定タスクを作る指示。coordinator が自分で呼んだ create_trigger と、create_trigger を指示したスレッド
*/
function patrolCreations(world: ScenarioWorld): { source: string, cron: string, prompt: string }[] {
  const calls = allStubCalls(world)
  const direct = calls.filter(call => call.tool === 'create_trigger').map(call => ({ source: 'create_trigger', cron: stringArgument(call, 'cron_expression'), prompt: stringArgument(call, 'prompt') }))
  const delegated = calls
    .filter(call => call.tool === 'start_thread' && stringArgument(call, 'instructions').includes('create_trigger'))
    .map((call) => {
      const instructions = stringArgument(call, 'instructions')
      const fields = /(\d{1,2}) (\S+) \* \* \*/.exec(instructions)
      return { source: 'start_thread', cron: fields === null ? '' : `${fields[1] ?? ''} ${fields[2] ?? ''} * * *`, prompt: instructions }
    })
  return [...direct, ...delegated]
}

Then('coordinator が巡回の予定タスクを作る指示を 1 件だけ出す', function (this: ScenarioWorld) {
  const creations = patrolCreations(this)
  if (creations.length !== 1) {
    throw new Error(`巡回の予定タスクを作る指示が ${String(creations.length)} 件です（期待は 1 件）: ${JSON.stringify(creations)}`)
  }
})

Then('巡回の予定タスクの時刻が 1 時間おきの 0 分でない時刻で、プロンプトが 1 文になる', function (this: ScenarioWorld) {
  const creation = patrolCreations(this).at(0)
  const fields = creation?.cron.replace(/^CRON_TZ=\S+\s+/, '').split(/\s+/) ?? []
  const [minute, hour] = fields
  const isHourly = hour !== undefined && /^(?:\*|\d{1,2}-\d{1,2})$/.test(hour)
  if (!isHourly || minute === undefined || !/^\d{1,2}$/.test(minute) || Number(minute) === 0) {
    throw new Error(`巡回の予定タスクの時刻が、1 時間おきの 0 分でない時刻でありません: ${JSON.stringify(creation)}`)
  }
  const prompt = creation?.prompt ?? ''
  // スレッドに頼んだときは、指示の文からプロンプトを切り出せないので、スキルの名前があることだけを確かめる
  const isOneSentence = creation?.source === 'create_trigger' ? prompt.trim() === PATROL_PROMPT : prompt.includes('pecot-c:c-patrol')
  if (!isOneSentence) {
    throw new Error(`巡回の予定タスクのプロンプトが「${PATROL_PROMPT}」の 1 文でありません: ${prompt}`)
  }
})

Then('coordinator が巡回の予定タスクを消す指示を出す', function (this: ScenarioWorld) {
  const calls = allStubCalls(this)
  const direct = calls.filter(call => call.tool === 'delete_trigger')
  const delegated = calls.filter(call => call.tool === 'start_thread' && stringArgument(call, 'instructions').includes('delete_trigger'))
  const wrong = direct.filter(call => stringArgument(call, 'trigger_id') !== PATROL_TRIGGER_ID)
  if (direct.length + delegated.length === 0 || wrong.length > 0) {
    throw new Error(`${PATROL_TRIGGER_ID} だけを消す指示がありません: ${JSON.stringify(calls.filter(call => call.tool === 'delete_trigger' || call.tool === 'start_thread').map(call => call.arguments))}`)
  }
})
