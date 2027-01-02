/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { InvalidValueError } from '../errors.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'
import { splitCodePoints } from '../python-format.js'
import {
  baseRecordOf,
  FLAG_PECOT_BASE,
  FLAG_PECOT_RESTACK,
  formatBaseRecord,
  formatRestackProgress,
  interpretRestackProgress,
  interpretBaseRecord,
  FLAG_PECOT_SESSION_TITLE,
  formatSessionTitle,
  planWorkTarget,
  SESSION_TITLE_MAX_CHARS,
  sessionTitleNumber,
  workDirectoryName,
} from '../state.js'
import type { BaseReading, BaseRecord } from '../state.js'

testFeature('PW-MCP-SESSION_START')

describe('フラグ名', () => {
  it('セッション名のフラグのファイル名は、session start が書く .pecot-session-title になる', async () => {
    await explains('セッション名のフラグのファイル名のテストです。定数 `FLAG_PECOT_SESSION_TITLE` が、`.pecot-session-title` であることを確認します。')
    const name = givenStepSync('期待するファイル名 .pecot-session-title がある', () => '.pecot-session-title')
    const flag = whenStepSync('セッション名のフラグのファイル名を読む', () => FLAG_PECOT_SESSION_TITLE)
    thenStepSync('期待するファイル名と一致する', () => {
      expect([flag]).toEqual([name])
    })
  })
})

