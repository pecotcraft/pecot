/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'
import {
  baseRecordOf,
  FLAG_PECOT_BASE,
  FLAG_PECOT_RESTACK,
  formatBaseRecord,
  formatRestackProgress,
  interpretRestackProgress,
  interpretBaseRecord,
  FLAG_PECOT_SESSION_TITLE,
  sessionTitleNumber,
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
