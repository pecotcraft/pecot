/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { formatHinted } from '../command-hint.js'
import { InvalidValueError } from '../errors.js'
import { createIssueReference, issueReferenceKey, issueReferenceToCliReference, issueReferenceToString, parseIssueReference, parsePullRequestReference, ReferenceParseError } from '../reference-parser.js'
import { validationErrorTextOutput } from '../../../tests/_helpers/python-output.js'
import { createRepositoryReference } from '../repository-resolver.js'

testFeature('WORKFLOW_CORE-API-ISSUE_REFERENCE')

const base = createRepositoryReference('o', 'r')

function thrownBy(action: () => unknown): ReferenceParseError {
  try {
    action()
  }
  catch (error: unknown) {
    if (error instanceof ReferenceParseError) return error
    throw error
  }
  throw new Error('例外が出なかった')
}

describe('parseIssueReference', () => {
  it('issue 参照に owner/repo/N を渡すと、リポジトリと番号に分けて返す', async () => {
    await explains('Issue 参照を解析する `parseIssueReference` のテストです。`owner/repo/123` の形の文字列を渡した場合に、リポジトリと番号に分けて返すことを確認します。')
    const raw = givenStepSync('owner/repo/123 の形の Issue 参照がある', () => 'owner/repo/123')
    const reference = whenStepSync('Issue 参照を解析する', () => parseIssueReference(raw))
    thenStepSync('リポジトリと番号に分けて返す', () => {
      expect(reference).toEqual({ repository: { owner: 'owner', repository: 'repo' }, number: 123 })
    })
  })

  it.each([
    ['my-org/my-repo/456', 'my-org', 'my-repo', 456],
    ['my_org/my_repo/789', 'my_org', 'my_repo', 789],
    ['owner/repo.name/123', 'owner', 'repo.name', 123],
    ['owner/repo/5', 'owner', 'repo', 5],
  ])('%j を渡すと、基準リポジトリを指定せずに、owner・repository・番号に分けて返す', async (raw, owner, repository, number) => {
    await explains(`\`parseIssueReference\` のテストです。記号を含む名前を持つ \`${raw}\` を、基準リポジトリを指定せずに渡した場合、owner・repository・番号に分けて返すことを確認します。`)
    const input = givenStepSync(`基準リポジトリを指定せず、Issue 参照 ${raw} がある`, () => raw)
    const reference = whenStepSync('Issue 参照を解析する', () => parseIssueReference(input))
    thenStepSync('owner・repository・番号に分けて返す', () => {
      expect(reference).toEqual({ repository: { owner, repository }, number })
    })
  })

  it('owner/repo/N の形の参照では、基準リポジトリを指定しても無視する', async () => {
    await explains('`owner/repo/N` の形の参照を渡すときの、`parseIssueReference` のテストです。別の基準リポジトリも渡した場合に、基準リポジトリは使わず、参照に書かれたリポジトリを返すことを確認します。')
    const other = givenStepSync('owner/repo/456 の形の Issue 参照と、別のリポジトリの基準リポジトリがある', () => createRepositoryReference('other', 'repo'))
    const reference = whenStepSync('基準リポジトリを付けて Issue 参照を解析する', () => parseIssueReference('owner/repo/456', other))
    thenStepSync('参照に書かれたリポジトリを返す', () => {
      expect(reference.repository).toEqual({ owner: 'owner', repository: 'repo' })
    })
  })

  it('短縮形 N は、基準リポジトリで補って返す', async () => {
    await explains('短縮形の参照を渡すときの、`parseIssueReference` のテストです。番号だけを基準リポジトリとともに渡した場合に、基準リポジトリの Issue として返すことを確認します。')
    const raw = givenStepSync('短縮形の Issue 参照 123 と基準リポジトリがある', () => '123')
    const reference = whenStepSync('基準リポジトリを付けて Issue 参照を解析する', () => parseIssueReference(raw, base))
    thenStepSync('基準リポジトリの Issue として返す', () => {
      expect(reference).toEqual({ repository: base, number: 123 })
    })
  })

  it('基準リポジトリを指定せずに短縮形 N を渡すと、フル形式だけを案内する例外が発生する', async () => {
    await explains('基準リポジトリを指定せずに、短縮形の参照を渡す場合のテストです。参照エラーの例外が発生し、メッセージが Python と同じ文でフル形式の `owner/repo/N` だけを案内することを確認します。')
    const raw = givenStepSync('基準リポジトリを指定せず、短縮形の Issue 参照 123 がある', () => '123')
    const error = whenStepSync('Issue 参照を解析して例外を受け取る', () => thrownBy(() => parseIssueReference(raw)))
    thenStepSync('フル形式だけを案内するメッセージを持つ参照エラーを返す', () => {
      expect(error.reference).toBe('123')
      expect(error.message).toBe('the short form \'N\' is not accepted here: use the full form \'owner/repo/N\'')
    })
  })

  it('repo で解決するツールで基準リポジトリが指定されていないと、入力 repo の指定も案内する例外が発生する', async () => {
    await explains('入力 `repo` でリポジトリを解決するツールで、基準リポジトリが指定されていない場合のテストです。参照エラーの例外が発生し、メッセージが `repo:` の指定とフル形式の両方を案内することを確認します。')
    const raw = givenStepSync('repo で解決するツールで、基準リポジトリが無く、短縮形の Issue 参照 123 がある', () => '123')
    const error = whenStepSync('Issue 参照を解析して例外を受け取る', () => thrownBy(() => parseIssueReference(raw, undefined, { repositoryFlag: true })))
    thenStepSync('repo の指定とフル形式の両方を案内するメッセージを持つ参照エラーを返す', () => {
      expect(error.message).toBe('the short form \'N\' needs a base_repo: pass repo: <owner/repo> or use the full form \'owner/repo/N\'')
      expect(formatHinted(error.hintedText ?? error.message)).toBe('the short form \'N\' needs a base_repo: pass repo: <owner/repo> or use the full form \'owner/repo/N\'')
    })
  })

  it('短縮形 N に全角数字や丸数字を渡すと、例外が発生する', async () => {
    await explains('短縮形の参照に使える文字のテストです。全角の数字や丸数字を渡した場合に、ASCII の数字ではないため、参照エラーの例外が発生することを確認します。')
    const raws = givenStepSync('全角数字の短縮形と丸数字の短縮形の Issue 参照がある', () => ['\u{FF11}\u{FF12}\u{FF13}', '\u{2460}'])
    const outcomes = whenStepSync('それぞれの Issue 参照を、基準リポジトリを付けて解析する', () => raws.map(raw => outcomeOf(() => parseIssueReference(raw, base))))
    thenStepSync('どちらも参照エラーの例外を発生させる', () => {
      for (const outcome of outcomes) expect(() => replay(outcome)).toThrow(ReferenceParseError)
    })
  })

  it.each(['#5', 'owner/repo/abc', 'owner//5', 'not-a-valid-ref', 'owner/repo#', 'owner/repo#abc'])('%j を渡すと、形式が不正として例外が発生する', async (raw) => {
    await explains('形式が不正な参照を渡した場合の、`parseIssueReference` のテストです。`#5` や `owner//5` などの不正な文字列を渡すと、参照エラーの例外が発生することを確認します。')
    const input = givenStepSync(`不正な形式の Issue 参照 ${JSON.stringify(raw)} がある`, () => raw)
    const outcome = whenStepSync('Issue 参照を解析する', () => outcomeOf(() => parseIssueReference(input)))
    thenStepSync('参照エラーの例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ReferenceParseError)
    })
  })

  it('例外が、渡した元の入力を保持する', async () => {
    await explains('参照エラーの例外のテストです。不正な参照を渡した場合に、例外の `reference` に、渡した元の文字列が入っていることを確認します。')
    const raw = givenStepSync('不正な Issue 参照 invalid がある', () => 'invalid')
    const error = whenStepSync('Issue 参照を解析して例外を受け取る', () => thrownBy(() => parseIssueReference(raw)))
    thenStepSync('例外が渡した元の文字列を保持する', () => {
      expect(error.reference).toBe('invalid')
    })
  })

  it('形式が不正な参照を渡すと、受理する 2 種類の形式を並べた例外メッセージを返す', async () => {
    await explains('形式が不正な参照を渡した場合のメッセージのテストです。受理する形式として、フル形式と短縮形の 2 種類が並び、`owner/repo#N` は含まれないことを、Python の実際の出力と同じ文で確認します。')
    const raw = givenStepSync('不正な形式の Issue 参照 owner//5 がある', () => 'owner//5')
    const error = whenStepSync('Issue 参照を解析して例外を受け取る', () => thrownBy(() => parseIssueReference(raw)))
    thenStepSync('受理する 2 種類の形式を並べたメッセージを返す', () => {
      expect(error.message)
        .toBe('invalid reference: owner//5\naccepted forms:\n  - full: \'owner/repo/N\'\n  - short: \'N\' (with a base repository)')
    })
  })

  it('末尾に改行がある参照も、Python の $ と同じように受理する', async () => {
    await explains('末尾に改行がある参照のテストです。`owner/repo/7` の後ろに改行を付けて渡した場合も、Python の正規表現の `$` と同じように受理し、番号 7 を返すことを確認します。')
    const raw = givenStepSync('末尾に改行を持つ Issue 参照 owner/repo/7 がある', () => 'owner/repo/7\n')
    const reference = whenStepSync('Issue 参照を解析する', () => parseIssueReference(raw))
    thenStepSync('番号 7 を返す', () => {
      expect(reference.number).toBe(7)
    })
  })

  it('番号が全角数字でも、Python の int() と同じように数値として読む', async () => {
    await explains('全角数字の番号のテストです。番号が全角数字の `１２` でも、Python の `int()` と同じように数値の 12 として読むことを確認します。')
    const raw = givenStepSync('番号が全角数字の Issue 参照がある', () => 'o/r/\u{FF11}\u{FF12}')
    const reference = whenStepSync('Issue 参照を解析する', () => parseIssueReference(raw))
    thenStepSync('番号 12 を返す', () => {
      expect(reference.number).toBe(12)
    })
  })

  it('番号に 0 を渡すと、Python と同じ検証エラーの文で例外が発生する', async () => {
    await explains('番号に 0 を渡した場合のテストです。0 は 1 以上ではないため、Python の実際の出力と同じ検証エラーの文で、例外が発生することを確認します。')
    const raw = givenStepSync('番号が 0 の Issue 参照 owner/repo/0 がある', () => 'owner/repo/0')
    const error = whenStepSync('Issue 参照を解析して例外を受け取る', () => thrownBy(() => parseIssueReference(raw)))
    thenStepSync('Python と同じ検証エラーの文を持つ例外を返す', () => {
      expect(error.message).toBe([
        '1 validation error for IssueRef',
        'number',
        '  Input should be greater than 0 [type=greater_than, input_value=0, input_type=int]',
        '    For further information visit https://errors.pydantic.dev/2.14/v/greater_than',
      ].join('\n'))
    })
  })

  it('owner が不正な場合は、検証エラーの文を参照エラーに包んで例外を発生させる', async () => {
    await explains('owner が不正な参照のテストです。検証エラーの文を参照エラーに包んで例外を発生させ、元の入力も保持することを、Python の実際の出力と同じ文で確認します。')
    const { input, message } = givenStepSync('owner が不正な Issue 参照と、Python の検証エラーの文がある', () => validationErrorTextOutput('issue-ref-bad-owner'))
    const error = whenStepSync('Issue 参照を解析して例外を受け取る', () => thrownBy(() => parseIssueReference(input)))
    thenStepSync('元の入力を保持し、検証エラーの文を包んだ参照エラーを返す', () => {
      expect(error.reference).toBe(input)
      expect(error.message).toBe(message)
    })
  })

  it('短縮形に 0 を渡すと、参照エラーではなく検証エラーの例外が発生する', async () => {
    await explains('短縮形に 0 を渡した場合のテストです。Python と同じく、参照エラーではなく、検証エラーの例外がそのまま発生することを確認します。')
    const raw = givenStepSync('番号が 0 の短縮形の Issue 参照と基準リポジトリがある', () => '0')
    const outcome = whenStepSync('基準リポジトリを付けて Issue 参照を解析する', () => outcomeOf(() => parseIssueReference(raw, base)))
    thenStepSync('参照エラーではなく検証エラーの例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
      expect(() => replay(outcome)).not.toThrow(ReferenceParseError)
    })
  })
})