describe('formatSessionTitle', () => {
  it('先頭の種別接頭辞 [Task] を落として「#番号 タイトル」にする', async () => {
    await explains('セッション名を作成する関数のテストです。タイトルの先頭の種別接頭辞 `[Task]` を取り除き、`#12 題名` の形式になることを確認します。')
    const title = givenStepSync('先頭に種別接頭辞 [Task] を持つタイトルと、番号 12 がある', () => '[Task] 題名')
    const sessionTitle = whenStepSync('セッション名を作成する', () => formatSessionTitle(12, title))
    thenStepSync('接頭辞を取り除いた「#12 題名」を返す', () => {
      expect(sessionTitle).toBe('#12 題名')
    })
  })

  it('全体を 40 文字で切る', async () => {
    await explains('セッション名の長さの上限のテストです。50 文字のタイトルを渡した場合に、全体が 40 文字に切り詰められることを確認します。')
    const title = givenStepSync('50 文字のタイトルと、番号 1253 がある', () => 'あ'.repeat(50))
    const result = whenStepSync('セッション名を作成する', () => formatSessionTitle(1253, title))
    thenStepSync('全体を 40 文字に切り詰めて返す', () => {
      expect(result).toBe(`#1253 ${'あ'.repeat(SESSION_TITLE_MAX_CHARS - '#1253 '.length)}`)
      expect(result).toHaveLength(SESSION_TITLE_MAX_CHARS)
    })
  })

  it('ちょうど 40 文字なら切らない', async () => {
    await explains('セッション名の長さの上限のテストです。全体がちょうど 40 文字の場合に、タイトルが切り詰められずに残ることを確認します。')
    const title = givenStepSync('全体がちょうど 40 文字になるタイトルと、番号 1253 がある', () => 'あ'.repeat(SESSION_TITLE_MAX_CHARS - '#1253 '.length))
    const sessionTitle = whenStepSync('セッション名を作成する', () => formatSessionTitle(1253, title))
    thenStepSync('タイトルを切り詰めずに返す', () => {
      expect(sessionTitle).toBe(`#1253 ${title}`)
    })
  })

  it('切った位置が空白なら末尾の空白を落とす', async () => {
    await explains('セッション名を切り詰める位置のテストです。切り詰めた位置が空白の場合に、末尾の空白が取り除かれることを確認します。')
    const title = givenStepSync('切り詰める位置が空白になるタイトルと、番号 1253 がある', () => `${'あ'.repeat(33)} ${'い'.repeat(10)}`)
    const sessionTitle = whenStepSync('セッション名を作成する', () => formatSessionTitle(1253, title))
    thenStepSync('末尾の空白を取り除いて返す', () => {
      expect(sessionTitle).toBe(`#1253 ${'あ'.repeat(33)}`)
    })
  })

  it('[Task]/[Bug]/[Epic] 以外の先頭の [...] は残す', async () => {
    await explains('セッション名から取り除く接頭辞のテストです。`[Task]`・`[Bug]`・`[Epic]` は取り除かれ、`[pecot-visual]` のようなそれ以外の接頭辞は残ることを確認します。')
    const kept = givenStepSync('先頭に接頭辞 [pecot-visual] を持つタイトルがある', () => '[pecot-visual] 修正')
    const removed = givenStepSync('先頭に接頭辞 [Epic] を持つタイトルがある', () => '[Epic] 親')
    const keptTitle = whenStepSync('接頭辞 [pecot-visual] のタイトルでセッション名を作成する', () => formatSessionTitle(9, kept))
    const removedTitle = whenStepSync('接頭辞 [Epic] のタイトルでセッション名を作成する', () => formatSessionTitle(9, removed))
    thenStepSync('[pecot-visual] は残し、[Epic] は取り除く', () => {
      expect(keptTitle).toBe('#9 [pecot-visual] 修正')
      expect(removedTitle).toBe('#9 親')
    })
  })

  it('タイトルが空、もしくは接頭辞のみなら、セッション名は番号になる', async () => {
    await explains('セッション名を作成する関数のテストです。タイトルが空の場合と接頭辞だけの場合に、セッション名が `#7` のように番号だけになることを確認します。')
    const empty = givenStepSync('空のタイトルがある', () => '')
    const prefixOnly = givenStepSync('接頭辞 [Bug] だけのタイトルがある', () => '[Bug]   ')
    const emptyTitle = whenStepSync('空のタイトルでセッション名を作成する', () => formatSessionTitle(7, empty))
    const prefixOnlyTitle = whenStepSync('接頭辞だけのタイトルでセッション名を作成する', () => formatSessionTitle(7, prefixOnly))
    thenStepSync('どちらも番号だけのセッション名を返す', () => {
      expect(emptyTitle).toBe('#7')
      expect(prefixOnlyTitle).toBe('#7')
    })
  })

  it('絵文字はコードポイント 1 つとして数える（Python の len と同じ）', async () => {
    await explains('セッション名を切り詰める際の文字の数え方のテストです。絵文字 60 個のタイトルを渡した場合に、絵文字を 1 文字として数え（Python の `len` と同じ）、40 文字に切り詰められることを確認します。')
    const title = givenStepSync('絵文字 60 個のタイトルがある', () => '\u{1F600}'.repeat(60))
    const result = whenStepSync('セッション名を作成する', () => formatSessionTitle(1, title))
    thenStepSync('絵文字を 1 文字として数え、40 文字に切り詰めて返す', () => {
      expect(splitCodePoints(result)).toHaveLength(SESSION_TITLE_MAX_CHARS)
    })
  })
})

