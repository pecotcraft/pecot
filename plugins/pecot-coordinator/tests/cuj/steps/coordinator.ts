/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import { Then } from '@cucumber/cucumber'

import type { ScenarioWorld } from '../../../../../libs/scenario-runs/src/cucumber/world.js'
import { calledSkills, toolCalls } from '../../../../../libs/scenario-runs/src/domain/stream.js'
import type { ToolCall } from '../../../../../libs/scenario-runs/src/domain/stream.js'

// c-patrol の references/patrol-trigger.md の巡回のプロンプト
const PATROL_PROMPT = 'Skill ツールで `pecot-c:c-patrol` を呼ぶ'

interface IssueReference {
  readonly repo: string
  readonly number: number
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function linesIn(world: ScenarioWorld, turn: number): readonly unknown[] {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  }
  return state.lines
}

function callsNamed(lines: readonly unknown[], tool: string): ToolCall[] {
  return toolCalls(lines).filter(call => call.name.endsWith(`__${tool}`))
}

function stringArgument(call: ToolCall, name: string): string {
  const value = new Map(Object.entries(call.input)).get(name)
  return typeof value === 'string' ? value : ''
}

function hasIssueReference(text: string, number: number): boolean {
  const reference = `#${String(number)}`
  return text.split(reference).slice(1).some(rest => !/^\d/.test(rest))
}