describe('parsePullRequestReference', () => {
  it('owner/repo/N を渡すと、リポジトリと番号に分けて返す', async () => {
    await explains('Pull Request の参照を解析する `parsePullRequestReference` のテストです。`owner/repo/456` の形の文字列を渡した場合に、リポジトリと番号に分けて返すことを確認します。')
    const raw = givenStepSync('owner/repo/456 の形の Pull Request 参照がある', () => 'owner/repo/456')
    const reference = whenStepSync('Pull Request 参照を解析する', () => parsePullRequestReference(raw))
    thenStepSync('リポジトリと番号に分けて返す', () => {
      expect(reference).toEqual({ repository: { owner: 'owner', repository: 'repo' }, number: 456 })
    })
  })

  it('N だけと基準リポジトリを渡すと、基準リポジトリの番号として返す', async () => {
    await explains('短縮形で Pull Request の参照を渡す場合のテストです。番号だけを基準リポジトリとともに渡した場合に、基準リポジトリの Pull Request の番号として返すことを確認します。')
    const raw = givenStepSync('短縮形の Pull Request 参照 7 と基準リポジトリがある', () => '7')
    const reference = whenStepSync('基準リポジトリを付けて Pull Request 参照を解析する', () => parsePullRequestReference(raw, base))
    thenStepSync('基準リポジトリの番号として返す', () => {
      expect(reference).toEqual({ repository: base, number: 7 })
    })
  })

  it('形式が不正な参照を渡すと、参照エラーの例外が発生する', async () => {
    await explains('`parsePullRequestReference` に、形式が不正な参照を渡した場合のテストです。参照エラーの例外が発生することを確認します。')
    const raw = givenStepSync('不正な形式の Pull Request 参照 invalid-format がある', () => 'invalid-format')
    const outcome = whenStepSync('Pull Request 参照を解析する', () => outcomeOf(() => parsePullRequestReference(raw)))
    thenStepSync('参照エラーの例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(ReferenceParseError)
    })
  })
})

