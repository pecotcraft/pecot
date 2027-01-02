/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { ALLOWLIST } from '../index.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PT-MCP-COMMON')

describe('ALLOWLIST', () => {
  it('ALLOWLIST のツール名は、重複しない', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリのツール名が重複せず、ツール名の種類の数がエントリの数と一致することを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    const uniqueCount = whenStepSync('ツール名の種類の数を数える', () => new Set(allowlist.map(entry => entry.toolName)).size)
    thenStepSync('種類の数がエントリの数と一致する', () => {
      expect(uniqueCount).toBe(ALLOWLIST.length)
    })
  })

  it('ALLOWLIST のツール名は aws_<service>_<subcommand> の形で、入力名に aws を含まない', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリで、ツール名が `aws_<service>_<subcommand>`（サブコマンドのハイフンはアンダースコア）と一致し、入力名に `aws` が含まれないことを確認します。')
    // 接頭辞 aws_ は「どの CLI を包んだツールか」を名前で示す。aws 以外の CLI を足すときは
    // 別の接頭辞で同居させる。入力名は AWS API のパラメータ名を写すので aws は現れない。
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('どのエントリもツール名が aws_<service>_<subcommand> の形で、入力名に aws を含まない', () => {
      for (const entry of allowlist) {
        const subcommand = entry.subcommand.replaceAll('-', '_')
        expect(entry.toolName).toBe(`aws_${entry.service}_${subcommand}`)
        for (const input of entry.inputs) expect(input.name).not.toContain('aws')
      }
    })
  })

  it('ALLOWLIST の位置引数は、0 から始まる連番で宣言する', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリで、位置引数の位置が 0 から始まる連番になっていることを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('どのエントリも位置引数の位置が 0 から始まる連番になっている', () => {
      for (const entry of allowlist) {
        const positions = entry.inputs
          .map(input => input.positional)
          .filter(position => position !== undefined)
        // 位置は 0 始まりの連番でなければ argv の並びが決まらない。
        expect(positions.toSorted((left, right) => left - right))
          .toEqual(Array.from({ length: positions.length }, (_, index) => index))
      }
    })
  })

  it('shorthand の入力は、同じエントリに存在する入力だけを構成要素として参照する', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。種類が `shorthand` の入力のすべてで、構成要素が空でなく、参照先の入力名が同じエントリに存在することを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('shorthand の入力は構成要素が空でなく、参照先が同じエントリの入力に存在する', () => {
      for (const entry of allowlist) {
        const names = new Set(entry.inputs.map(input => input.name))
        const shorthandInputs = entry.inputs.filter(candidate => candidate.kind === 'shorthand')
        for (const input of shorthandInputs) {
          expect(input.parts ?? []).not.toEqual([])
          const shorthandInputParts = input.parts ?? []
          for (const part of shorthandInputParts) {
            expect(names, `${entry.toolName}.${input.name}`).toContain(part.from)
          }
        }
      }
    })
  })

  it('shorthand-list の入力は、elements と awsFlag を持ち、parts を持たない', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。種類が `shorthand-list` の入力のすべてで、`elements` と `awsFlag` が定義され、`parts` が定義されていないことを確認します。')
    // shorthand（合成項目）と違い、利用者がオブジェクトの配列で直接指定する入力。
    // 項目の宣言先が parts のままだと組み立てが空振りする。
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('shorthand-list の入力は elements と awsFlag を持ち、parts を持たない', () => {
      for (const entry of allowlist) {
        const shorthandListInputs = entry.inputs.filter(candidate => candidate.kind === 'shorthand-list')
        for (const input of shorthandListInputs) {
          expect(input.parts, `${entry.toolName}.${input.name}`).toBeUndefined()
          expect(input.awsFlag, `${entry.toolName}.${input.name}`).toBeDefined()
          expect(input.elements ?? [], `${entry.toolName}.${input.name}`).not.toEqual([])
        }
      }
    })
  })

  it('exclusive に指定した入力名は、同じエントリに存在する', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。すべてのエントリで、`exclusive` のグループに挙げた入力名が、同じエントリの入力に存在することを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    whenStepSync('許可リストのエントリを 1 件ずつ取り出す', () => allowlist)
    thenStepSync('exclusive のグループに挙げた入力名が同じエントリの入力に存在する', () => {
      for (const entry of allowlist) {
        const names = new Set(entry.inputs.map(input => input.name))
        const exclusiveGroups = entry.exclusive ?? []
        for (const group of exclusiveGroups) {
          for (const name of group) expect(names, `${entry.toolName} の exclusive`).toContain(name)
        }
      }
    })
  })

  it('JSON 出力を持たないツールは、高レベル s3 コマンドの aws_s3_ls だけになる', async () => {
    await explains('許可するツールの一覧 `ALLOWLIST` のテストです。`jsonOutput` が偽のエントリが、`aws_s3_ls` だけであることを確認します。')
    const allowlist = givenStepSync('組み込みの許可リストがある', () => ALLOWLIST)
    const withoutJson = whenStepSync('JSON 出力を持たないツールを集める', () =>
      allowlist.filter(entry => !entry.jsonOutput).map(entry => entry.toolName))

    thenStepSync('aws_s3_ls だけを返す', () => {
      expect(withoutJson).toEqual(['aws_s3_ls'])
    })
  })
})

describe('出力が上限を超えたときの案内', () => {
  it('max_items の無いツールは、どれも案内を宣言し、案内する入力がそのツールの inputs にある', async () => {
    await explains('許可リスト `ALLOWLIST` のテストです。`pagination` が `max-items` でないツールが、案内 `truncationAdvice` を宣言していることを確認します。案内する入力の名前は、そのツールの `inputs` と案内の文にあるものだけです。')
    const entries = givenStepSync('max_items の無いツールのエントリがある', () => ALLOWLIST.filter(entry => entry.pagination !== 'max-items'))
    const { undeclared, unknownInputs } = whenStepSync('案内の宣言を確認する', () => ({
      undeclared: entries.filter(entry => entry.truncationAdvice === undefined).map(entry => entry.toolName),
      unknownInputs: entries.flatMap(({ toolName, inputs, truncationAdvice }) => (truncationAdvice?.inputs ?? [])
        .filter(name => truncationAdvice?.message.includes(name) !== true || inputs.every(input => input.name !== name))
        .map(name => `${toolName}: ${name}`)),
    }))
    thenStepSync('宣言の無いツールと、存在しない入力の案内が無い', () => {
      expect(entries).not.toHaveLength(0)
      expect(undeclared).toEqual([])
      expect(unknownInputs).toEqual([])
    })
  })
})
