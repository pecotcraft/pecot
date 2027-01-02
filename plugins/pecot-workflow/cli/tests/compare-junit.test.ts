/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// bin/compare-junit.ts が、2 つの JUnit を (classname, name) ごとの結果で比べることを確かめる。
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'
import { compareJunit, main, parseJunit } from '../bin/compare-junit.js'
import { makeTemporaryDirectory } from '../../../../libs/workflow-core/tests/_helpers/temporary.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

function suite(body: string): string {
  return `<?xml version="1.0"?>\n<testsuites>\n<testsuite name="a.test.ts">\n${body}\n</testsuite>\n</testsuites>\n`
}

const PASSED = '<testcase classname="a.test.ts" name="通る" time="0.1">\n</testcase>'
const SELF_CLOSING = '<testcase classname="a.test.ts" name="自己閉じ" time="0.1" />'
const FAILED = '<testcase classname="a.test.ts" name="落ちる &gt; 入れ子" time="0.1">\n<failure message="x" type="AssertionError">&lt;failure&gt;</failure>\n</testcase>'
const ERRORED = '<testcase classname="a.test.ts" name="落ちる" time="0.1"><error message="x"/></testcase>'
const SKIPPED = '<testcase classname="a.test.ts" name="飛ばす" time="0"><skipped/></testcase>'

function files(first: string, second: string): readonly [string, string] {
  const directory = makeTemporaryDirectory()
  const firstPath = path.join(directory, 'one.xml')
  const secondPath = path.join(directory, 'two.xml')
  writeFileSync(firstPath, first)
  writeFileSync(secondPath, second)
  return [firstPath, secondPath]
}

function run(argv: readonly string[]): { readonly code: number, readonly stderr: string } {
  let stderr = ''
  const code = main(argv, {
    stderr: (text) => {
      stderr += text
    },
  })
  return { code, stderr }
}

describe('parseJunit', () => {
  it('子の要素から 4 つの結果を読み、属性の escape を戻す', async () => {
    await explains('JUnit を読み込む `parseJunit` のテストです。成功・失敗・エラー・スキップの 4 種類の `testcase` を含む JUnit を渡した場合に、属性のエスケープを戻した名前ごとに結果を返すことを確認します。')
    const xml = givenStepSync('成功・自己閉じ・失敗・エラー・スキップの 4 種類の結果を含む JUnit がある', () => suite([PASSED, SELF_CLOSING, FAILED, ERRORED, SKIPPED].join('\n')))
    const cases = whenStepSync('JUnit を読む', () => parseJunit(xml))
    thenStepSync('名前ごとの結果が 4 種類に分かれている', () => {
      expect(Object.fromEntries(cases)).toEqual({
        'a.test.ts::通る': 'passed',
        'a.test.ts::自己閉じ': 'passed',
        'a.test.ts::落ちる > 入れ子': 'failed',
        'a.test.ts::落ちる': 'error',
        'a.test.ts::飛ばす': 'skipped',
      })
    })
  })

  it('CDATA の中の要素の文字は、結果に影響しない', async () => {
    await explains('JUnit を読み込む `parseJunit` のテストです。`system-out` の CDATA に `<failure>` という文字列が含まれていても、そのテストの結果を `passed` のままにすることを確認します。')
    const xml = givenStepSync('system-out の CDATA に failure を含む JUnit がある', () => suite('<testcase classname="c" name="n"><system-out><![CDATA[<failure>]]></system-out></testcase>'))
    const cases = whenStepSync('JUnit を読む', () => parseJunit(xml))
    thenStepSync('結果が passed になっている', () => {
      expect(cases.get('c::n')).toBe('passed')
    })
  })
})

describe('compareJunit', () => {
  it('同じ結果なら、差を返さない', async () => {
    await explains('2 つの JUnit を比較する `compareJunit` のテストです。同じ結果を渡した場合に、片方だけのケースも結果が違うケースも空になることを確認します。')
    const cases = givenStepSync('成功と失敗を含む JUnit を読んだ結果がある', () => parseJunit(suite(`${PASSED}\n${FAILED}`)))
    const diff = whenStepSync('同じ結果どうしを比べる', () => compareJunit(cases, cases))
    thenStepSync('差が空になっている', () => {
      expect(diff).toEqual({ onlyFirst: [], onlySecond: [], changed: [] })
    })
  })

  it('片方にだけあるケースと、結果の違うケースを分けて返す', async () => {
    await explains('2 つの JUnit を比較する `compareJunit` のテストです。2 回目だけにあるケースと、結果の変わったケースがある場合は、それぞれを別の一覧に分けて返すことを確認します。')
    const { first, second } = givenStepSync('2 回目だけにあるケースと結果の変わったケースを含む 2 つの JUnit を読んだ結果がある', () => ({
      first: parseJunit(suite(`${PASSED}\n${FAILED}`)),
      second: parseJunit(suite(`${PASSED}\n${SKIPPED}\n${FAILED.replace('<failure', '<skipped').replace('</failure>', '</skipped>')}`)),
    }))
    const diff = whenStepSync('2 つの結果を比べる', () => compareJunit(first, second))
    thenStepSync('差が 2 回目だけのケースと結果の変わったケースに分かれている', () => {
      expect(diff).toEqual({
        onlyFirst: [],
        onlySecond: ['a.test.ts::飛ばす'],
        changed: ['a.test.ts::落ちる > 入れ子'],
      })
    })
  })
})

