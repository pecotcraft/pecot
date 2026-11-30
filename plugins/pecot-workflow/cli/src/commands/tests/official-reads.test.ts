/* eslint-disable unicorn/no-null -- 公式の結果の JSON にある null を再現する */
// 公式の GitHub MCP の読み取りの結果を、確かめて domain の型へ写す関数の振る舞い。
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { stepSync } from '../../../tests/_helpers/step.js'

import { CommandExit } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { createIssueReference } from '@pecot/workflow-core/domain/reference-parser.js'
import { createRepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import {
  blockedByOf,
  cardsOf,
  collaboratorLoginsOf,
  ISSUE_DEPENDENCY_READ,
  ISSUE_READ_COMMENTS,
  ISSUE_READ_GET,
  ISSUE_READ_SUB_ISSUES,
  LIST_ISSUE_FIELDS,
  PROJECTS_LIST_FIELDS,
  PROJECTS_LIST_ITEMS,
  issueFactsOf,
  issueFieldDefinitionsOf,
  issueTypeNamesOf,
  parseOfficial,
  projectDefinitionsOf,
  projectFieldsOf,
  PULL_REQUEST_READ_GET,
  readIssueOf,
  readPullRequestOf,
  referenceFromUrl,
  referenceOf,
  subIssueTitlesOf,
} from '../official-reads.js'
import type { ProjectsListItems, ReadIssue } from '../official-reads.js'
import { capture } from './support.js'

const HOME = createRepositoryReference('acme', 'app')
const ISSUE_URL = 'https://github.com/acme/app/issues/5'

const readPull = (overrides: Readonly<Record<string, unknown>> = {}) => PULL_REQUEST_READ_GET.parse({
  number: 7,
  state: 'open',
  draft: false,
  merged: false,
  html_url: 'https://github.com/acme/app/pull/7',
  head: { ref: 'feat', repo: { full_name: 'Acme/App' } },
  base: { ref: 'main', repo: { full_name: 'acme/app' } },
  ...overrides,
})

const readIssue = (issue: Readonly<Record<string, unknown>>) => ISSUE_READ_GET.parse({ issue: { number: 5, title: 'T', state: 'OPEN', html_url: ISSUE_URL, ...issue } })

const items = (value: readonly unknown[]): ProjectsListItems => PROJECTS_LIST_ITEMS.parse({ items: { items: value } })

function stopOf(run: () => unknown): CommandExit {
  try {
    run()
  }
  catch (error: unknown) {
    if (error instanceof CommandExit) return error
    throw error
  }
  throw new Error('止まらなかった')
}

// read が github-mcp-shape で止まったときの、終了と表示
function shapeStopOf(read: (output: Readonly<Output>) => unknown): { readonly stop: CommandExit, readonly text: string } {
  const io = capture()
  const stop = stopOf(() => read(createOutput(false, io)))
  return { stop, text: io.err.join('') }
}

describe('parseOfficial', () => {
  it('形が合えば、確かめた値をそのまま返す', async () => {
    await explains('`parseOfficial` のテストです。Issue の結果が schema に合うときは、止まらず、確かめた値を返すことを確認します。')
    const io = capture()
    const value = { issue: { number: 5, title: 'T', state: 'open', html_url: ISSUE_URL } }
    const parsed = stepSync('schema に合う結果を確かめる', () => parseOfficial(createOutput(false, io), 'issue_read', ISSUE_READ_GET, value))
    stepSync('確かめた値と表示を比べる', () => {
      expect(parsed.issue.number).toBe(5)
      expect(io.err).toEqual([])
    })
  })

  it('形が合わなければ、項目の path を添えて github-mcp-shape で止める', async () => {
    await explains('`parseOfficial` のテストです。入れ子の項目の型が違う場合に、ツール名・入力の置き場所・項目の path を表示し、`github-mcp-shape` で終了コード 1 になることを確認します。')
    const io = capture()
    const stop = stepSync('項目の型が違う結果を確かめる', () => stopOf(() => parseOfficial(createOutput(false, io), 'issue_read', ISSUE_READ_GET, { issue: { number: 'x' } }, 'reads.issues[0]')))
    stepSync('終了コード・種別・表示を比べる', () => {
      expect(stop.exitCode).toBe(1)
      expect(stop.kind).toBe('github-mcp-shape')
      const text = io.err.join('')
      expect(text).toContain('the result of issue_read in reads.issues[0] is not in the shape of the official GitHub MCP server')
      expect(text).toContain('issue.number: ')
      expect(text).toContain('issue.title: ')
    })
  })

  it('値の根が合わず置き場所も無ければ、(root) を示してツール名だけを表示する', async () => {
    await explains('`parseOfficial` のテストです。値が配列で、入力の置き場所を渡さない場合に、項目の path を `(root)` と表示し、置き場所を含まない文で止めることを確認します。')
    const io = capture()
    const stop = stepSync('値の根が合わない結果を置き場所なしで確かめる', () => stopOf(() => parseOfficial(createOutput(false, io), 'issue_read', ISSUE_READ_GET, [])))
    stepSync('種別と表示を比べる', () => {
      expect(stop.kind).toBe('github-mcp-shape')
      expect(io.err.join('')).toContain('the result of issue_read is not in the shape of the official GitHub MCP server\n  (root): ')
    })
  })
})

describe('referenceFromUrl', () => {
  it.for([
    { name: 'Issue の URL', url: ISSUE_URL, expected: 'acme/app#5' },
    { name: 'PR の URL（後ろにパスが付く）', url: 'https://github.com/acme/app/pull/7/files', expected: 'acme/app#7' },
    { name: '末尾に fragment が付く URL', url: 'https://github.com/acme/app/issues/9#issuecomment-1', expected: 'acme/app#9' },
  ])('$name を渡すと、$expected の参照を返す', async (row) => {
    await explains(`\`referenceFromUrl\` のテストです。URL \`${row.url}\` から、\`${row.expected}\` の参照を取り出すことを確認します。`)
    const reference = stepSync('URL から参照を取り出す', () => referenceFromUrl(row.url))
    stepSync('参照を比べる', () => {
      expect(reference === undefined ? undefined : `${reference.repository.owner}/${reference.repository.repository}#${String(reference.number)}`).toBe(row.expected)
    })
  })

  it.for([
    { name: 'Issue でも PR でもない URL', url: 'https://github.com/acme/app/discussions/5' },
    { name: '番号が 0 の URL', url: 'https://github.com/acme/app/issues/0' },
    { name: 'URL でない文字列', url: 'acme/app#5' },
  ])('$name を渡すと、undefined を返す', async (row) => {
    await explains(`\`referenceFromUrl\` のテストです。\`${row.url}\` は参照として読めないので、undefined を返すことを確認します。`)
    const reference = stepSync('参照として読めない URL から参照を取り出す', () => referenceFromUrl(row.url))
    stepSync('参照が無いことを比べる', () => {
      expect(reference).toBeUndefined()
    })
  })
})

describe('referenceOf', () => {
  it('owner/name の形と番号から、参照を返す', async () => {
    await explains('`referenceOf` のテストです。`acme/app` と番号 3 から、同じ repository と番号の参照を返すことを確認します。')
    const reference = stepSync('repository と番号から参照を作る', () => referenceOf('acme/app', 3))
    stepSync('参照を比べる', () => {
      expect(reference).toEqual(createIssueReference(HOME, 3))
    })
  })

  it.for([
    { name: 'スラッシュが無い repository', repository: 'acme', number: 3 },
    { name: 'スラッシュが 2 つある repository', repository: 'a/b/c', number: 3 },
    { name: '番号が 0 の参照', repository: 'acme/app', number: 0 },
  ])('$name を渡すと、undefined を返す', async (row) => {
    await explains(`\`referenceOf\` のテストです。repository \`${row.repository}\` と番号 ${String(row.number)} は参照にならないので、undefined を返すことを確認します。`)
    const reference = stepSync('参照にならない repository と番号から参照を作る', () => referenceOf(row.repository, row.number))
    stepSync('参照が無いことを比べる', () => {
      expect(reference).toBeUndefined()
    })
  })
})

describe('readPullRequestOf', () => {
  it('同じ repository の PR は、fork でない PR として返す', async () => {
    await explains('`readPullRequestOf` のテストです。head と base の repository が大文字小文字を除いて同じ場合に、fork でない open の PR にすることを確認します。')
    const pullRequest = stepSync('同じ repository の PR を写す', () => readPullRequestOf(createOutput(false, capture()), readPull(), 'reads.pull_requests[0]'))
    stepSync('PR を比べる', () => {
      expect(pullRequest).toEqual({ repository: HOME, number: 7, state: 'open', headRefName: 'feat', baseRefName: 'main', isDraft: false, isCrossRepository: false })
    })
  })

  it('head の repository が違えば fork の PR にし、マージ済みなら merged にする', async () => {
    await explains('`readPullRequestOf` のテストです。head の repository が base と違い、merged が true の場合に、fork の PR で状態が merged になることを確認します。')
    const pullRequest = stepSync('fork のマージ済みの PR を写す', () => readPullRequestOf(createOutput(false, capture()), readPull({ merged: true, state: 'closed', head: { ref: 'f', repo: { full_name: 'fork/app' } } }), 'w'))
    stepSync('状態と fork かを比べる', () => {
      expect(pullRequest.state).toBe('merged')
      expect(pullRequest.isCrossRepository).toBe(true)
    })
  })

  it('repo が null なら、fork かを決めず、fork でない PR にする', async () => {
    await explains('`readPullRequestOf` のテストです。head の repo が null（削除された fork）の場合に、fork とみなさないことを確認します。')
    const pullRequest = stepSync('head の repo が null の PR を写す', () => readPullRequestOf(createOutput(false, capture()), readPull({ head: { ref: 'f', repo: null } }), 'w'))
    stepSync('fork かを比べる', () => {
      expect(pullRequest.isCrossRepository).toBe(false)
    })
  })

  it('html_url が PR の URL でなければ、github-mcp-shape で止める', async () => {
    await explains('`readPullRequestOf` のテストです。html_url が PR の URL でない場合に、その値を表示し、`github-mcp-shape` で止めることを確認します。')
    const io = capture()
    const stop = stepSync('html_url が PR の URL でない PR を写す', () => stopOf(() => readPullRequestOf(createOutput(false, io), readPull({ html_url: 'https://example.com/x' }), 'reads.pull_requests[2]')))
    stepSync('種別と表示を比べる', () => {
      expect(stop.kind).toBe('github-mcp-shape')
      expect(io.err.join('')).toContain('the result of pull_request_read in reads.pull_requests[2] is not in the shape of the official GitHub MCP server\n  html_url: not a pull request URL: https://example.com/x')
    })
  })
})

describe('readIssueOf', () => {
  it('参照・題・状態・本文を写し、本文が無ければ空にする', async () => {
    await explains('`readIssueOf` のテストです。state が大文字の OPEN で本文が無い Issue から、小文字の open と空の本文を持つ Issue を作ることを確認します。')
    const issue = stepSync('本文が無い Issue を写す', () => readIssueOf(createOutput(false, capture()), readIssue({}), 'w'))
    stepSync('Issue を比べる', () => {
      expect(issue).toEqual({ ref: createIssueReference(HOME, 5), title: 'T', state: 'open', body: '', pullRequests: [] })
    })
  })

  it('state が closed の Issue は closed にし、本文をそのまま写す', async () => {
    await explains('`readIssueOf` のテストです。state が CLOSED で本文がある場合に、closed の Issue になり本文が変わらないことを確認します。')
    const issue = stepSync('closed で本文のある Issue を写す', () => readIssueOf(createOutput(false, capture()), readIssue({ state: 'CLOSED', body: 'text' }), 'w'))
    stepSync('状態と本文を比べる', () => {
      expect(issue.state).toBe('closed')
      expect(issue.body).toBe('text')
    })
  })

  it('閉じる PR を、状態を読み替え、置き場所の取り方を変えて写し、状態が読めない PR は飛ばす', async () => {
    await explains('`readIssueOf` のテストです。閉じる PR の状態を読み替え、不明な状態の PR は飛ばします。repository が読めない PR は、Issue と同じ repository にすることを確認します。')
    const issue = stepSync('閉じる PR を持つ Issue を写す', () => readIssueOf(createOutput(false, capture()), readIssue({
      closed_by_pull_requests: {
        references: [
          { number: 1, state: 'MERGED', url: 'https://github.com/x/y/pull/1', repository: 'other/repo' },
          { number: 2, state: 'closed', url: 'https://github.com/x/y/pull/2' },
          { number: 3, state: 'OPEN', url: 'not a url' },
          { number: 4, state: 'DRAFT', url: 'https://github.com/x/y/pull/4' },
          { number: 5, state: 'OPEN', url: 'https://github.com/x/y/pull/5', repository: 'broken' },
        ],
      },
    }), 'w'))
    stepSync('閉じる PR を比べる', () => {
      expect(issue.pullRequests.map(pullRequest => [pullRequest.number, pullRequest.state, `${pullRequest.repository.owner}/${pullRequest.repository.repository}`])).toEqual([
        [1, 'merged', 'other/repo'],
        [2, 'closed', 'x/y'],
        [3, 'open', 'acme/app'],
        [5, 'open', 'x/y'],
      ])
      expect(issue.pullRequests[0]).toMatchObject({ headRefName: '', baseRefName: '', isDraft: false, isCrossRepository: false })
    })
  })

  it('html_url が Issue の URL でなければ、github-mcp-shape で止める', async () => {
    await explains('`readIssueOf` のテストです。html_url が Issue の URL でない場合に、その値を表示し、`github-mcp-shape` で止めることを確認します。')
    const io = capture()
    const read = { issue: { number: 5, title: 'T', state: 'OPEN', html_url: 'https://example.com/x' } }
    const stop = stepSync('html_url が Issue の URL でない Issue を写す', () => stopOf(() => readIssueOf(createOutput(false, io), read, 'reads.issues[1]')))
    stepSync('種別と表示を比べる', () => {
      expect(stop.kind).toBe('github-mcp-shape')
      expect(io.err.join('')).toContain('issue.html_url: not an Issue URL: https://example.com/x')
    })
  })
})

describe('cardsOf', () => {
  it('欄の値を、文字列・数・name・title の形から取り、欄の名前は小文字にする', async () => {
    await explains('`cardsOf` のテストです。欄の値が文字列・数・name を持つ object・title を持つ object の場合に、値の名前を取り、欄の名前を小文字にしてカードに入れることを確認します。')
    const cards = stepSync('形の違う値を持つ欄のカードを作る', () => cardsOf([items([{
      content: { number: 5, repository: 'acme/app' },
      fields: [
        { id: 1, name: 'Workflow', value: { name: 'Ready' } },
        { id: 2, name: 'Status', value: 'Todo' },
        { id: 3, name: 'Size', value: 3 },
        { id: 4, name: 'Sprint', value: { title: 'S1' } },
      ],
    }])]))
    stepSync('カードの欄を比べる', () => {
      expect(cards.get('acme/app#5')?.fields).toEqual(new Map([['workflow', 'Ready'], ['status', 'Todo'], ['size', '3'], ['sprint', 'S1']]))
    })
  })

  it('名前を取れない値の欄は、カードに入れない', async () => {
    await explains('`cardsOf` のテストです。null・真偽値の値と、name と title を持たない object の値と、値の無い欄は、カードに入れないことを確認します。')
    const cards = stepSync('名前を取れない値の欄のカードを作る', () => cardsOf([items([{
      content: { number: 5, repository: 'acme/app' },
      fields: [
        { id: 1, name: 'A', value: null },
        { id: 2, name: 'B', value: true },
        { id: 3, name: 'C', value: { other: 1 } },
        { id: 4, name: 'D' },
      ],
    }])]))
    stepSync('欄の数を比べる', () => {
      expect(cards.get('acme/app#5')?.fields.size).toBe(0)
    })
  })

  it('content が無いか repository が読めないカードは飛ばし、欄が無くても空の欄でカードにする', async () => {
    await explains('`cardsOf` のテストです。content が null か無い項目と repository が読めない項目は飛ばし、fields が null の項目は空の欄を持つカードにすることを確認します。')
    const cards = stepSync('content と repository が欠けた項目からカードを作る', () => cardsOf([
      items([
        { content: null, fields: [] },
        { fields: [] },
        { content: { number: 1, repository: 'broken' }, fields: [] },
        { content: { number: 2, repository: 'acme/app' }, fields: null },
      ]),
      { items: {} },
    ]))
    stepSync('カードの数と欄を比べる', () => {
      expect(cards.size).toBe(1)
      expect(cards.has('acme/app#2')).toBe(true)
      expect(cards.get('acme/app#2')?.fields.size).toBe(0)
    })
  })
})

describe('issueFactsOf', () => {
  const issue: ReadIssue = { ref: createIssueReference(HOME, 5), title: 'T', state: 'open', body: '', pullRequests: [] }
  const names = { column: 'Workflow', label: 'Status' }

  it('カードがあれば、欄の名前（小文字）で列と札を引く', async () => {
    await explains('`issueFactsOf` のテストです。カードが Workflow と Status の欄を持つ場合に、列と札の値を事実に入れ、種類の既定が task になることを確認します。')
    const card = { ref: issue.ref, fields: new Map([['workflow', 'Ready'], ['status', 'Todo']]) }
    const facts = stepSync('カードから Issue の事実を作る', () => issueFactsOf(issue, card, names))
    stepSync('事実を比べる', () => {
      expect(facts).toEqual({ ref: issue.ref, state: 'open', column: 'Ready', label: 'Todo', kind: 'task', branches: [], pullRequests: [] })
    })
  })

  it('カードが無ければ列と札を空にし、渡した種類を使う', async () => {
    await explains('`issueFactsOf` のテストです。カードが無い場合に、列と札が undefined になり、渡した種類 epic が事実に入ることを確認します。')
    const facts = stepSync('カード無しで種類を渡して Issue の事実を作る', () => issueFactsOf(issue, undefined, names, 'epic'))
    stepSync('列・札・種類を比べる', () => {
      expect(facts.column).toBeUndefined()
      expect(facts.label).toBeUndefined()
      expect(facts.kind).toBe('epic')
    })
  })
})

describe('subIssueTitlesOf', () => {
  it('番号か題の無い子は飛ばし、状態は大文字にする', async () => {
    await explains('`subIssueTitlesOf` のテストです。null の子・番号が null の子・題が無い子は飛ばし、状態を大文字にし、状態が無ければ空の文字にすることを確認します。')
    const read = ISSUE_READ_SUB_ISSUES.parse({
      sub_issues: [null, { number: null, title: 't' }, { number: 2 }, { number: 3, title: null }, { number: 4, title: 'Four', state: 'open' }, { number: 5, title: 'Five' }],
    })
    const titles = stepSync('子の題を取り出す', () => subIssueTitlesOf(read))
    stepSync('子の題を比べる', () => {
      expect(titles).toEqual([{ number: 4, state: 'OPEN', title: 'Four' }, { number: 5, state: '', title: 'Five' }])
    })
  })

  it('sub_issues が無ければ、空の配列を返す', async () => {
    await explains('`subIssueTitlesOf` のテストです。sub_issues が無い結果から、空の配列を返すことを確認します。')
    const titles = stepSync('sub_issues が無い結果から子の題を取り出す', () => subIssueTitlesOf({}))
    stepSync('子の題を比べる', () => {
      expect(titles).toEqual([])
    })
  })
})

describe('blockedByOf', () => {
  it('repository か html_url から参照を取り、状態を open と closed にそろえ、取れない前提は飛ばす', async () => {
    await explains('`blockedByOf` のテストです。前提が repository を持つ場合と html_url だけの場合に、参照と状態を取ります。どちらも無い前提は飛ばすことを確認します。')
    const read = ISSUE_DEPENDENCY_READ.parse({
      issues: [
        { number: 1, state: 'CLOSED', repository: 'other/repo' },
        { number: 2, state: 'open', html_url: 'https://github.com/x/y/issues/2' },
        { number: 3, state: 'open' },
        { number: 4, state: 'open', repository: 'broken' },
      ],
    })
    const blockers = stepSync('前提を取り出す', () => blockedByOf(read))
    stepSync('前提を比べる', () => {
      expect(blockers.map(entry => [entry.ref.number, `${entry.ref.repository.owner}/${entry.ref.repository.repository}`, entry.state])).toEqual([
        [1, 'other/repo', 'closed'],
        [2, 'x/y', 'open'],
      ])
    })
  })

  it('issues が無ければ、空の配列を返す', async () => {
    await explains('`blockedByOf` のテストです。issues が無い結果から、空の配列を返すことを確認します。')
    const blockers = stepSync('issues が無い結果から前提を取り出す', () => blockedByOf({}))
    stepSync('前提を比べる', () => {
      expect(blockers).toEqual([])
    })
  })
})

describe('projectFieldsOf と projectDefinitionsOf', () => {
  const read = PROJECTS_LIST_FIELDS.parse({
    fields: {
      fields: [
        { id: 11, node_id: 'PVTSSF_w', name: 'Workflow', data_type: 'single_select', options: [{ id: 'o1', name: { raw: 'Ready' } }] },
        { id: 12, name: 'Sprint', data_type: 'iteration', configuration: { iterations: [{ id: 'i1', title: { raw: 'S1' }, start_date: '2026-01-01' }, { id: 'i2', title: { raw: 'S2' } }] } },
        { id: 13, name: 'Labels', data_type: 'labels' },
      ],
    },
  })

  it('欄の ID を文字にし、data_type を大文字にし、選択肢と反復を options にまとめる', async () => {
    await explains('`projectFieldsOf` のテストです。選択肢を持つ欄と反復を持つ欄から、ID が文字で data_type が大文字の欄を作り、開始日のある反復だけ startDate を持つことを確認します。')
    const fields = stepSync('結果から欄を作る', () => projectFieldsOf(read))
    stepSync('欄を比べる', () => {
      expect(fields).toEqual([
        { id: '11', nodeId: 'PVTSSF_w', name: 'Workflow', dataType: 'SINGLE_SELECT', options: [{ id: 'o1', name: 'Ready' }] },
        { id: '12', nodeId: undefined, name: 'Sprint', dataType: 'ITERATION', options: [{ id: 'i1', name: 'S1', startDate: '2026-01-01' }, { id: 'i2', name: 'S2' }] },
        { id: '13', nodeId: undefined, name: 'Labels', dataType: 'LABELS', options: [] },
      ])
    })
  })

  it('fields が無ければ、空の配列を返す', async () => {
    await explains('`projectFieldsOf` のテストです。fields が null の結果から、空の配列を返すことを確認します。')
    const fields = stepSync('fields が null の結果から欄を作る', () => projectFieldsOf({ fields: { fields: null } }))
    stepSync('欄を比べる', () => {
      expect(fields).toEqual([])
    })
  })

  it('組み込みの欄を外し、ほかの欄の数の ID を書き込み用の ID へ直した定義を返す', async () => {
    await explains('`projectDefinitionsOf` のテストです。Labels の欄は定義にせず、Workflow と Sprint の欄は定義にして、fieldId を数の ID にすることを確認します。')
    const definitions = stepSync('欄から定義を作る', () => projectDefinitionsOf(projectFieldsOf(read), 'PVTSSF_w'))
    stepSync('定義の名前と fieldId を比べる', () => {
      expect(definitions.map(definition => [definition.name, definition.fieldId])).toEqual([['Workflow', '11'], ['Sprint', '12']])
    })
  })
})

describe('PROJECTS_LIST_FIELDS と PROJECTS_LIST_ITEMS', () => {
  const FIELD = { id: 11, node_id: 'PVTSSF_w', name: 'Workflow', data_type: 'single_select', options: [{ id: 'o1', name: { raw: 'Ready' } }] }
  const ITEM = { id: 1, content: { number: 5, repository: 'acme/app' }, fields: [{ id: 11, name: 'Workflow', value: { name: 'Ready' } }] }
  const PAGE_INFO = { hasNextPage: false, nextCursor: '' }

  it('content の text の形の欄とアイテムを、structuredContent の形と同じ欄とカードにする', async () => {
    await explains('`PROJECTS_LIST_FIELDS` と `PROJECTS_LIST_ITEMS` のテストです。`content` の text の平らな形を渡した場合に、`structuredContent` の形と同じ欄とカードになることを確認します。')
    const fromText = stepSync('text の形を読む', () => ({
      fields: projectFieldsOf(PROJECTS_LIST_FIELDS.parse({ fields: [{ ...FIELD, project_url: 'https://github.com/users/acme/projects/1' }], pageInfo: PAGE_INFO })),
      cards: cardsOf([PROJECTS_LIST_ITEMS.parse({ items: [ITEM], pageInfo: PAGE_INFO })]),
    }))
    const fromStructured = stepSync('structuredContent の形を読む', () => ({
      fields: projectFieldsOf(PROJECTS_LIST_FIELDS.parse({ method: 'list_project_fields', fields: { fields: [FIELD], pageInfo: PAGE_INFO } })),
      cards: cardsOf([PROJECTS_LIST_ITEMS.parse({ method: 'list_project_items', items: { items: [ITEM], pageInfo: PAGE_INFO } })]),
    }))
    stepSync('2 つの形の欄とカードを比べる', () => {
      expect(fromText).toEqual(fromStructured)
      expect(fromText.fields).toEqual([{ id: '11', nodeId: 'PVTSSF_w', name: 'Workflow', dataType: 'SINGLE_SELECT', options: [{ id: 'o1', name: 'Ready' }] }])
      expect(fromText.cards.get('acme/app#5')?.fields).toEqual(new Map([['workflow', 'Ready']]))
    })
  })

  it('text の形は、ほかの鍵を残して structuredContent の形に包み直し、欄が null なら空として読む', async () => {
    await explains('`PROJECTS_LIST_FIELDS` と `PROJECTS_LIST_ITEMS` のテストです。text の形の `method` などの鍵を残して包み直し、一覧が `null` の場合は空の欄とカードにすることを確認します。')
    const fields = stepSync('欄が null の text の形を読む', () => PROJECTS_LIST_FIELDS.parse({ method: 'list_project_fields', fields: null, pageInfo: PAGE_INFO }))
    const read = stepSync('アイテムが null の text の形を読む', () => PROJECTS_LIST_ITEMS.parse({ items: null }))
    stepSync('包み直した値と、欄とカードを比べる', () => {
      expect(fields).toEqual({ method: 'list_project_fields', fields: { fields: null, pageInfo: PAGE_INFO } })
      expect(read).toEqual({ items: { items: null } })
      expect(projectFieldsOf(fields)).toEqual([])
      expect(cardsOf([read]).size).toBe(0)
    })
  })

  it('text の形の欄が誤った値を持つと、渡した値の path を添えて github-mcp-shape で止める', async () => {
    await explains('`PROJECTS_LIST_FIELDS` のテストです。text の形の欄の ID が数でない場合に、包み直す前の `fields[0].id` を表示して止めることを確認します。')
    const fromText = capture()
    const textStop = stepSync('ID が文字の text の形を確かめる', () => stopOf(() => parseOfficial(createOutput(false, fromText), 'projects_list', PROJECTS_LIST_FIELDS, { fields: [{ ...FIELD, id: 'x' }] }, 'reads.fields')))
    const fromStructured = capture()
    const structuredStop = stepSync('ID が文字の structuredContent の形を確かめる', () => stopOf(() => parseOfficial(createOutput(false, fromStructured), 'projects_list', PROJECTS_LIST_FIELDS, { fields: { fields: [{ ...FIELD, id: 'x' }] } }, 'reads.fields')))
    stepSync('種別と表示の path を比べる', () => {
      expect([textStop.kind, structuredStop.kind]).toEqual(['github-mcp-shape', 'github-mcp-shape'])
      expect(fromText.err.join('')).toContain('\n  fields[0].id: ')
      expect(fromText.err.join('')).not.toContain('fields.fields')
      expect(fromStructured.err.join('')).toContain('\n  fields.fields[0].id: ')
    })
  })
})

describe('ISSUE_READ_GET・ISSUE_READ_COMMENTS・ISSUE_READ_SUB_ISSUES', () => {
  const ISSUE = { number: 5, title: 'T', state: 'OPEN', body: 'b', html_url: ISSUE_URL, closed_by_pull_requests: { references: [{ number: 7, state: 'MERGED', url: 'https://github.com/acme/app/pull/7' }] } }
  const COMMENTS = [{ id: 1, html_url: `${ISSUE_URL}#issuecomment-1`, body: 'c', user: { login: 'octo' } }]
  const SUB_ISSUES = [{ number: 6, title: 'Six', state: 'open' }, { number: 7, title: 'Seven', state: 'closed' }]

  it('get の content の text の形の Issue を、structuredContent の形と同じ Issue にする', async () => {
    await explains('`ISSUE_READ_GET` のテストです。`content` の text の形の Issue の object を渡した場合に、`structuredContent` の形と同じ値と Issue になることを確認します。')
    const fromText = stepSync('text の形を読む', () => ISSUE_READ_GET.parse(ISSUE))
    const fromStructured = stepSync('structuredContent の形を読む', () => ISSUE_READ_GET.parse({ method: 'get', issue: ISSUE }))
    stepSync('2 つの形の値と Issue を比べる', () => {
      expect(fromText).toEqual({ issue: ISSUE })
      const output = createOutput(false, capture())
      expect(readIssueOf(output, fromText, 'w')).toEqual(readIssueOf(output, fromStructured, 'w'))
    })
  })

  it('get_comments の content の text の形の配列を、structuredContent の形と同じコメントにする', async () => {
    await explains('`ISSUE_READ_COMMENTS` のテストです。`content` の text の形のコメントの配列を渡した場合に、`structuredContent` の形と同じコメントになることを確認します。')
    const fromText = stepSync('text の形を読む', () => ISSUE_READ_COMMENTS.parse(COMMENTS))
    const fromStructured = stepSync('structuredContent の形を読む', () => ISSUE_READ_COMMENTS.parse({ method: 'get_comments', comments: COMMENTS }))
    stepSync('2 つの形のコメントを比べる', () => {
      expect(fromText).toEqual({ comments: COMMENTS })
      expect(fromText.comments).toEqual(fromStructured.comments)
    })
  })

  it('get_sub_issues の content の text の形の配列を、structuredContent の形と同じ子の題にする', async () => {
    await explains('`ISSUE_READ_SUB_ISSUES` のテストです。`content` の text の形の sub-issue の配列を渡した場合に、`structuredContent` の形と同じ子の題になることを確認します。')
    const fromText = stepSync('text の形を読む', () => ISSUE_READ_SUB_ISSUES.parse(SUB_ISSUES))
    const fromStructured = stepSync('structuredContent の形を読む', () => ISSUE_READ_SUB_ISSUES.parse({ method: 'get_sub_issues', sub_issues: SUB_ISSUES }))
    stepSync('2 つの形の子の題を比べる', () => {
      expect(subIssueTitlesOf(fromText)).toEqual(subIssueTitlesOf(fromStructured))
      expect(subIssueTitlesOf(fromText)).toEqual([{ number: 6, state: 'OPEN', title: 'Six' }, { number: 7, state: 'CLOSED', title: 'Seven' }])
    })
  })

  it('get_sub_issues の content の text の形が null なら、子の無い結果として読む', async () => {
    await explains('`ISSUE_READ_SUB_ISSUES` のテストです。Go の nil の slice を写した `null` を text の形で渡した場合に、子の題が空になることを確認します。')
    const read = stepSync('null の text の形を読む', () => ISSUE_READ_SUB_ISSUES.parse(null))
    stepSync('包み直した値と子の題を比べる', () => {
      expect(read).toEqual({ sub_issues: null })
      expect(subIssueTitlesOf(read)).toEqual([])
    })
  })

  it('content の text の形の誤りは、渡した値の path を添えて github-mcp-shape で止める', async () => {
    await explains('`ISSUE_READ_GET` と `ISSUE_READ_COMMENTS` のテストです。text の形で `html_url` が不足している場合に、包み直す前の `html_url` や `[0].html_url` を表示して止めることを確認します。')
    const issue = stepSync('html_url の無い get の text の形を確かめる', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, { number: 5, title: 'T', state: 'OPEN' }, 'reads.issues[0]')))
    const comments = stepSync('html_url の無い get_comments の text の形を確かめる', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_COMMENTS, [{ id: 1 }], 'reads.comments')))
    const method = stepSync('issue の無い get の structuredContent の形を確かめる', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, { method: 'get' }, 'reads.issues[0]')))
    stepSync('種別と表示の path を比べる', () => {
      expect([issue.stop.kind, comments.stop.kind, method.stop.kind]).toEqual(['github-mcp-shape', 'github-mcp-shape', 'github-mcp-shape'])
      expect(issue.text).toContain('\n  html_url: ')
      expect(issue.text).not.toContain('issue.html_url')
      expect(comments.text).toContain('\n  [0].html_url: ')
      expect(comments.text).not.toContain('comments[0]')
      expect(method.text).toContain('\n  issue: ')
    })
  })

  it('html_url が Issue の URL でなければ、text の形と structuredContent の形のそれぞれの path で止める', async () => {
    await explains('`ISSUE_READ_GET` のテストです。`html_url` が Issue の URL でない場合に、2 つの形のそれぞれの path（`html_url` と `issue.html_url`）と誤った URL を表示することを確認します。')
    const fromText = stepSync('URL の誤った text の形を確かめる', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, { ...ISSUE, html_url: 'https://example.com/x' }, 'reads.issues[0]')))
    const fromStructured = stepSync('URL の誤った structuredContent の形を確かめる', () => shapeStopOf(output => parseOfficial(output, 'issue_read', ISSUE_READ_GET, { method: 'get', issue: { ...ISSUE, html_url: 'https://example.com/x' } }, 'reads.issues[0]')))
    stepSync('種別と表示を比べる', () => {
      expect([fromText.stop.kind, fromStructured.stop.kind]).toEqual(['github-mcp-shape', 'github-mcp-shape'])
      expect(fromText.text).toContain('\n  html_url: not an Issue URL: https://example.com/x')
      expect(fromText.text).not.toContain('issue.html_url')
      expect(fromStructured.text).toContain('\n  issue.html_url: not an Issue URL: https://example.com/x')
    })
  })
})