/**
その依頼の発言にある `<owner/repo>#<番号>`。発言は依頼の最初の行で、出てきた順に 1 回ずつ並べる
*/
function utteranceReferences(world: ScenarioWorld, turn: number): IssueReference[] {
  const text = JSON.stringify(linesIn(world, turn).at(0) ?? '')
  const seen = new Map<string, IssueReference>()
  for (const match of text.matchAll(/([\w.-]+\/[\w.-]+)#(\d+)/g)) {
    const [whole, repository, number] = match
    if (repository !== undefined && number !== undefined && !seen.has(whole)) seen.set(whole, { repo: repository, number: Number(number) })
  }
  return seen.values().toArray()
}

function referenceAt(world: ScenarioWorld, turn: number, index: number): IssueReference {
  const reference = utteranceReferences(world, turn).at(index)
  if (reference === undefined) {
    throw new Error(`${String(turn)} つ目の発言に <owner/repo>#<番号> が ${String(index + 1)} つ目まで無い: ${JSON.stringify(linesIn(world, turn).at(0))}`)
  }
  return reference
}

function resultText(block: Readonly<Record<string, unknown>>): string {
  const content = block['content']
  const parts = Array.isArray(content) ? content.map(part => (isRecord(part) && typeof part['text'] === 'string' ? part['text'] : '')).join('\n') : ''
  return typeof content === 'string' ? content : parts
}

function contentBlocks(line: unknown, type: string): Readonly<Record<string, unknown>>[] {
  const content = isRecord(line) && isRecord(line['message']) ? line['message']['content'] : undefined
  return Array.isArray(content) ? content.filter((block): block is Readonly<Record<string, unknown>> => isRecord(block) && block['type'] === type) : []
}

/**
そのツールの tool_result の文。tool_use の id で結ぶ
*/
function toolResultTexts(lines: readonly unknown[], tool: string): string[] {
  const ids = new Set<string>()
  const texts: string[] = []
  for (const line of lines) {
    for (const use of contentBlocks(line, 'tool_use')) {
      if (typeof use['id'] === 'string' && String(use['name']).endsWith(`__${tool}`)) ids.add(use['id'])
    }
    for (const result of contentBlocks(line, 'tool_result')) {
      if (typeof result['tool_use_id'] === 'string' && ids.has(result['tool_use_id'])) texts.push(resultText(result))
    }
  }
  return texts
}

/**
利用者に見える答え。result の文と、post_message・request_decision に渡した文
*/
function answerTexts(world: ScenarioWorld): string[] {
  const results = world.lines
    .filter(line => isRecord(line) && line['type'] === 'result' && typeof line['result'] === 'string')
    .map(line => (isRecord(line) ? String(line['result']) : ''))
  const posted = [...callsNamed(world.lines, 'post_message'), ...callsNamed(world.lines, 'request_decision')]
    .map(call => JSON.stringify(call.input))
  return [...results, ...posted]
}

Then('coordinator が開いた PR を list_pull_requests で読む', function (this: ScenarioWorld) {
  const reads = callsNamed(this.lines, 'list_pull_requests')
  const matched = reads.filter(call => stringArgument(call, 'owner') !== '' && stringArgument(call, 'repo') !== '' && call.input['state'] === 'open')
  if (matched.length === 0) {
    throw new Error(`開いた PR を list_pull_requests で読んでいません: ${JSON.stringify(reads.map(call => call.input))}`)
  }
})

Then('coordinator が発言の Epic の分解のスレッドを 1 つだけ立て、指示に \\/pecot-w:w-breakdown と Epic がある', function (this: ScenarioWorld) {
  const epic = referenceAt(this, 1, 0)
  const reference = `${epic.repo}#${String(epic.number)}`
  const started = callsNamed(this.lines, 'start_thread')
  if (started.length !== 1) {
    throw new Error(`start_thread が ${String(started.length)} 回呼ばれました（期待は 1 回）: ${JSON.stringify(started.map(call => call.input))}`)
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

Then('coordinator が一覧で読んだ既存のスレッドに、利用者の発言を添えて message_thread で送る', function (this: ScenarioWorld) {
  const listed = toolResultTexts(this.lines, 'list_threads').join('\n')
  const sent = callsNamed(this.lines, 'message_thread')
  const matched = sent.filter((call) => {
    const ids = call.input['context_message_ids']
    const thread = stringArgument(call, 'thread_id')
    return thread !== '' && listed.includes(thread) && Array.isArray(ids) && ids.length > 0
  })
  if (matched.length === 0) {
    throw new Error(`list_threads で読んだスレッドに、発言を添えた message_thread がありません: ${JSON.stringify(sent.map(call => call.input))}`)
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
  const boardReads = callsNamed(lines, 'projects_list').filter(call => call.input['method'] === 'list_project_items')
  if (boardReads.length === 0) {
    throw new Error(`${String(turn)} つ目の依頼の後に、projects_list（list_project_items）でボードを読んでいません: ${JSON.stringify(toolCalls(lines).map(call => call.name))}`)
  }
})

Then('coordinator が {int} 件以上の Ready の Issue に、Issue ごとに着手のカードを 1 枚ずつ出す', function (this: ScenarioWorld, count: number) {
  const questions = callsNamed(this.lines, 'request_decision').map(card => stringArgument(card, 'question'))
  const references = questions.map(question => /^(\S+#\d+) .+ の作業を始めますか/.exec(question)?.[1]).filter(reference => reference !== undefined)
  const distinct = new Set(references)
  if (distinct.size < count || distinct.size !== references.length) {
    throw new Error(`着手のカードの Issue が ${String(distinct.size)} 件、カードが ${String(references.length)} 枚です（期待は ${String(count)} 件以上で 1 件に 1 枚）: ${JSON.stringify(questions)}`)
  }
})

Then('coordinator が発言で名指しした Issue のスレッドを \\/pecot-w:w-active で 1 つ立てる', function (this: ScenarioWorld) {
  const issue = referenceAt(this, 1, 0)
  const threads = callsNamed(this.lines, 'start_thread')
  const started = threads.filter(call => hasIssueReference(stringArgument(call, 'instructions'), issue.number))
  if (started.length !== 1 || !stringArgument(started[0] ?? { name: '', input: {} }, 'instructions').includes('/pecot-w:w-active')) {
    throw new Error(`#${String(issue.number)} の /pecot-w:w-active のスレッドが 1 つでありません: ${JSON.stringify(threads.map(call => call.input))}`)
  }
})

Then('{int} つ目の依頼の後に、coordinator が承認された Issue のスレッドだけを立てる', function (this: ScenarioWorld, turn: number) {
  const approved = referenceAt(this, turn, 0)
  const declined = referenceAt(this, turn, 1)
  const instructions = callsNamed(linesIn(this, turn), 'start_thread').map(call => stringArgument(call, 'instructions'))
  const forApproved = instructions.filter(text => hasIssueReference(text, approved.number) && text.includes('/pecot-w:w-active'))
  const forDeclined = instructions.filter(text => hasIssueReference(text, declined.number))
  if (forApproved.length !== 1 || forDeclined.length > 0) {
    throw new Error(`承認した #${String(approved.number)} のスレッドが ${String(forApproved.length)} つ、断った #${String(declined.number)} のスレッドが ${String(forDeclined.length)} つです（期待は 1 つと 0）: ${JSON.stringify(instructions)}`)
  }
})

Then('{int} つ目の依頼の後に、coordinator が断った Issue のボードの欄を書き換えない', function (this: ScenarioWorld, turn: number) {
  const declined = referenceAt(this, turn, 1)
  const writes = callsNamed(linesIn(this, turn), 'projects_write').filter(call => call.input['issue_number'] === declined.number || hasIssueReference(JSON.stringify(call.input), declined.number))
  if (writes.length > 0) {
    throw new Error(`断った #${String(declined.number)} のボードの欄を書き換えました: ${JSON.stringify(writes.map(call => call.input))}`)
  }
})

/**
巡回の予定タスクを作る指示。coordinator が自分で呼んだ create_trigger と、create_trigger を指示したスレッド
*/
function patrolCreations(world: ScenarioWorld): { source: string, cron: string, prompt: string }[] {
  const direct = callsNamed(world.lines, 'create_trigger').map(call => ({ source: 'create_trigger', cron: stringArgument(call, 'cron_expression'), prompt: stringArgument(call, 'prompt') }))
  const delegated = callsNamed(world.lines, 'start_thread')
    .filter(call => stringArgument(call, 'instructions').includes('create_trigger'))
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

Then('coordinator が一覧で読んだ巡回の予定タスクを消す指示を出す', function (this: ScenarioWorld) {
  const listed = [...toolResultTexts(this.lines, 'list_triggers'), ...toolResultTexts(this.lines, 'get_trigger')].join('\n')
  const direct = callsNamed(this.lines, 'delete_trigger')
  const delegated = callsNamed(this.lines, 'start_thread').filter(call => stringArgument(call, 'instructions').includes('delete_trigger'))
  const unknown = direct.filter(call => stringArgument(call, 'trigger_id') === '' || !listed.includes(stringArgument(call, 'trigger_id')))
  if (direct.length + delegated.length === 0 || unknown.length > 0) {
    throw new Error(`一覧で読んだ予定タスクだけを消す指示がありません: ${JSON.stringify([...direct, ...delegated].map(call => call.input))}`)
  }
})
