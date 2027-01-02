/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import { issuesToFindings } from '../src/domain/issues.js'
import { formatFinding, sortFindings } from '../src/domain/finding.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

type Issue = z.core.$ZodIssue

function lines(issues: readonly Issue[], root: unknown, kind: 'generated' | 'authored' | 'targets' = 'authored'): string[] {
  return issuesToFindings(issues, 'f.yaml', root, kind).map(finding => formatFinding(finding))
}

describe('issuesToFindings', () => {
  it('未対応の種類の zod の issue があると、unknown validation issue として報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。変換の規則を持たない種類の issue を渡した場合に、無視せず `unknown validation issue` の行として出力することを確認します。')
    const issue = givenStepSync('変換の規則を持たない種類の issue がある', (): Issue => ({ code: 'not_multiple_of', divisor: 5, path: ['entries', 'PW-A', 'x'], message: 'Invalid number: must be a multiple of 5', input: 3 }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { entries: { 'PW-A': { x: 3 } } }))
    thenStepSync('unknown validation issue の行を返す', () => {
      expect(actual).toEqual([
        'error: f.yaml: PW-A: x: unknown validation issue (not_multiple_of): Invalid number: must be a multiple of 5',
      ])
    })
  })

  it('要素の数が足りない配列は、必要な数を含む must have at least の行として報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。配列の要素の数が下限に足りない issue を渡した場合に、`must have at least 1 item(s)` の行を出力することを確認します。')
    const issue = givenStepSync('配列の要素の数が下限の 1 に足りないという issue がある', (): Issue => ({ code: 'too_small', origin: 'array', minimum: 1, inclusive: true, path: ['entries', 'PW-A', 'x'], message: 'Too small', input: [] }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { entries: { 'PW-A': { x: [] } } }))
    thenStepSync('must have at least 1 item(s) の行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: PW-A: x: must have at least 1 item(s)'])
    })
  })

  it('空の文字列は is empty とし、既定値を書ける欄には括弧の案内を付けて報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。`on_error` が空の文字列の場合に、`is empty` に `(write "default" if nothing remains)` の案内を付けた行を出力することを確認します。')
    const issue = givenStepSync('on_error が空の文字列だという issue がある', (): Issue => ({ code: 'too_small', origin: 'string', minimum: 1, inclusive: true, path: ['entries', 'PW-A', 'on_error'], message: 'Too small', input: '' }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { entries: { 'PW-A': { on_error: '' } } }))
    thenStepSync('is empty に既定値の案内を付けた行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: PW-A: on_error: is empty (write "default" if nothing remains)'])
    })
  })

  it('既定値を書けない欄の空の文字列は、案内を付けず is empty だけで報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。`examples[0].note` が空白だけの場合に、案内を付けず `is empty` だけの行を出力することを確認します。')
    const issue = givenStepSync('既定値を書けない欄が空白だけだという issue がある', (): Issue => ({ code: 'too_small', origin: 'string', minimum: 1, inclusive: true, path: ['entries', 'PW-A', 'examples', 0, 'note'], message: 'Too small', input: ' ' }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { entries: { 'PW-A': { examples: [{ note: ' ' }] } } }))
    thenStepSync('案内を付けず、is empty だけの行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: PW-A: examples[0].note: is empty'])
    })
  })

  it('resources の欄の issue は、項目の ID の位置に uri を出力して報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。`resources` の欄の issue を渡した場合に、項目の ID の位置へ `uri` を出力することを、generated と authored の両方で確認します。')
    const uri = 'pecot-template://issue/task'
    const { generated, authored } = givenStepSync('generated と authored の、resources の欄の issue がある', () => ({
      generated: { code: 'invalid_type', expected: 'string', path: ['resources', 0, 'name'], message: 'Invalid input', input: undefined } satisfies Issue,
      authored: { code: 'too_small', origin: 'string', minimum: 1, inclusive: true, path: ['resources', uri, 'summary'], message: 'Too small', input: ' ' } satisfies Issue,
    }))
    const [generatedLines, authoredLines] = whenStepSync('それぞれの issue を検証エラーの行に変換する', () => [
      lines([generated], { resources: [{ uri }] }, 'generated'),
      lines([authored], { resources: { [uri]: { summary: ' ' } } }),
    ])
    thenStepSync('どちらも、項目の ID の位置に uri を出力した行を返す', () => {
      expect(generatedLines).toEqual([`error: f.yaml: ${uri}: name: field is missing`])
      expect(authoredLines).toEqual([`error: f.yaml: ${uri}: summary: is empty`])
    })
  })

  it('判別子を持たない invalid_union は、unknown validation issue として報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。判別子を持たない `invalid_union` の issue を渡した場合に、`unknown validation issue` の行を出力することを確認します。')
    const issue = givenStepSync('判別子を持たない invalid_union の issue がある', (): Issue => ({ code: 'invalid_union', errors: [], path: ['x'], message: 'Invalid input', input: 1 }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { x: 1 }))
    thenStepSync('unknown validation issue の行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: x: unknown validation issue (invalid_union): Invalid input'])
    })
  })

  it('custom の issue の message は、そのまま報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。`custom` の issue の message を、加工せずに行の理由として出力することを確認します。')
    const issue = givenStepSync('custom の issue がある', (): Issue => ({ code: 'custom', path: ['x'], message: 'because', input: 1 }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { x: 1 }))
    thenStepSync('message をそのまま理由にした行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: x: because'])
    })
  })

  it('最上位の未知のキーは、キーごとに unknown field として報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。最上位に未知のキーが 2 つある場合に、キーごとに `unknown field` の行を出力することを確認します。')
    const issue = givenStepSync('最上位に未知のキーが 2 つあるという issue がある', (): Issue => ({ code: 'unrecognized_keys', keys: ['a', 'b'], path: [], message: 'Unrecognized keys', input: {} }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { a: 1, b: 2 }))
    thenStepSync('キーごとに unknown field の行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: a: unknown field', 'error: f.yaml: b: unknown field'])
    })
  })

  it('generated の項目の issue は、項目の id を出力して報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。`generated.json` の 2 件目の項目の issue を渡した場合に、添字でなく項目の `id` を出力することを確認します。')
    const issue = givenStepSync('generated の 2 件目の項目の issue がある', (): Issue => ({ code: 'invalid_type', expected: 'boolean', path: ['entries', 1, 'hidden'], message: 'x', input: undefined }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { entries: [{ id: 'PW-A', hidden: true }, { id: 'PW-B' }] }, 'generated'))
    thenStepSync('添字でなく項目の id を出力した行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: PW-B: hidden: field is missing'])
    })
  })

  it('id を持たない generated の項目の issue は、添字を出力して報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。`id` を持たない項目の issue を渡した場合に、項目の位置を示す添字を出力することを確認します。')
    const issue = givenStepSync('id を持たない generated の項目の issue がある', (): Issue => ({ code: 'invalid_type', expected: 'string', path: ['entries', 0, 'id'], message: 'x', input: undefined }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { entries: [{}] }, 'generated'))
    thenStepSync('項目の添字を出力した行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: 0: id: field is missing'])
    })
  })

  it('配列の要素が存在しないと、添字を含む field is missing として報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。配列の 3 番目の要素が存在しない場合に、`list[2]: field is missing` の行を出力することを確認します。')
    const issue = givenStepSync('配列の 3 番目の要素が無いという issue がある', (): Issue => ({ code: 'invalid_type', expected: 'string', path: ['list', 2], message: 'x', input: undefined }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { list: ['a'] }))
    thenStepSync('添字を含む field is missing の行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: list[2]: field is missing'])
    })
  })

  it('値の型が違うと、実際の値の型を含めて報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。文字列を期待した欄に配列や数値が入っている場合に、`expected string but got array` のように実際の型を出力することを確認します。')
    const issue = givenStepSync('文字列を期待した欄の型が違うという issue がある', (): Issue => ({ code: 'invalid_type', expected: 'string', path: ['a', 'b'], message: 'x', input: 1 }))
    const [arrayLines, numberLines] = whenStepSync('値が配列の場合と数値の場合で、issue を検証エラーの行に変換する', () => [lines([issue], { a: { b: [] } }), lines([issue], { a: { b: 1 } })])
    thenStepSync('実際の値の型を含めた行を返す', () => {
      expect(arrayLines).toEqual(['error: f.yaml: a.b: expected string but got array'])
      expect(numberLines).toEqual(['error: f.yaml: a.b: expected string but got number'])
    })
  })

  it('項目の直下にないフィールドの issue は、括弧の案内を付けず報告する', async () => {
    await explains('zod の検証結果を検証エラーに変換する `issuesToFindings` のテストです。`examples[0].note` のような入れ子のフィールドが存在しない場合に、`field is missing` だけの行を出力することを確認します。')
    const issue = givenStepSync('入れ子のフィールドが無いという issue がある', (): Issue => ({ code: 'invalid_type', expected: 'string', path: ['entries', 'PW-A', 'examples', 0, 'note'], message: 'x', input: undefined }))
    const actual = whenStepSync('issue を検証エラーの行に変換する', () => lines([issue], { entries: { 'PW-A': { examples: [{}] } } }))
    thenStepSync('案内を付けず、field is missing だけの行を返す', () => {
      expect(actual).toEqual(['error: f.yaml: PW-A: examples[0].note: field is missing'])
    })
  })
})