describe('issueFieldDefinitionsOf', () => {
  it('full_database_id があればそれを、無ければ id を、書くときの ID にする', async () => {
    await explains('`issueFieldDefinitionsOf` のテストです。full_database_id が数の場合・無い場合に、書くときの ID を文字にした full_database_id か id にすることと、選択肢の id が無くても写すことを確認します。')
    const read = LIST_ISSUE_FIELDS.parse([
      { id: 'IF_1', name: 'Priority', data_type: 'single_select', full_database_id: 99, options: [{ id: 'p1', name: 'High' }, { name: 'Low' }] },
      { id: 'IF_2', name: 'Note', data_type: 'text' },
    ])
    const definitions = stepSync('結果から Issue の欄の定義を作る', () => issueFieldDefinitionsOf(read))
    stepSync('定義の名前・fieldId・選択肢を比べる', () => {
      expect(definitions.map(definition => [definition.name, definition.fieldId])).toEqual([['Priority', '99'], ['Note', 'IF_2']])
      expect(definitions[0]?.options).toEqual([{ id: 'p1', name: 'High' }, { name: 'Low' }])
    })
  })

  it('結果が null なら、空の配列を返す', async () => {
    await explains('`issueFieldDefinitionsOf` のテストです。結果が null の場合に、空の配列を返すことを確認します。')
    const definitions = stepSync('null の結果から Issue の欄の定義を作る', () => issueFieldDefinitionsOf(null))
    stepSync('定義を比べる', () => {
      expect(definitions).toEqual([])
    })
  })
})

