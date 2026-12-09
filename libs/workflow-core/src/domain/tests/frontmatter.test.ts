import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { JSON_NULL } from '../json-null.js'
import { PecotError } from '../errors.js'
import {
  FrontmatterError,
  parseFrontmatter,
  parsePullRequestContent,
  stripFrontmatter,
  stripLeadingHtmlComment,
  validateIssueFrontmatter,
  validatePullRequestFrontmatter,
} from '../frontmatter.js'

function catchFrontmatterError(run: () => unknown): FrontmatterError {
  try {
    run()
  }
  catch (error: unknown) {
    if (error instanceof FrontmatterError) return error
    throw error
  }
  throw new Error('FrontmatterError was not thrown')
}

const ISSUE_BASE = { title: 'テスト', type: 'task', repository: 'owner/repo', status: 'ready' }

describe('FrontmatterError', () => {
  it('FrontmatterError は PecotError を継承する', async () => {
    await explains('フロントマターの誤りを表す例外 `FrontmatterError` のテストです。`PecotError` を継承していることを確認します。')
    const error = givenStepSync('メッセージ x の FrontmatterError がある', () => new FrontmatterError('x'))
    const isInherited = whenStepSync('その例外が PecotError かを調べる', () => error instanceof PecotError)
    thenStepSync('PecotError を継承している', () => {
      expect(isInherited).toBe(true)
    })
  })
})

describe('validateIssueFrontmatter', () => {
  it('必須のフィールドだけを渡すと、labels を空配列、parent_epic を undefined にして返す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。必須のフィールドだけを渡した場合に、指定した値をそのまま返し、`labels` を空の配列、`parent_epic` を `undefined` にすることを確認します。')
    const input = givenStepSync('必須のフィールドだけを持つフロントマターがある', () => ({ title: 'テスト機能の実装', type: 'task', repository: 'owner/repo', status: 'ready' }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('指定した値を返し、labels は空の配列、parent_epic は存在しない', () => {
      expect(fm.title).toBe('テスト機能の実装')
      expect(fm.type).toBe('task')
      expect(fm.repository).toBe('owner/repo')
      expect(fm.status).toBe('ready')
      expect(fm.labels).toEqual([])
      expect(fm.parent_epic).toBeUndefined()
    })
  })

  it('すべてのフィールドを渡すと、渡した値をそのまま返す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。すべてのフィールドを渡した場合に、渡した値をそのまま返すことを確認します。')
    const input = givenStepSync('すべてのフィールドを持つフロントマターがある', () => ({
      title: 'バグ修正',
      type: 'bug',
      repository: 'owner/repo',
      status: 'active',
      labels: ['bug', 'urgent'],
      parent_epic: 123,
      order: 1,
    }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('渡した type・status・labels・parent_epic・order をそのまま返す', () => {
      expect(fm.type).toBe('bug')
      expect(fm.status).toBe('active')
      expect(fm.labels).toEqual(['bug', 'urgent'])
      expect(fm.parent_epic).toBe(123)
      expect(fm.order).toBe(1)
    })
  })

  it.for([
    { name: 'priority: high', extra: { priority: 'high' } },
    { name: 'size: s', extra: { size: 's' } },
    { name: '選べない値の priority: urgent', extra: { priority: 'urgent' } },
    { name: 'priority・size の空文字列', extra: { priority: '', size: '' } },
  ])('旧いテンプレートの $name を渡すと、止めずに読み捨てる', async ({ name, extra }) => {
    await explains(`Issue のフロントマターを検証する、\`validateIssueFrontmatter\` のテストです。旧いテンプレートで使っていた ${name} を渡した場合に、エラーにせず、その項目を除いた結果を返すことを確認します。`)
    const input = givenStepSync(`旧いテンプレートの ${name} を持つフロントマターがある`, () => ({ ...ISSUE_BASE, ...extra }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('旧い項目を除き、blocked_by と labels を空にした結果を返す', () => {
      expect(fm).toEqual({ ...ISSUE_BASE, blocked_by: [], labels: [] })
    })
  })

  it('定義にない type を渡すと、FrontmatterError の例外が発生する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。定義にない `type` を渡した場合に、`FrontmatterError` の例外が発生することを確認します。')
    const input = givenStepSync('定義にない type を持つフロントマターがある', () => ({ ...ISSUE_BASE, type: 'invalid' }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('FrontmatterError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(FrontmatterError)
    })
  })

  it('定義にない status を渡すと、FrontmatterError の例外が発生する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。定義にない `status` を渡した場合に、`FrontmatterError` の例外が発生することを確認します。')
    const input = givenStepSync('定義にない status を持つフロントマターがある', () => ({ ...ISSUE_BASE, status: 'invalid' }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('FrontmatterError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(FrontmatterError)
    })
  })

  it('parent_epic と order に空文字列を渡すと、未指定として扱う', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`parent_epic` と `order` に空文字列を渡した場合に、どちらも `undefined`（未指定）になることを確認します。')
    const input = givenStepSync('parent_epic と order が空文字列のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: '', order: '' }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('parent_epic と order を持たない', () => {
      expect(fm.parent_epic).toBeUndefined()
      expect(fm.order).toBeUndefined()
    })
  })

  it('parent_epic と order を両方渡すと、検証を通して両方の値を返す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`parent_epic` と `order` を両方渡した場合に、検証を通り、両方の値を返すことを確認します。')
    const input = givenStepSync('parent_epic が 353 で order が 1 のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: 353, order: 1 }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('parent_epic は 353、order は 1 になる', () => {
      expect(fm.parent_epic).toBe(353)
      expect(fm.order).toBe(1)
    })
  })

  it('parent_epic だけを渡すと、order を undefined にして返す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`parent_epic` だけを渡した場合に、`order` を `undefined` にして返すことを確認します。')
    const input = givenStepSync('parent_epic だけが 353 のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: 353 }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('parent_epic は 353 で、order は存在しない', () => {
      expect(fm.parent_epic).toBe(353)
      expect(fm.order).toBeUndefined()
    })
  })

  it('status を省くと、undefined にして返す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`status` を省略した場合に、`status` を `undefined` にして返すことを確認します。')
    const input = givenStepSync('status を持たないフロントマターがある', () => ({ title: 'T', type: 'task', repository: 'owner/repo' }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('status は存在しない', () => {
      expect(fm.status).toBeUndefined()
    })
  })

  it.for([
    { name: 'docs', lane: 'docs', expected: 'docs' },
    { name: '空文字列', lane: '', expected: undefined },
    { name: 'null', lane: JSON_NULL, expected: undefined },
  ])('lane に $name を渡すと、$expected にして返す', async ({ name, lane, expected }) => {
    await explains(`Issue のフロントマターを検証する、\`validateIssueFrontmatter\` のテストです。\`lane\` に ${name} を渡した場合に、\`${String(expected)}\` を返すことを確認します。`)
    const input = givenStepSync(`lane が ${name} のフロントマターがある`, () => ({ ...ISSUE_BASE, lane }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync(`lane は ${String(expected)} になる`, () => {
      expect(fm.lane).toBe(expected)
    })
  })

  it('lane が文字列でないと、検証の誤りにする', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`lane` に文字列以外（配列）を渡した場合に、`FrontmatterError` の例外が発生することを確認します。')
    const input = givenStepSync('lane が配列のフロントマターがある', () => ({ ...ISSUE_BASE, lane: ['docs'] }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('FrontmatterError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(FrontmatterError)
    })
  })

  it('blocked_by を省くと、空の一覧にして返す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`blocked_by` を省略した場合と、空の配列や `null` を渡した場合に、どれも空の配列を返すことを確認します。')
    const inputs = givenStepSync('blocked_by を省いたものと、空の配列のものと、null のものがある', () => ({
      omitted: { ...ISSUE_BASE },
      empty: { ...ISSUE_BASE, blocked_by: [] },
      nulled: { ...ISSUE_BASE, blocked_by: JSON_NULL },
    }))
    const results = whenStepSync('それぞれ Issue のフロントマターを検証する', () => ({
      omitted: validateIssueFrontmatter(inputs.omitted).blocked_by,
      empty: validateIssueFrontmatter(inputs.empty).blocked_by,
      nulled: validateIssueFrontmatter(inputs.nulled).blocked_by,
    }))
    thenStepSync('どの blocked_by も空の配列になる', () => {
      expect(results.omitted).toEqual([])
      expect(results.empty).toEqual([])
      expect(results.nulled).toEqual([])
    })
  })
})