describe('sortFindings', () => {
  it('検証エラーを、ファイル・行・id・フィールド・理由の順に、文字列の比較で並べる', async () => {
    await explains('検証エラーを並べ替える `sortFindings` のテストです。ファイル・行・項目の ID・フィールド・理由の順に、文字列として比較した結果の順に並ぶことを確認します。')
    const findings = givenStepSync('ファイル・行・id・フィールド・理由の違う検証エラーがある', () => [
      { file: 'b', scope: 'X', field: 'f', reason: 'r' },
      { file: 'a', line: 10, reason: 'r' },
      { file: 'a', line: 9, reason: 'r' },
      { file: 'a', scope: 'PW-A-01', reason: 'r' },
      { file: 'a', scope: 'PW-A', field: 'z', reason: 'r' },
      { file: 'a', scope: 'PW-A', field: 'z', reason: 'q' },
      { file: 'a', scope: 'PW-A', field: 'b', reason: 'r' },
    ])
    const sorted = whenStepSync('検証エラーを並べ替える', () => sortFindings(findings).map(finding => formatFinding(finding)))
    thenStepSync('ファイル・行・id・フィールド・理由の順に、文字列の比較で並べる', () => {
      expect(sorted).toEqual([
        'error: a: PW-A: b: r',
        'error: a: PW-A: z: q',
        'error: a: PW-A: z: r',
        'error: a: PW-A-01: r',
        'error: a:9: r',
        'error: a:10: r',
        'error: b: X: f: r',
      ])
    })
  })
})