describe('issueTypeNamesOf', () => {
  it('名前の無い type と、使えない type は外す', async () => {
    await explains('`issueTypeNamesOf` のテストです。名前が null か無い type と、is_enabled が false の type を外し、使える type の名前だけを返すことを確認します。')
    const names = stepSync('type の名前を取り出す', () => issueTypeNamesOf([{ name: 'Task', is_enabled: true }, { name: 'Bug' }, { name: null }, {}, { name: 'Old', is_enabled: false }]))
    stepSync('名前を比べる', () => {
      expect(names).toEqual(['Task', 'Bug'])
    })
  })

  it('結果が null なら、空の配列を返す', async () => {
    await explains('`issueTypeNamesOf` のテストです。結果が null の場合に、空の配列を返すことを確認します。')
    const names = stepSync('null の結果から type の名前を取り出す', () => issueTypeNamesOf(null))
    stepSync('名前を比べる', () => {
      expect(names).toEqual([])
    })
  })
})

describe('collaboratorLoginsOf', () => {
  it('collaborator の login を並べ、items が無ければ空の配列を返す', async () => {
    await explains('`collaboratorLoginsOf` のテストです。items がある結果からは login を並べ、items が無い結果からは空の配列を返すことを確認します。')
    const withItems = stepSync('items がある結果から login を取り出す', () => collaboratorLoginsOf({ items: [{ login: 'a' }, { login: 'b' }] }))
    const withoutItems = stepSync('items が無い結果から login を取り出す', () => collaboratorLoginsOf({}))
    stepSync('login を比べる', () => {
      expect(withItems).toEqual(['a', 'b'])
      expect(withoutItems).toEqual([])
    })
  })
})