describe('issueReferenceKey', () => {
  it('リポジトリ名の大文字と小文字を区別しないキーを返す', async () => {
    await explains('Issue 参照のキーを作る `issueReferenceKey` のテストです。リポジトリ名の大文字と小文字だけが異なる 2 つの参照が、同じ小文字のキー `acme/app#3` になることを確認します。')
    const upper = givenStepSync('大文字のリポジトリの Issue 参照がある', () => createIssueReference(createRepositoryReference('ACME', 'App'), 3))
    const lower = givenStepSync('小文字のリポジトリの Issue 参照がある', () => createIssueReference(createRepositoryReference('acme', 'app'), 3))
    const upperKey = whenStepSync('大文字のリポジトリの Issue 参照のキーを作る', () => issueReferenceKey(upper))
    const lowerKey = whenStepSync('小文字のリポジトリの Issue 参照のキーを作る', () => issueReferenceKey(lower))
    thenStepSync('どちらも同じ小文字のキーを返す', () => {
      expect(upperKey).toBe('acme/app#3')
      expect(lowerKey).toBe(upperKey)
    })
  })
})

describe('IssueReference', () => {
  const reference = createIssueReference(createRepositoryReference('o', 'r'), 42)

  it('Issue 参照を文字列にすると、o/r#42 の形になる', async () => {
    await explains('Issue 参照を文字列にする `issueReferenceToString` のテストです。リポジトリ `o/r` の 42 番の参照が、`o/r#42` の形で出力されることを確認します。')
    const issue = givenStepSync('リポジトリ o/r の 42 番の Issue 参照がある', () => reference)
    const text = whenStepSync('Issue 参照を文字列にする', () => issueReferenceToString(issue))
    thenStepSync('o/r#42 の形を返す', () => {
      expect(text).toBe('o/r#42')
    })
  })

  it('Issue 参照を CLI 用の参照にすると、o/r/42 の形になる', async () => {
    await explains('Issue 参照から CLI 用の参照を作る `issueReferenceToCliReference` のテストです。リポジトリ `o/r` の 42 番の参照を、`o/r/42` の形で出力することを確認します。')
    const issue = givenStepSync('リポジトリ o/r の 42 番の Issue 参照がある', () => reference)
    const text = whenStepSync('Issue 参照を CLI 用の参照にする', () => issueReferenceToCliReference(issue))
    thenStepSync('o/r/42 の形を返す', () => {
      expect(text).toBe('o/r/42')
    })
  })

  it.each([0, -1])('番号に %d を渡すと、検証エラーの例外が発生する', async (number) => {
    await explains('Issue 参照を作る `createIssueReference` のテストです。番号に 0 や負の数を渡した場合に、検証エラーの例外が発生することを確認します。')
    const value = givenStepSync(`番号 ${String(number)} がある`, () => number)
    const outcome = whenStepSync('Issue 参照を作る', () => outcomeOf(() => createIssueReference(createRepositoryReference('o', 'r'), value)))
    thenStepSync('検証エラーの例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
    })
  })
})