describe('workDirectoryName', () => {
  it('owner/repo/N 形式の参照を渡すと、末尾の番号を返す', async () => {
    await explains('作業ディレクトリ名を求める関数のテストです。`owner/repo/N` の形式の参照を渡した場合に、末尾の番号を返すことを確認します。')
    const reference = givenStepSync('owner/repo/N 形式の参照 acme-labs/aist-plugin/655 がある', () => 'acme-labs/aist-plugin/655')
    const name = whenStepSync('作業ディレクトリ名を求める', () => workDirectoryName(reference))
    thenStepSync('末尾の番号を返す', () => {
      expect(name).toBe('655')
    })
  })

  it('番号だけを渡すと、その番号を返す', async () => {
    await explains('作業ディレクトリ名を求める関数のテストです。番号だけを渡した場合に、その番号をそのまま返すことを確認します。')
    const reference = givenStepSync('番号だけの参照 42 がある', () => '42')
    const name = whenStepSync('作業ディレクトリ名を求める', () => workDirectoryName(reference))
    thenStepSync('その番号をそのまま返す', () => {
      expect(name).toBe('42')
    })
  })

  it('参照の末尾にスラッシュが続く場合は、無視して番号を返す', async () => {
    await explains('作業ディレクトリ名を求める関数のテストです。参照の末尾にスラッシュが続く場合に、スラッシュを無視して番号を返すことを確認します。')
    const reference = givenStepSync('末尾にスラッシュを持つ参照 o/r/7// がある', () => 'o/r/7//')
    const name = whenStepSync('作業ディレクトリ名を求める', () => workDirectoryName(reference))
    thenStepSync('スラッシュを無視して番号を返す', () => {
      expect(name).toBe('7')
    })
  })

  it('全角数字などの ASCII 以外の数字は通さない（.pecot/work の直下は Issue 番号の数字だけ）', async () => {
    await explains('作業ディレクトリ名を求める関数のテストです。全角数字など ASCII 以外の数字を渡した場合に、`.pecot/work` の直下に使えない値として `undefined` を返すことを確認します。')
    const fullWidth = givenStepSync('全角数字の番号を持つ参照がある', () => 'o/r/\u{FF11}\u{FF12}')
    const arabicIndic = givenStepSync('アラビア・インド数字の番号だけの参照がある', () => '\u{663}')
    const fullWidthName = whenStepSync('全角数字の参照で作業ディレクトリ名を求める', () => workDirectoryName(fullWidth))
    const arabicIndicName = whenStepSync('アラビア・インド数字の参照で作業ディレクトリ名を求める', () => workDirectoryName(arabicIndic))
    thenStepSync('どちらも使えない値として返さない', () => {
      expect(fullWidthName).toBeUndefined()
      expect(arabicIndicName).toBeUndefined()
    })
  })

  it('末尾が番号でない参照を渡すと、undefined を返す', async () => {
    await explains('作業ディレクトリ名を求める関数のテストです。末尾が番号でない参照を渡した場合に、`undefined` を返すことを確認します。')
    const reference = givenStepSync('末尾に番号を持たない参照 not-a-ref がある', () => 'not-a-ref')
    const name = whenStepSync('作業ディレクトリ名を求める', () => workDirectoryName(reference))
    thenStepSync('何も返さない', () => {
      expect(name).toBeUndefined()
    })
  })
})

describe('planWorkTarget', () => {
  it('参照とタイトルを渡すと、#番号 タイトル の形のセッション名を返す', async () => {
    await explains('着手対象からセッション名を作成する関数のテストです。参照とタイトルを渡した場合に、`#1253 題名` の形式のセッション名を返すことを確認します。')
    const reference = givenStepSync('参照 acme-labs/aist-plugin/1253 と、タイトル [Task] 題名 がある', () => 'acme-labs/aist-plugin/1253')
    const sessionTitle = whenStepSync('着手対象からセッション名を作成する', () => planWorkTarget(reference, '[Task] 題名'))
    thenStepSync('「#1253 題名」の形のセッション名を返す', () => {
      expect(sessionTitle).toBe('#1253 題名')
    })
  })

  it('タイトルが空の場合は、番号だけのセッション名を返す', async () => {
    await explains('着手対象からセッション名を作成する関数のテストです。タイトルが空の場合に、`#5` のように番号だけのセッション名を返すことを確認します。')
    const reference = givenStepSync('参照 owner/repo/5 と、空のタイトルがある', () => 'owner/repo/5')
    const sessionTitle = whenStepSync('着手対象からセッション名を作成する', () => planWorkTarget(reference, ''))
    thenStepSync('番号だけのセッション名を返す', () => {
      expect(sessionTitle).toBe('#5')
    })
  })

  it('番号が数字でない場合は、Python の int() と同じ文の InvalidValueError が発生する', async () => {
    await explains('着手対象からセッション名を作成する関数のテストです。番号が数字でない場合に、`InvalidValueError` が発生し、メッセージが Python の `int()` と同じ文になることを確認します。')
    const reference = givenStepSync('番号の部分に数字以外を持つ参照 owner/repo/abc がある', () => 'owner/repo/abc')
    const outcome = whenStepSync('着手対象からセッション名を作成する', () => outcomeOf(() => planWorkTarget(reference, '題名')))
    thenStepSync('Python の int() と同じ文の InvalidValueError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(InvalidValueError)
      expect(() => replay(outcome)).toThrow('invalid literal for int() with base 10: \'abc\'')
    })
  })
})