describe('main', () => {
  it('一致すれば 0 を返し、何も出力しない', async () => {
    await explains('比較スクリプトの `main` 関数 のテストです。2 つの JUnit の結果が一致する場合に、終了コード 0 を返し、標準エラー出力に何も出力しないことを確認します。')
    const [one, two] = givenStepSync('一致する 2 つの JUnit がある', () => files(suite(PASSED), suite(PASSED)))
    const result = whenStepSync('比較スクリプトを動かす', () => run([one, two]))
    thenStepSync('終了コードが 0 で、標準エラー出力が空になっている', () => {
      expect(result).toEqual({ code: 0, stderr: '' })
    })
  })

  it('結果に差があれば 1 を返し、1 回目と 2 回目の結果を並べて出力する', async () => {
    await explains('比較スクリプトの `main` 関数 のテストです。同じケースの結果が成功と失敗で異なる場合に、終了コード 1 を返し、1 回目と 2 回目の結果を並べて出力することを確認します。')
    const [one, two] = givenStepSync('同じケースの結果が成功と失敗で異なる 2 つの JUnit がある', () => files(suite(PASSED), suite(PASSED.replace('</testcase>', '<failure/></testcase>'))))
    const result = whenStepSync('比較スクリプトを動かす', () => run([one, two]))
    thenStepSync('終了コードが 1 で、1 回目と 2 回目の結果が並んで出力される', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe('結果が違うケース:\n  a.test.ts::通る  1 回目=passed  2 回目=failed\n')
    })
  })

  it('片方にだけあるケースは、どちらのファイルにあるかを出力する', async () => {
    await explains('比較スクリプトの `main` 関数 のテストです。片方のファイルにだけあるケースがある場合に、終了コード 1 を返し、ケースごとにそのファイルのパスと結果を出力することを確認します。')
    const [one, two] = givenStepSync('それぞれにだけあるケースを含む 2 つの JUnit がある', () => files(suite(`${PASSED}\n${SKIPPED}`), suite(`${PASSED}\n${ERRORED}`)))
    const result = whenStepSync('比較スクリプトを動かす', () => run([one, two]))
    thenStepSync('終了コードが 1 で、ケースごとにファイルのパスと結果が出力される', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toBe(`${one} にだけあるケース:\n  a.test.ts::飛ばす [skipped]\n${two} にだけあるケース:\n  a.test.ts::落ちる [error]\n`)
    })
  })

  it('1 つ目の JUnit が存在しなければ、理由を出力して 0 以外を返す', async () => {
    await explains('比較スクリプトの `main` 関数 のテストです。1 つ目の JUnit のファイルが存在しない場合に、終了コード 2 を返し、存在しないパスを示す理由を出力することを確認します。')
    const { missing, two } = givenStepSync('1 つ目の JUnit のパスが存在しない', () => {
      const [, second] = files(suite(PASSED), suite(PASSED))
      return { missing: path.join(path.dirname(second), 'none.xml'), two: second }
    })
    const result = whenStepSync('存在しないパスを渡して比較スクリプトを動かす', () => run([missing, two]))
    thenStepSync('終了コードが 2 で、存在しないパスを示す理由が出力される', () => {
      expect(result).toEqual({ code: 2, stderr: `JUnit がありません: ${missing}\n` })
    })
  })

  it('引数が不足していれば、使い方を出力して 2 を返す', async () => {
    await explains('比較スクリプトの `main` 関数 のテストです。引数が 1 つしかない場合に、終了コード 2 を返し、使い方を出力することを確認します。')
    const argv = givenStepSync('引数が 1 つしかない', () => ['one.xml'])
    const result = whenStepSync('比較スクリプトを動かす', () => run(argv))
    thenStepSync('終了コードが 2 で、使い方が出力される', () => {
      expect(result).toEqual({ code: 2, stderr: 'usage: compare-junit.ts <junit1.xml> <junit2.xml>\n' })
    })
  })
})