describe('validateIssueFrontmatter の blocked_by', () => {
  const NO_STATUS = { title: 'テスト', type: 'task', repository: 'owner/repo' }

  it('wait を省略すると stack にし、issue と reason は渡した値で返す', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`wait` を省略した前提は `stack` として扱い、`wait` が `merge` の前提は `reason` の前後の空白を除いて返すことを確認します。')
    const input = givenStepSync('wait を省いた前提と、wait が merge で reason の前後に空白がある前提を持つフロントマターがある', () => ({ ...NO_STATUS, blocked_by: [{ issue: 'phase1' }, { issue: 'acme/demo/3', wait: 'merge', reason: '  既定のブランチから配られる  ' }] }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('wait を省いた前提は stack になり、merge の前提は空白を除いた reason を持つ', () => {
      expect(fm.blocked_by).toEqual([
        { issue: 'phase1', wait: 'stack', reason: undefined },
        { issue: 'acme/demo/3', wait: 'merge', reason: '既定のブランチから配られる' },
      ])
    })
  })

  it('blocked_by があり status が blocked の場合は、検証を通す', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`blocked_by` があり、`status` が `blocked` の場合に、検証を通り、`status` が `blocked` のまま返ることを確認します。')
    const input = givenStepSync('status が blocked で blocked_by を持つフロントマターがある', () => ({ ...NO_STATUS, status: 'blocked', blocked_by: [{ issue: 'phase1' }] }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('status は blocked のまま返る', () => {
      expect(fm.status).toBe('blocked')
    })
  })

  it('stack の前提に reason がある場合も、検証を通す', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`wait` が `stack` の前提に `reason` がある場合でも、例外が発生しないことを確認します。')
    const input = givenStepSync('wait が stack で reason もある前提を持つフロントマターがある', () => ({ ...NO_STATUS, blocked_by: [{ issue: 'phase1', wait: 'stack', reason: '理由' }] }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('例外を発生させない', () => {
      expect(() => replay(outcome)).not.toThrow()
    })
  })

  it('reason がない wait: merge は、merge-without-reason の誤りにする', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`wait` が `merge` で `reason` が存在しない場合に、種類が `merge-without-reason` の `FrontmatterError` が発生することを確認します。')
    const input = givenStepSync('wait が merge で reason がない前提を持つフロントマターがある', () => ({ ...NO_STATUS, blocked_by: [{ issue: 'phase1', wait: 'merge' }] }))
    const error = whenStepSync('Issue のフロントマターを検証して、発生した例外を受け取る', () => catchFrontmatterError(() => validateIssueFrontmatter(input)))
    thenStepSync('例外の種類は merge-without-reason になる', () => {
      expect(error.kind).toBe('merge-without-reason')
    })
  })

  it('reason が空白だけの wait: merge も、merge-without-reason の誤りにする', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`wait` が `merge` で `reason` が空白だけの場合に、種類が `merge-without-reason` の `FrontmatterError` が発生することを確認します。')
    const input = givenStepSync('wait が merge で reason が空白だけの前提を持つフロントマターがある', () => ({ ...NO_STATUS, blocked_by: [{ issue: 'phase1', wait: 'merge', reason: ' '.repeat(3) }] }))
    const error = whenStepSync('Issue のフロントマターを検証して、発生した例外を受け取る', () => catchFrontmatterError(() => validateIssueFrontmatter(input)))
    thenStepSync('例外の種類は merge-without-reason になる', () => {
      expect(error.kind).toBe('merge-without-reason')
    })
  })

  it('複数行の reason は、検証の誤りにする', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`reason` が複数行の場合に、`reason must be a single line` を含むメッセージで例外が発生することを確認します。')
    const input = givenStepSync('reason が複数行の前提を持つフロントマターがある', () => ({ ...NO_STATUS, blocked_by: [{ issue: 'phase1', wait: 'merge', reason: '一行目\n二行目' }] }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('reason は 1 行でなければならないことを示す例外を発生させる', () => {
      expect(() => replay(outcome))
        .toThrow('validation error:\n  - blocked_by.0.reason: Value error, reason must be a single line')
    })
  })

  it('wait が stack でも merge でもない場合は、選択肢を示すエラーにする', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`wait` が `stack` でも `merge` でもない値の場合に、`stack` か `merge` を指定するよう示すメッセージで例外が発生することを確認します。')
    const input = givenStepSync('wait が stack でも merge でもない前提を持つフロントマターがある', () => ({ ...NO_STATUS, blocked_by: [{ issue: 'phase1', wait: 'later' }] }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('stack か merge を指定するよう示す例外を発生させる', () => {
      expect(() => replay(outcome))
        .toThrow('  - blocked_by.0.wait: Input should be \'stack\' or \'merge\'')
    })
  })

  it.for([
    { name: 'issue が文字列でない', entry: { issue: 12 }, expected: '  - blocked_by.0.issue: Input should be a valid string' },
    { name: 'issue が存在しない', entry: { wait: 'stack' }, expected: '  - blocked_by.0.issue: Field required' },
    { name: 'issue が空', entry: { issue: ' ' }, expected: '  - blocked_by.0.issue: String should have at least 1 character' },
  ])('次の blocked_by を渡すと、検証の誤りにする: $name', async ({ name, entry, expected }) => {
    await explains(`Issue のフロントマターの \`blocked_by\` を検証する、\`validateIssueFrontmatter\` のテストです。「${name}」の場合に、\`${expected}\` を含むメッセージで例外が発生することを確認します。`)
    const input = givenStepSync(`${name} 前提を持つフロントマターがある`, () => ({ ...NO_STATUS, blocked_by: [entry] }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync(`${expected} を含むメッセージの例外を発生させる`, () => {
      expect(() => replay(outcome)).toThrow(expected)
    })
  })

  it('blocked_by が配列でない場合は、検証の誤りにする', async () => {
    await explains('Issue のフロントマターの `blocked_by` を検証する、`validateIssueFrontmatter` のテストです。`blocked_by` に配列以外（文字列）を渡した場合に、`Input should be a valid list` を含むメッセージで例外が発生することを確認します。')
    const input = givenStepSync('blocked_by が文字列のフロントマターがある', () => ({ ...NO_STATUS, blocked_by: 'phase1' }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('blocked_by が配列でないことを示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('  - blocked_by: Input should be a valid list')
    })
  })

  it.for([
    { name: 'blocked_by と status: ready の併記', input: { ...NO_STATUS, status: 'ready', blocked_by: [{ issue: 'phase1' }] }, expected: 'status: ready cannot be set together with blocked_by' },
    { name: 'blocked_by がない status: blocked', input: { ...NO_STATUS, status: 'blocked' }, expected: 'status: blocked requires blocked_by' },
    { name: 'blocked_by が空の status: blocked', input: { ...NO_STATUS, status: 'blocked', blocked_by: [] }, expected: 'status: blocked requires blocked_by' },
    { name: 'Epic の blocked_by', input: { ...NO_STATUS, type: 'epic', blocked_by: [{ issue: 'phase1' }] }, expected: 'blocked_by cannot be set for type epic' },
    { name: 'Tracker の blocked_by', input: { ...NO_STATUS, type: 'tracker', blocked_by: [{ issue: 'phase1' }] }, expected: 'blocked_by cannot be set for type tracker' },
  ])('次の指定をすると、検証の誤りにする: $name', async ({ name, input, expected }) => {
    await explains(`Issue のフロントマターの \`blocked_by\` を検証する、\`validateIssueFrontmatter\` のテストです。「${name}」を指定した場合に、\`validation error:\` に続けて \`${expected}\` を含むメッセージで例外が発生することを確認します。`)
    const frontmatter = givenStepSync(`${name}のフロントマターがある`, () => input)
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(frontmatter)))
    thenStepSync(`${expected} を含むメッセージの例外を発生させる`, () => {
      expect(() => replay(outcome)).toThrow(`validation error:\n  - : Value error, ${expected}`)
    })
  })
})

describe('validateIssueFrontmatter の parallel と order', () => {
  it('parallel に値がある場合は、種類 parallel の誤りにする', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` の `parallel` と `order` のテストです。`parallel` に値を渡した場合に、種類が `parallel` の `FrontmatterError` が発生することを確認します。')
    const input = givenStepSync('parallel に値を持つフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: 353, order: 4, parallel: 'b' }))
    const error = whenStepSync('Issue のフロントマターを検証して、発生した例外を受け取る', () => catchFrontmatterError(() => validateIssueFrontmatter(input)))
    thenStepSync('例外の種類は parallel になる', () => {
      expect(error.kind).toBe('parallel')
    })
  })

  it('type の誤りなどほかの誤りと重なっても、種類 parallel の誤りを優先する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` の `parallel` と `order` のテストです。`type` が不正で、同時に `parallel` に値がある場合でも、種類が `parallel` の誤りが優先されることを確認します。')
    const input = givenStepSync('type が不正で、parallel に値を持つフロントマターがある', () => ({ ...ISSUE_BASE, type: 'nope', parallel: 'a' }))
    const error = whenStepSync('Issue のフロントマターを検証して、発生した例外を受け取る', () => catchFrontmatterError(() => validateIssueFrontmatter(input)))
    thenStepSync('例外の種類は parallel になる', () => {
      expect(error.kind).toBe('parallel')
    })
  })

  it('order が存在しなくても、parallel に値があれば種類 parallel の誤りにする', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` の `parallel` と `order` のテストです。`order` を渡さない場合でも、`parallel` に値があれば、種類が `parallel` の誤りになることを確認します。')
    const input = givenStepSync('order なしで、parallel に値を持つフロントマターがある', () => ({ ...ISSUE_BASE, parallel: 'a' }))
    const error = whenStepSync('Issue のフロントマターを検証して、発生した例外を受け取る', () => catchFrontmatterError(() => validateIssueFrontmatter(input)))
    thenStepSync('例外の種類は parallel になる', () => {
      expect(error.kind).toBe('parallel')
    })
  })

  it.for(['', JSON_NULL])('parallel が %j の場合は、検証を通す', async (value) => {
    await explains(`Issue のフロントマターを検証する、\`validateIssueFrontmatter\` の \`parallel\` と \`order\` のテストです。\`parallel\` が \`${JSON.stringify(value)}\` の場合に、例外が発生しないことを確認します。`)
    const input = givenStepSync(`parallel が ${JSON.stringify(value)} のフロントマターがある`, () => ({ ...ISSUE_BASE, parent_epic: 353, order: 4, parallel: value }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('例外を発生させない', () => {
      expect(() => replay(outcome)).not.toThrow()
    })
  })

  it('order を指定して parent_epic が存在しない場合は、エラーにする', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` の `parallel` と `order` のテストです。`order` だけを指定した場合に、`parent_epic is required when order is set` を含むメッセージで例外が発生することを確認します。')
    const input = givenStepSync('order だけで parent_epic のないフロントマターがある', () => ({ ...ISSUE_BASE, order: 1 }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('order を指すなら parent_epic が必要だと示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('parent_epic is required when order is set')
    })
  })

  it('order が 0 の場合は、エラーにする', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` の `parallel` と `order` のテストです。`order` が `0` の場合に、1 以上の整数を求めるメッセージで例外が発生することを確認します。')
    const input = givenStepSync('order が 0 のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: 353, order: 0 }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('1 以上の整数を求める例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('integer of 1 or more')
    })
  })

  it('order が負の値の場合は、エラーにする', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` の `parallel` と `order` のテストです。`order` が負の値の場合に、1 以上の整数を求めるメッセージで例外が発生することを確認します。')
    const input = givenStepSync('order が負の値のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: 353, order: -1 }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('1 以上の整数を求める例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('integer of 1 or more')
    })
  })

  it('parent_epic に owner/repo/N の形式を指定でき、文字列のまま保持する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`parent_epic` に `acme-labs/aist-roadmap/21` の形式を渡した場合に、文字列のまま返すことを確認します。')
    const input = givenStepSync('parent_epic が acme-labs/aist-roadmap/21 の形式のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: 'acme-labs/aist-roadmap/21', order: 1 }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('parent_epic は文字列のまま、order は 1 になる', () => {
      expect(fm.parent_epic).toBe('acme-labs/aist-roadmap/21')
      expect(fm.order).toBe(1)
    })
  })

  it('parent_epic の数字の文字列は、整数に変換する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`parent_epic` に数字だけの文字列（`21`）を渡した場合に、整数の `21` に変換して返すことを確認します。')
    const input = givenStepSync('parent_epic が数字の文字列 21 のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: '21', order: 1 }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('parent_epic は整数の 21 になる', () => {
      expect(fm.parent_epic).toBe(21)
    })
  })

  it('parent_epic の整数は、そのまま保持する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`parent_epic` に整数を渡した場合に、同じ整数を返すことを確認します。')
    const input = givenStepSync('parent_epic が整数 21 のフロントマターがある', () => ({ ...ISSUE_BASE, parent_epic: 21, order: 1 }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('parent_epic は整数の 21 のままになる', () => {
      expect(fm.parent_epic).toBe(21)
    })
  })

  it('template を省略すると、未指定として扱う', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`template` を省略した場合に、`template` が `undefined` になることを確認します。')
    const input = givenStepSync('template を持たないフロントマターがある', () => ISSUE_BASE)
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('template は存在しない', () => {
      expect(fm.template).toBeUndefined()
    })
  })

  it('template に task-implement を指定すると、検証を通す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`template` に `task-implement` を指定した場合に、その値を返すことを確認します。')
    const input = givenStepSync('template が task-implement のフロントマターがある', () => ({ ...ISSUE_BASE, title: 'フェーズ1', template: 'task-implement' }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('template は task-implement になる', () => {
      expect(fm.template).toBe('task-implement')
    })
  })

  it('template が type と同じ値でも、検証を通す', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`template` に `type` と同じ `task` を指定した場合でも、その値を返すことを確認します。')
    const input = givenStepSync('template が type と同じ task のフロントマターがある', () => ({ ...ISSUE_BASE, template: 'task' }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('template は task になる', () => {
      expect(fm.template).toBe('task')
    })
  })

  it('定義にない template を指定すると、FrontmatterError の例外が発生する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。定義にない `template` を指定した場合に、`FrontmatterError` の例外が発生することを確認します。')
    const input = givenStepSync('定義にない template を持つフロントマターがある', () => ({ ...ISSUE_BASE, template: 'invalid-template' }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('FrontmatterError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(FrontmatterError)
    })
  })

  it('template に空文字列を渡すと、未指定として扱う', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`template` に空文字列を渡した場合に、`undefined`（未指定）になることを確認します。')
    const input = givenStepSync('template が空文字列のフロントマターがある', () => ({ ...ISSUE_BASE, template: '' }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('template は存在しない', () => {
      expect(fm.template).toBeUndefined()
    })
  })

  it('template・parent_epic・order に null を渡すと、未指定として扱う', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`template`・`parent_epic`・`order` に `null` を渡した場合に、すべて `undefined`（未指定）になることを確認します。')
    const input = givenStepSync('template・parent_epic・order が null のフロントマターがある', () => ({ ...ISSUE_BASE, template: JSON_NULL, parent_epic: JSON_NULL, order: JSON_NULL }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('template・parent_epic・order は存在しない', () => {
      expect(fm.template).toBeUndefined()
      expect(fm.parent_epic).toBeUndefined()
      expect(fm.order).toBeUndefined()
    })
  })

  it('検証した値は、変更できないように凍結する', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。検証した結果のオブジェクトと、その `labels` が、`Object.freeze` で凍結されていることを確認します。')
    const input = givenStepSync('labels を持つフロントマターがある', () => ({ ...ISSUE_BASE, labels: ['a'] }))
    const fm = whenStepSync('Issue のフロントマターを検証する', () => validateIssueFrontmatter(input))
    thenStepSync('結果と labels がどちらも凍結されている', () => {
      expect(Object.isFrozen(fm)).toBe(true)
      expect(Object.isFrozen(fm.labels)).toBe(true)
    })
  })

  it('エラーのメッセージは、validation error: の後に項目ごとの行を続ける', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。必須の項目が複数存在しない場合に、`validation error:` の後に、項目ごとの `Field required` の行が続くメッセージで例外が発生することを確認します。')
    const input = givenStepSync('title だけを持つフロントマターがある', () => ({ title: 'T' }))
    const outcome = whenStepSync('Issue のフロントマターを検証する', () => outcomeOf(() => validateIssueFrontmatter(input)))
    thenStepSync('type・repository が必須だと項目ごとの行で示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(
        'validation error:\n  - type: Field required\n  - repository: Field required',
      )
    })
  })

  it('整数への変換では、前後の空白・小数部が 0 の文字列・数字の間の _ を受け付ける', async () => {
    await explains('Issue のフロントマターを検証する、`validateIssueFrontmatter` のテストです。`order` に ` 1_0 `・`2.0`・`true` を渡した場合に、Python と同じく整数の `10`・`2`・`1` に変換することを確認します。')
    const inputs = givenStepSync('order が前後に空白のある 1_0 のものと、2.0 のものと、true のものがある', () => ({
      underscored: { ...ISSUE_BASE, parent_epic: 1, order: ' 1_0 ' },
      decimal: { ...ISSUE_BASE, parent_epic: 1, order: '2.0' },
      boolean: { ...ISSUE_BASE, parent_epic: 1, order: true },
    }))
    const orders = whenStepSync('それぞれ Issue のフロントマターを検証して、order を取り出す', () => ({
      underscored: validateIssueFrontmatter(inputs.underscored).order,
      decimal: validateIssueFrontmatter(inputs.decimal).order,
      boolean: validateIssueFrontmatter(inputs.boolean).order,
    }))
    thenStepSync('order は 10・2・1 の整数になる', () => {
      expect(orders.underscored).toBe(10)
      expect(orders.decimal).toBe(2)
      expect(orders.boolean).toBe(1)
    })
  })
})

describe('parseFrontmatter', () => {
  it('title・type・repository・status と本文のあるコンテンツを渡すと、フロントマターと本文を取り出す', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。`title`・`type`・`repository`・`status` と本文があるコンテンツを渡した場合に、フロントマターの値と本文を取り出すことを確認します。')
    const content = givenStepSync('title・type・repository・status と本文を持つコンテンツがある', () => [
      '---',
      'title: テスト機能の実装',
      'type: task',
      'repository: owner/repo',
      'status: ready',
      '---',
      '',
      '## 概要',
      '',
      'これは本文です。',
      '',
    ].join('\n'))
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('フロントマターの 4 つの値と本文を取り出す', () => {
      expect(result.frontmatter.title).toBe('テスト機能の実装')
      expect(result.frontmatter.type).toBe('task')
      expect(result.frontmatter.repository).toBe('owner/repo')
      expect(result.frontmatter.status).toBe('ready')
      expect(result.body).toContain('## 概要')
      expect(result.body).toContain('これは本文です。')
    })
  })

  it('labels・parent_epic・order まで書いたコンテンツを渡すと、すべての値を取り出し、旧い priority・size を読み捨てる', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。`labels`・`parent_epic`・`order` まで書いたコンテンツを渡した場合に、すべての値を取り出し、旧い `priority` と `size` は結果に含めないことを確認します。')
    const content = givenStepSync('labels・parent_epic・order と旧い priority・size まで書いたコンテンツがある', () => [
      '---',
      'title: Epic実装',
      'type: epic',
      'repository: org/project',
      'status: backlog',
      'priority: high',
      'size: l',
      'labels:',
      '  - enhancement',
      '  - epic',
      'parent_epic: 42',
      'order: 1',
      '---',
      '',
      '本文',
      '',
    ].join('\n'))
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('すべての値を取り出し、priority と size は含まない', () => {
      expect(result.frontmatter.title).toBe('Epic実装')
      expect(result.frontmatter.type).toBe('epic')
      expect(result.frontmatter.status).toBe('backlog')
      expect(result.frontmatter).not.toHaveProperty('priority')
      expect(result.frontmatter).not.toHaveProperty('size')
      expect(result.frontmatter.labels).toEqual(['enhancement', 'epic'])
      expect(result.frontmatter.parent_epic).toBe(42)
      expect(result.frontmatter.order).toBe(1)
    })
  })

  it('フロントマターが存在しない場合は、エラーにする', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。本文だけでフロントマターが存在しないコンテンツを渡した場合に、`frontmatter not found` のメッセージで例外が発生することを確認します。')
    const content = givenStepSync('フロントマターがなく本文だけのコンテンツがある', () => '# タイトル\n\n本文のみ\n')
    const outcome = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => outcomeOf(() => parseFrontmatter(content)))
    thenStepSync('フロントマターが見つからないことを示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('frontmatter not found (does not start with ---)')
    })
  })

  it('閉じられていないフロントマターは、エラーにする', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。フロントマターの終わりの `---` が存在しない場合に、`frontmatter is not closed` を含むメッセージで例外が発生することを確認します。')
    const content = givenStepSync('フロントマターの終わりの --- を持たないコンテンツがある', () => [
      '---',
      'title: テスト',
      'type: task',
      'repository: owner/repo',
      '',
      '本文（閉じタグなし）',
      '',
    ].join('\n'))
    const outcome = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => outcomeOf(() => parseFrontmatter(content)))
    thenStepSync('フロントマターが閉じられていないことを示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('frontmatter is not closed (missing closing ---)')
    })
  })

  it('YAML として不正なフロントマターは、エラーにする', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。YAML として不正なフロントマターを渡した場合に、メッセージが `failed to parse YAML:` で始まる例外が発生することを確認します。')
    const content = givenStepSync('YAML として不正なフロントマターを持つコンテンツがある', () => [
      '---',
      'title: テスト',
      'type: epic: invalid',
      '---',
      '',
      '本文',
      '',
    ].join('\n'))
    const outcome = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => outcomeOf(() => parseFrontmatter(content)))
    thenStepSync('メッセージが failed to parse YAML: で始まる例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(/^failed to parse YAML: /u)
    })
  })

  it('YAML がマッピングでないフロントマターは、エラーにする', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。フロントマターが配列やコメントだけの場合に、`frontmatter must be a mapping` を含むメッセージで例外が発生することを確認します。')
    const contents = givenStepSync('フロントマターが配列のコンテンツと、コメントだけのコンテンツがある', () => ({
      list: '---\n- a\n- b\n---\n\n本文\n',
      comment: '---\n# コメントだけ\n---\n\n本文\n',
    }))
    const outcomes = whenStepSync('それぞれのコンテンツからフロントマターと本文を取り出す', () => ({
      list: outcomeOf(() => parseFrontmatter(contents.list)),
      comment: outcomeOf(() => parseFrontmatter(contents.comment)),
    }))
    thenStepSync('どちらもマッピングでないことを示す例外を発生させる', () => {
      expect(() => replay(outcomes.list)).toThrow('frontmatter must be a mapping (key: value)')
      expect(() => replay(outcomes.comment)).toThrow('frontmatter must be a mapping (key: value)')
    })
  })

  it('必須のフィールドが存在しない場合は、エラーにする', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。`title` だけのように必須のフィールドが不足している場合に、`validation error` を含むメッセージで例外が発生することを確認します。')
    const content = givenStepSync('title だけを持つフロントマターのコンテンツがある', () => '---\ntitle: テスト\n---\n\n本文\n')
    const outcome = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => outcomeOf(() => parseFrontmatter(content)))
    thenStepSync('validation error を含む例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('validation error')
    })
  })

  it('parent_epic・order が空文字列のとき、いずれも undefined にする', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。`parent_epic` と `order` が空文字列のコンテンツを渡した場合に、どちらも `undefined` になることを確認します。')
    const content = givenStepSync('parent_epic と order が空文字列のコンテンツがある', () => [
      '---',
      'title: Epic実装',
      'type: epic',
      'repository: org/project',
      'status: backlog',
      'parent_epic: ""',
      'order: ""',
      '---',
      '',
      'Epic本文',
      '',
    ].join('\n'))
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('parent_epic と order を持たない', () => {
      expect(result.frontmatter.parent_epic).toBeUndefined()
      expect(result.frontmatter.order).toBeUndefined()
    })
  })

  it('template を書いたコンテンツを渡すと、template の値を取り出す', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。`template` を書いたコンテンツを渡した場合に、`template` の値を取り出すことを確認します。')
    const content = givenStepSync('template を書いたコンテンツがある', () => [
      '---',
      'title: フェーズ1実装',
      'type: task',
      'template: task-implement',
      'repository: owner/repo',
      'status: ready',
      '---',
      '',
      '## タスク概要',
      '',
      'フェーズ1の実装タスク',
      '',
    ].join('\n'))
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('template は task-implement、type は task になる', () => {
      expect(result.frontmatter.template).toBe('task-implement')
      expect(result.frontmatter.type).toBe('task')
    })
  })

  it('template を書かないコンテンツを渡すと、template は undefined になる', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。`template` を書かないコンテンツを渡した場合に、`template` が `undefined` になることを確認します。')
    const content = givenStepSync('template を書かないコンテンツがある', () => [
      '---',
      'title: 通常タスク',
      'type: task',
      'repository: owner/repo',
      'status: ready',
      '---',
      '',
      '## タスク概要',
      '',
      '通常のタスク',
      '',
    ].join('\n'))
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('template は存在しない', () => {
      expect(result.frontmatter.template).toBeUndefined()
    })
  })

  it('本文の前後の空白を除去する', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。本文の前後に空行や空白がある場合に、それらを除いた本文を取り出すことを確認します。')
    const content = givenStepSync('本文の前後に空行と空白を持つコンテンツがある', () => [
      '---',
      'title: テスト',
      'type: task',
      'repository: owner/repo',
      'status: ready',
      '---',
      '',
      '   本文',
      '',
      '',
    ].join('\n'))
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('前後の空白を除いた本文になる', () => {
      expect(result.body).toBe('本文')
    })
  })

  it('本文が空のとき、body を空文字列にする', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。フロントマターの後に本文が存在しない場合に、`body` が空文字列になることを確認します。')
    const content = givenStepSync('フロントマターの後ろに本文を持たないコンテンツがある', () => [
      '---',
      'title: テスト',
      'type: task',
      'repository: owner/repo',
      'status: ready',
      '---',
      '',
    ].join('\n'))
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('本文は空文字列になる', () => {
      expect(result.body).toBe('')
    })
  })

  it('YAML の型の判定は Python と同じにする（y は文字列、yes は真偽値）', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。`y` は文字列、`yes` は真偽値として扱い、文字列の `title` に `yes` を書いた場合は `Input should be a valid string` のメッセージで例外が発生することを確認します。')
    const contents = givenStepSync('title が y のコンテンツと、title が yes のコンテンツがある', () => ({
      plain: '---\ntitle: y\ntype: task\nrepository: o/r\nstatus: ready\nlabels: [n, "yes"]\n---\n\n本文\n',
      boolean: '---\ntitle: yes\ntype: task\nrepository: o/r\nstatus: ready\n---\n',
    }))
    const result = whenStepSync('それぞれのコンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(contents.plain))
    const outcome = whenStepSync('title が yes のコンテンツも取り出す', () => outcomeOf(() => parseFrontmatter(contents.boolean)))
    thenStepSync('y と n は文字列として読み、真偽値の yes を title にすると文字列でない例外を発生させる', () => {
      expect(result.frontmatter.title).toBe('y')
      expect(result.frontmatter.labels).toEqual(['n', 'yes'])
      expect(() => replay(outcome)).toThrow('  - title: Input should be a valid string')
    })
  })

  it('改行が CRLF の本文でも、フロントマターを認識する', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。改行が `\\r\\n` のコンテンツを渡した場合にも、フロントマターと本文を取り出すことを確認します。')
    const content = givenStepSync('改行が CRLF のコンテンツがある', () => '---\r\ntitle: T\r\ntype: task\r\nrepository: o/r\r\nstatus: ready\r\n---\r\n\r\n本文\r\n')
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('title は T、本文は「本文」になる', () => {
      expect(result.frontmatter.title).toBe('T')
      expect(result.body).toBe('本文')
    })
  })
})

describe('validatePullRequestFrontmatter', () => {
  it('owner・repo・title・base だけを渡すと、head を undefined、draft を false にして返す', async () => {
    await explains('PR のフロントマターを検証する、`validatePullRequestFrontmatter` のテストです。`owner`・`repo`・`title`・`base` だけを渡した場合に、`head` を `undefined`、`draft` を `false` にして返すことを確認します。')
    const input = givenStepSync('owner・repo・title・base だけを持つ PR のフロントマターがある', () => ({ title: '機能追加', owner: 'owner', repo: 'repo', base: 'develop-aist' }))
    const fm = whenStepSync('PR のフロントマターを検証する', () => validatePullRequestFrontmatter(input))
    thenStepSync('4 つの値をそのまま返し、template と head は存在せず、draft は false になる', () => {
      expect(fm.title).toBe('機能追加')
      expect([fm.template, fm.owner, fm.repo]).toEqual([undefined, 'owner', 'repo'])
      expect(fm.base).toBe('develop-aist')
      expect(fm.head).toBeUndefined()
      expect(fm.draft).toBe(false)
    })
  })

  it('head と draft まで渡すと、渡した値をそのまま返す', async () => {
    await explains('PR のフロントマターを検証する、`validatePullRequestFrontmatter` のテストです。`head` と `draft` まで渡した場合に、渡した値をそのまま返すことを確認します。')
    const input = givenStepSync('head と draft まで持つ PR のフロントマターがある', () => ({ title: 'バグ修正PR', owner: 'org', repo: 'project', base: 'develop', head: 'feat/issue-123-fix-bug', draft: true }))
    const fm = whenStepSync('PR のフロントマターを検証する', () => validatePullRequestFrontmatter(input))
    thenStepSync('head は feat/issue-123-fix-bug、draft は true になる', () => {
      expect(fm.head).toBe('feat/issue-123-fix-bug')
      expect(fm.draft).toBe(true)
    })
  })

  it('screenshot は前後の空白を除き、空文字・null・未指定の場合は undefined にする', async () => {
    await explains('PR のフロントマターを検証する、`validatePullRequestFrontmatter` のテストです。`screenshot` の前後の空白を除いて返し、空白だけ・`null`・未指定の場合は `undefined` を返すことを確認します。')
    const base = givenStepSync('screenshot を持たない PR のフロントマターがある', () => ({ title: 'T', owner: 'o', repo: 'r', base: 'develop' }))
    const screenshots = whenStepSync('前後に空白のある値と、空白だけの値と、null と、未指定のそれぞれで PR のフロントマターを検証する', () => ({
      padded: validatePullRequestFrontmatter({ ...base, screenshot: '  画面は変わらない  ' }).screenshot,
      blank: validatePullRequestFrontmatter({ ...base, screenshot: '  ' }).screenshot,
      nulled: validatePullRequestFrontmatter({ ...base, screenshot: JSON_NULL }).screenshot,
      omitted: validatePullRequestFrontmatter(base).screenshot,
    }))
    thenStepSync('前後の空白を除いた値を返し、空白だけと null と未指定は存在しない', () => {
      expect(screenshots.padded).toBe('画面は変わらない')
      expect(screenshots.blank).toBeUndefined()
      expect(screenshots.nulled).toBeUndefined()
      expect(screenshots.omitted).toBeUndefined()
    })
  })

  it('screenshot が文字列でない場合は、エラーにする', async () => {
    await explains('PR のフロントマターを検証する、`validatePullRequestFrontmatter` のテストです。`screenshot` に文字列以外（数値）を渡した場合に、`Input should be a valid string` を含むメッセージで例外が発生することを確認します。')
    const input = givenStepSync('screenshot が数値の PR のフロントマターがある', () => ({ title: 'T', owner: 'o', repo: 'r', base: 'develop', screenshot: 5 }))
    const outcome = whenStepSync('PR のフロントマターを検証する', () => outcomeOf(() => validatePullRequestFrontmatter(input)))
    thenStepSync('screenshot が文字列でないことを示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('  - screenshot: Input should be a valid string')
    })
  })

  it('title が存在しない場合は、エラーにする', async () => {
    await explains('PR のフロントマターを検証する、`validatePullRequestFrontmatter` のテストです。`title` が存在しない場合に、`title: Field required` を含むメッセージで例外が発生することを確認します。')
    const input = givenStepSync('title がない PR のフロントマターがある', () => ({ owner: 'owner', repo: 'repo', base: 'develop' }))
    const outcome = whenStepSync('PR のフロントマターを検証する', () => outcomeOf(() => validatePullRequestFrontmatter(input)))
    thenStepSync('title が必須だと示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('  - title: Field required')
    })
  })

  it('repo が存在しない場合は、エラーにする', async () => {
    await explains('PR のフロントマターを検証する、`validatePullRequestFrontmatter` のテストです。`repo` が存在しない場合に、`repo: Field required` を含むメッセージで例外が発生することを確認します。')
    const input = givenStepSync('repo がない PR のフロントマターがある', () => ({ owner: 'owner', title: 'テストPR', base: 'develop' }))
    const outcome = whenStepSync('PR のフロントマターを検証する', () => outcomeOf(() => validatePullRequestFrontmatter(input)))
    thenStepSync('repo が必須だと示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('  - repo: Field required')
    })
  })

  it('base が存在しない場合は、エラーにする', async () => {
    await explains('PR のフロントマターを検証する、`validatePullRequestFrontmatter` のテストです。`base` が存在しない場合に、`base: Field required` を含むメッセージで例外が発生することを確認します。')
    const input = givenStepSync('base がない PR のフロントマターがある', () => ({ title: 'テストPR', owner: 'owner', repo: 'repo' }))
    const outcome = whenStepSync('PR のフロントマターを検証する', () => outcomeOf(() => validatePullRequestFrontmatter(input)))
    thenStepSync('base が必須だと示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('  - base: Field required')
    })
  })
})

describe('parsePullRequestContent', () => {
  it('template・owner・repo・title・base と本文のあるコンテンツを渡すと、head を undefined、draft を false にして取り出す', async () => {
    await explains('PR のコンテンツからフロントマターと本文を取り出す、`parsePullRequestContent` のテストです。`template`・`owner`・`repo`・`title`・`base` と本文があるコンテンツを渡します。値と本文を取り出し、`head` を `undefined`、`draft` を `false` にすることを確認します。')
    const content = givenStepSync('template・owner・repo・title・base と本文を持つ PR のコンテンツがある', () => [
      '---',
      'title: "機能追加"',
      'template: "pecot-template://pr/create"',
      'owner: "owner"',
      'repo: "repo"',
      'base: "develop"',
      '---',
      '',
      '## Changed — テスト用本文',
      '',
      '- 機能Aを追加',
      '',
      'Refs #123',
      '',
    ].join('\n'))
    const result = whenStepSync('PR のコンテンツからフロントマターと本文を取り出す', () => parsePullRequestContent(content))
    thenStepSync('値と本文を取り出し、head は存在せず、draft は false になる', () => {
      expect(result.frontmatter.title).toBe('機能追加')
      expect([result.frontmatter.template, result.frontmatter.owner, result.frontmatter.repo]).toEqual(['pecot-template://pr/create', 'owner', 'repo'])
      expect(result.frontmatter.base).toBe('develop')
      expect(result.frontmatter.head).toBeUndefined()
      expect(result.frontmatter.draft).toBe(false)
      expect(result.body).toContain('## Changed — テスト用本文')
      expect(result.body).toContain('Refs #123')
    })
  })

  it('head と draft まで書いたコンテンツを渡すと、その値を取り出す', async () => {
    await explains('PR のコンテンツからフロントマターと本文を取り出す、`parsePullRequestContent` のテストです。`head` と `draft` まで書いたコンテンツを渡した場合に、その値を取り出すことを確認します。')
    const content = givenStepSync('head と draft まで書いた PR のコンテンツがある', () => [
      '---',
      'title: "バグ修正"',
      'owner: "org"',
      'repo: "project"',
      'base: "develop"',
      'head: "fix/issue-456"',
      'draft: true',
      '---',
      '',
      '## Changed — テスト用本文',
      '',
      '- バグ修正',
      '',
    ].join('\n'))
    const result = whenStepSync('PR のコンテンツからフロントマターと本文を取り出す', () => parsePullRequestContent(content))
    thenStepSync('title は バグ修正、head は fix/issue-456、draft は true になる', () => {
      expect(result.frontmatter.title).toBe('バグ修正')
      expect(result.frontmatter.head).toBe('fix/issue-456')
      expect(result.frontmatter.draft).toBe(true)
    })
  })

  it('フロントマターが存在しない場合は、エラーにする', async () => {
    await explains('PR のコンテンツからフロントマターと本文を取り出す、`parsePullRequestContent` のテストです。フロントマターが存在しないコンテンツを渡した場合に、`frontmatter not found` を含むメッセージで例外が発生することを確認します。')
    const content = givenStepSync('フロントマターがなく本文だけの PR のコンテンツがある', () => '# PR\n\n本文のみ\n')
    const outcome = whenStepSync('PR のコンテンツからフロントマターと本文を取り出す', () => outcomeOf(() => parsePullRequestContent(content)))
    thenStepSync('フロントマターが見つからないことを示す例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('frontmatter not found')
    })
  })

  it('title が存在しない場合は、エラーにする', async () => {
    await explains('PR のコンテンツからフロントマターと本文を取り出す、`parsePullRequestContent` のテストです。`title` が存在しないコンテンツを渡した場合に、`validation error` を含むメッセージで例外が発生することを確認します。')
    const content = givenStepSync('title がない PR のコンテンツがある', () => '---\nowner: "owner"\nrepo: "repo"\nbase: "develop"\n---\n\n本文\n')
    const outcome = whenStepSync('PR のコンテンツからフロントマターと本文を取り出す', () => outcomeOf(() => parsePullRequestContent(content)))
    thenStepSync('validation error を含む例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('validation error')
    })
  })
})

describe('stripLeadingHtmlComment（冒頭ガイドコメント除去 #958 F-02）', () => {
  it('冒頭のコメントと、その前後の空行を除去する', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。本文の冒頭に HTML コメントがある場合に、コメントとその前後の空行を除いた本文を返すことを確認します。')
    const body = givenStepSync('冒頭に複数行の HTML コメントを持つ本文がある', () => '\n<!--\n読者: だれか\n書き方:\n- なにか\n-->\n\n## Goal — 目標\n\n本文\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('コメントと前後の空行を除いた本文になる', () => {
      expect(stripped).toBe('## Goal — 目標\n\n本文\n')
    })
  })

  it('先頭の 1 ブロックだけを除去し、本文の途中の HTML は残す', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。本文の途中にも HTML コメントがある場合に、先頭の 1 ブロックだけを除き、途中のコメントは残すことを確認します。')
    const body = givenStepSync('冒頭と途中に HTML コメントを持つ本文がある', () => '<!-- guide -->\n\n## Goal — 目標\n\n<!-- 本文中のメモ -->\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('冒頭のコメントだけを除き、途中のコメントは残す', () => {
      expect(stripped).toBe('## Goal — 目標\n\n<!-- 本文中のメモ -->\n')
    })
  })

  it('冒頭にコメントが存在しない本文は、変更しない', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。冒頭に HTML コメントが存在しない本文を渡した場合に、同じ本文を返すことを確認します。')
    const body = givenStepSync('冒頭は HTML コメントなしで、途中に details を持つ本文がある', () => '## Goal — 目標\n\n<details><summary>log</summary>x</details>\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('元の本文と同じになる', () => {
      expect(stripped).toBe(body)
    })
  })

  it('issue のコンテンツを読み取るときに、冒頭のコメントを除去する', async () => {
    await explains('Issue のコンテンツからフロントマターと本文を取り出す、`parseFrontmatter` のテストです。本文の冒頭に HTML コメントがある場合に、コメントを除いた本文を取り出すことを確認します。')
    const content = givenStepSync('本文の冒頭に HTML コメントがある Issue のコンテンツがある', () => '---\ntitle: "T"\ntype: task\nrepository: "owner/repo"\nstatus: ready\n---\n\n<!--\n読者: 実装者\n-->\n\n## Goal — 目標\n')
    const result = whenStepSync('コンテンツからフロントマターと本文を取り出す', () => parseFrontmatter(content))
    thenStepSync('コメントを除いた本文になる', () => {
      expect(result.body).toBe('## Goal — 目標')
    })
  })

  it('PR のコンテンツを読み取るときに、冒頭のコメントを除去する', async () => {
    await explains('PR のコンテンツからフロントマターと本文を取り出す、`parsePullRequestContent` のテストです。本文の冒頭に HTML コメントがある場合に、コメントを除いた本文を取り出すことを確認します。')
    const content = givenStepSync('本文の冒頭に HTML コメントがある PR のコンテンツがある', () => '---\ntitle: "T"\nowner: "owner"\nrepo: "repo"\nbase: "main"\n---\n\n<!--\nフィールド: なにか\n-->\n\n## Verified — 検証済み\n')
    const result = whenStepSync('PR のコンテンツからフロントマターと本文を取り出す', () => parsePullRequestContent(content))
    thenStepSync('コメントを除いた本文になる', () => {
      expect(result.body).toBe('## Verified — 検証済み')
    })
  })

  it('改行が CRLF のコメントも、1 ブロックとして除去する', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。改行が `\\r\\n` の場合でも、冒頭のコメントを 1 ブロックとして除去し、後ろの改行は保つことを確認します。')
    const body = givenStepSync('改行 CRLF の冒頭のコメントを持つ本文がある', () => '<!-- g -->\r\n\r\n## A — あ\r\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('コメントを 1 ブロックとして除き、後ろの改行は保つ', () => {
      expect(stripped).toBe('## A — あ\r\n')
    })
  })
})

describe('stripFrontmatter（frontmatter 除去ヘルパ）', () => {
  it('フロントマターを除去した本文を返す', async () => {
    await explains('本文からフロントマターを除去する、`stripFrontmatter` のテストです。フロントマターがある本文を渡した場合に、フロントマターを除いた本文を返すことを確認します。')
    const content = givenStepSync('フロントマターと見出しを持つ本文がある', () => '---\ntitle: x\n---\n\n## Goal — 目標\n')
    const stripped = whenStepSync('フロントマターを除去する', () => stripFrontmatter(content))
    thenStepSync('フロントマターを除いた本文になる', () => {
      expect(stripped).toBe('## Goal — 目標\n')
    })
  })

  it('フロントマターが存在しない場合は、元の本文を返す', async () => {
    await explains('本文からフロントマターを除去する、`stripFrontmatter` のテストです。フロントマターが存在しない本文を渡した場合に、同じ本文を返すことを確認します。')
    const content = givenStepSync('フロントマターを持たない本文がある', () => '## Goal — 目標\n')
    const stripped = whenStepSync('フロントマターを除去する', () => stripFrontmatter(content))
    thenStepSync('元の本文と同じになる', () => {
      expect(stripped).toBe(content)
    })
  })

  it('閉じられていないフロントマターの場合は、元の本文を返す', async () => {
    await explains('本文からフロントマターを除去する、`stripFrontmatter` のテストです。フロントマターの終わりの `---` が存在しない場合に、同じ本文を返すことを確認します。')
    const content = givenStepSync('フロントマターの終わりの --- を持たない本文がある', () => '---\ntitle: x\n本文\n')
    const stripped = whenStepSync('フロントマターを除去する', () => stripFrontmatter(content))
    thenStepSync('元の本文と同じになる', () => {
      expect(stripped).toBe(content)
    })
  })
})