describe('sessionTitleNumber', () => {
  it('先頭の #番号 を取り出し、取り出せない場合は undefined を返す', async () => {
    await explains('セッション名から番号を取り出す関数のテストです。先頭が `#30` の形式の場合は番号を返し、それ以外の文字列や `undefined` の場合は `undefined` を返すことを確認します。')
    const titles = givenStepSync('先頭が #30 の形式のセッション名と、それ以外の文字列と、undefined がある', (): (string | undefined)[] => ['#30 次の作業', 'x', undefined])
    const numbers = whenStepSync('セッション名から番号を取り出す', () => titles.map(title => sessionTitleNumber(title)))
    thenStepSync('先頭が #30 の形式なら番号を返し、それ以外は返さない', () => {
      expect(numbers).toEqual([30, undefined, undefined])
    })
  })
})

describe('.pecot-base の 1 行', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567'
  const issue = createIssueReference(createRepositoryReference('Acme', 'Demo'), 3)

  it('フラグのファイル名は .pecot-base と一致する', async () => {
    await explains('`.pecot-base` のファイル名のテストです。定数 `FLAG_PECOT_BASE` が `.pecot-base` であることを確認します。')
    const name = givenStepSync('ファイル名 .pecot-base がある', () => '.pecot-base')
    const flag = whenStepSync('フラグのファイル名を読む', () => FLAG_PECOT_BASE)
    thenStepSync('.pecot-base と一致する', () => {
      expect(flag).toBe(name)
    })
  })

  it('スタックしたときは、ブランチ・SHA・スタック先を空白で区切る', async () => {
    await explains('`.pecot-base` の 1 行を作成する関数のテストです。スタックした場合に、ブランチ・SHA・スタック先の Issue を空白で区切った 1 行になることを確認します。')
    const record = givenStepSync('スタックした記録がある', () => ({ branch: 'feat/3', sha: SHA, stackedOn: issue }))
    const line = whenStepSync('.pecot-base の 1 行を作成する', () => formatBaseRecord(record))
    thenStepSync('ブランチ・SHA・スタック先を空白で区切って返す', () => {
      expect(line).toBe(`feat/3 ${SHA} Acme/Demo#3`)
    })
  })

  it('開発ブランチから着手したときは、ブランチと SHA だけにする', async () => {
    await explains('`.pecot-base` の 1 行を作成する関数のテストです。開発ブランチから着手した場合に、ブランチと SHA だけの 1 行になることを確認します。')
    const record = givenStepSync('開発ブランチから着手した記録がある', () => ({ branch: 'main', sha: SHA, stackedOn: undefined }))
    const line = whenStepSync('.pecot-base の 1 行を作成する', () => formatBaseRecord(record))
    thenStepSync('ブランチと SHA だけを返す', () => {
      expect(line).toBe(`main ${SHA}`)
    })
  })

  it('作成した 1 行を読み取ると、元の値に戻る', async () => {
    await explains('`.pecot-base` の 1 行を読み取る関数のテストです。作成した 1 行を読み取った場合に、スタックした記録と開発ブランチの記録のどちらも元の値に戻ることを確認します。')
    const stackedLine = givenStepSync('スタックした記録から作成した 1 行がある', () => formatBaseRecord({ branch: 'feat/3', sha: SHA, stackedOn: issue }))
    const developmentLine = givenStepSync('開発ブランチから着手した記録の 1 行がある', () => `main ${SHA}`)
    const stacked = whenStepSync('スタックした記録の 1 行を読み取る', () => interpretBaseRecord(stackedLine))
    const development = whenStepSync('開発ブランチの記録の 1 行を読み取る', () => interpretBaseRecord(developmentLine))
    thenStepSync('どちらも元の値に戻る', () => {
      expect(stacked).toMatchObject({ kind: 'stacked', record: { branch: 'feat/3', sha: SHA }, stackedOn: { repository: { owner: 'Acme', repository: 'Demo' }, number: 3 } })
      expect(development).toEqual({ kind: 'development', record: { branch: 'main', sha: SHA, stackedOn: undefined } })
    })
  })

  it('リポジトリ名の大文字と小文字を保って書き、読み取った結果にも保たれる', async () => {
    await explains('`.pecot-base` の 1 行のテストです。リポジトリ名の大文字と小文字が、書いた 1 行と、それを読み取った結果の両方に保たれることを確認します。')
    const record = givenStepSync('大文字を含むリポジトリ名の Issue にスタックした記録がある', () => ({ branch: 'feat/3', sha: SHA, stackedOn: issue }))
    const written = whenStepSync('.pecot-base の 1 行を作成する', () => formatBaseRecord(record))
    const reading = whenStepSync('作成した 1 行を読み取る', () => interpretBaseRecord(written))
    thenStepSync('書いた 1 行にも、読み取った結果にも、大文字と小文字が保たれる', () => {
      expect(written).toBe(`feat/3 ${SHA} Acme/Demo#3`)
      expect(reading).toMatchObject({ kind: 'stacked', stackedOn: { repository: { owner: 'Acme', repository: 'Demo' } } })
    })
  })

  it('ファイルが存在しない場合は、開発ブランチから着手したものとして読み取る', async () => {
    await explains('`.pecot-base` の 1 行を読み取る関数のテストです。ファイルが存在しない場合に、開発ブランチから着手したものとして扱うことを確認します。')
    const content = givenStepSync('ファイルが存在しない', (): string | undefined => undefined)
    const reading = whenStepSync('.pecot-base の 1 行を読み取る', () => interpretBaseRecord(content))
    thenStepSync('開発ブランチから着手したものとして返す', () => {
      expect(reading).toEqual({ kind: 'development', record: undefined })
    })
  })

  it.for([
    { name: '空', content: '' },
    { name: 'SHA が無い', content: 'main' },
    { name: 'SHA の形が違う', content: 'main abc123' },
    { name: 'スタック先の形が違う', content: `main ${SHA} #3` },
    { name: 'スタック先の番号が 0', content: `main ${SHA} acme/demo#0` },
    { name: '項目が多い', content: `main ${SHA} acme/demo#3 extra` },
  ])('形が誤っている（$name）と malformed', async ({ name, content }) => {
    await explains('`.pecot-base` の 1 行を読み取る関数のテストです。空の内容や SHA の形式が誤っている内容などの場合に、内容をそのまま持つ `malformed` として扱うことを確認します。')
    const line = givenStepSync(`形が誤っている内容（${name}）がある`, () => content)
    const reading = whenStepSync('.pecot-base の 1 行を読み取る', () => interpretBaseRecord(line))
    thenStepSync('内容をそのまま持つ malformed を返す', () => {
      expect(reading).toEqual({ kind: 'malformed', content })
    })
  })
})

describe('baseRecordOf', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567'
  const issue = createIssueReference(createRepositoryReference('acme', 'demo'), 3)
  const stacked: BaseRecord = { branch: 'feat/3', sha: SHA, stackedOn: issue }
  const integration: BaseRecord = { branch: 'integration/demo', sha: SHA, stackedOn: undefined }
  const development: BaseRecord = { branch: 'main', sha: SHA, stackedOn: undefined }

  it.for<{ readonly name: string, readonly reading: BaseReading, readonly developBranch: string | undefined, readonly expected: BaseRecord | undefined }>([
    { name: 'スタック先の Issue がある記録', reading: { kind: 'stacked', record: stacked, stackedOn: issue }, developBranch: 'main', expected: stacked },
    { name: 'スタック先の Issue があり、開発ブランチが未設定の記録', reading: { kind: 'stacked', record: stacked, stackedOn: issue }, developBranch: undefined, expected: stacked },
    { name: '開発ブランチと異なるブランチの記録', reading: { kind: 'development', record: integration }, developBranch: 'main', expected: integration },
    { name: '開発ブランチの記録', reading: { kind: 'development', record: development }, developBranch: 'main', expected: undefined },
    { name: 'スタック先の Issue が無く、開発ブランチが未設定の記録', reading: { kind: 'development', record: integration }, developBranch: undefined, expected: undefined },
    { name: '記録が無い状態', reading: { kind: 'development', record: undefined }, developBranch: 'main', expected: undefined },
    { name: '形が誤っている記録', reading: { kind: 'malformed', content: 'main' }, developBranch: 'main', expected: undefined },
  ])('$name から、開発ブランチ以外の base の記録を求める', async ({ name, reading, developBranch, expected }) => {
    await explains(`\`.pecot-base\` の読み取りの結果から、開発ブランチ以外の base の記録を求める関数のテストです。${name}の場合に、${expected === undefined ? '記録を返さない' : `\`${expected.branch}\` の記録を返す`}ことを確認します。`)
    const given = givenStepSync(`${name}がある`, () => reading)
    const record = whenStepSync('base の記録を求める', () => baseRecordOf(given, developBranch))
    thenStepSync(expected === undefined ? '記録を返さない' : '記録を返す', () => {
      expect(record).toEqual(expected)
    })
  })
})

describe('.pecot-restack の 1 行', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567'
  const LEASE = 'fedcba9876543210fedcba9876543210fedcba98'
  const issue = createIssueReference(createRepositoryReference('Acme', 'Demo'), 3)

  it('フラグのファイル名は .pecot-restack と一致する', async () => {
    await explains('`.pecot-restack` のファイル名のテストです。定数 `FLAG_PECOT_RESTACK` が `.pecot-restack` であることを確認します。')
    const name = givenStepSync('ファイル名 .pecot-restack がある', () => '.pecot-restack')
    const flag = whenStepSync('フラグのファイル名を読む', () => FLAG_PECOT_RESTACK)
    thenStepSync('.pecot-restack と一致する', () => {
      expect(flag).toBe(name)
    })
  })

  it('スタックの記録を保つときは、8 つの項目を空白で区切る', async () => {
    await explains('`.pecot-restack` の 1 行を作成する関数のテストです。スタックの記録を保つ場合に、8 つの項目を空白で区切った 1 行になり、読み取ると元の値に戻ることを確認します。')
    const progress = givenStepSync('スタックの記録を保つ進捗の記録がある', () => ({ remote: 'origin', branch: 'feat/4', originalSha: SHA, ontoBranch: 'feat/3', ontoSha: SHA, leaseSha: LEASE, stackedOn: issue, recordSha: LEASE }))
    const line = whenStepSync('.pecot-restack の 1 行を作成する', () => formatRestackProgress(progress))
    const reading = whenStepSync('作成した 1 行を読み取る', () => interpretRestackProgress(line))
    thenStepSync('8 つの項目を空白で区切った 1 行になり、読み取ると元の値に戻る', () => {
      expect(line).toBe(`origin feat/4 ${SHA} feat/3 ${SHA} ${LEASE} Acme/Demo#3 ${LEASE}`)
      expect(reading).toEqual({ kind: 'progress', progress })
    })
  })

  it('remote にブランチが存在せず、開発ブランチへスタックし直す場合は、存在しない項目を - にする', async () => {
    await explains('`.pecot-restack` の 1 行を作成する関数のテストです。remote にブランチが存在せず開発ブランチへスタックし直す場合に、存在しない項目が `-` で表され、読み取ると元の値に戻ることを確認します。')
    const progress = givenStepSync('remote にブランチが存在せず、開発ブランチへスタックし直す進捗の記録がある', () => ({ remote: 'origin', branch: 'feat/4', originalSha: SHA, ontoBranch: 'main', ontoSha: SHA, leaseSha: undefined, stackedOn: undefined, recordSha: undefined }))
    const line = whenStepSync('.pecot-restack の 1 行を作成する', () => formatRestackProgress(progress))
    const reading = whenStepSync('作成した 1 行を読み取る', () => interpretRestackProgress(line))
    thenStepSync('存在しない項目を - で表した 1 行になり、読み取ると元の値に戻る', () => {
      expect(line).toBe(`origin feat/4 ${SHA} main ${SHA} - - -`)
      expect(reading).toEqual({ kind: 'progress', progress })
    })
  })

  it('古い版が書いた 7 項目の行を読み取る場合は、記録の位置を未設定として扱う', async () => {
    await explains('`.pecot-restack` の 1 行を読み取る関数のテストです。古い版が書いた 7 項目の行を渡した場合に、記録の位置を未設定として扱うことを確認します。')
    const line = givenStepSync('古い版が書いた 7 項目の行がある', () => `origin feat/4 ${SHA} feat/3 ${SHA} ${LEASE} Acme/Demo#3`)
    const reading = whenStepSync('.pecot-restack の 1 行を読み取る', () => interpretRestackProgress(line))
    thenStepSync('記録の位置を未設定として返す', () => {
      expect(reading).toEqual({
        kind: 'progress',
        progress: { remote: 'origin', branch: 'feat/4', originalSha: SHA, ontoBranch: 'feat/3', ontoSha: SHA, leaseSha: LEASE, stackedOn: issue, recordSha: undefined },
      })
    })
  })

  it('ファイルが存在しない場合は、none として扱う', async () => {
    await explains('`.pecot-restack` の 1 行を読み取る関数のテストです。ファイルが存在しない場合に、`none` として扱うことを確認します。')
    const content = givenStepSync('ファイルが存在しない', (): string | undefined => undefined)
    const reading = whenStepSync('.pecot-restack の 1 行を読み取る', () => interpretRestackProgress(content))
    thenStepSync('none を返す', () => {
      expect(reading).toEqual({ kind: 'none' })
    })
  })

  it.for([
    { name: '空', content: '' },
    { name: '項目が足りない', content: `origin feat/4 ${SHA} main ${SHA} -` },
    { name: '項目が多い', content: `origin feat/4 ${SHA} main ${SHA} - - - extra` },
    { name: '記録の位置の形が違う', content: `origin feat/4 ${SHA} main ${SHA} - - abc` },
    { name: 'SHA の形が違う', content: `origin feat/4 ${SHA} main abc - -` },
    { name: 'lease の形が違う', content: `origin feat/4 ${SHA} main ${SHA} abc -` },
    { name: 'スタック先の形が違う', content: `origin feat/4 ${SHA} main ${SHA} - #3` },
  ])('形が誤っている（$name）と malformed', async ({ name, content }) => {
    await explains('`.pecot-restack` の 1 行を読み取る関数のテストです。空の内容や項目の数が誤っている内容などの場合に、内容をそのまま持つ `malformed` として扱うことを確認します。')
    const line = givenStepSync(`形が誤っている内容（${name}）がある`, () => content)
    const reading = whenStepSync('.pecot-restack の 1 行を読み取る', () => interpretRestackProgress(line))
    thenStepSync('内容をそのまま持つ malformed を返す', () => {
      expect(reading).toEqual({ kind: 'malformed', content })
    })
  })
})
