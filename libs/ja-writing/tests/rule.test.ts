import { rm } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { step, stepSync } from '../../interface-spec/src/vitest/step.ts'
import { rules, rulesConfig } from '../index.ts'
import { missingMessage, VERSION_FILE } from '../lib/resources.ts'
import { casesOf, defaultAnalyzer, RESOURCE } from '../lib/rules/no-omitted-argument/rule.ts'
import { explains } from './helpers/explains.ts'
import { fixture, lintWith, recordedAnalyzer, recordedSentence } from './helpers/recorded.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

// 「試す依頼」の文の解析結果を、1 番の文として返す
function parseAnotherSentence(): Promise<string> {
  return Promise.resolve(recordedSentence(4, 1))
}

describe('no-omitted-argument', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('連体修飾節の動詞の必要な格を節と被修飾名詞のどちらも埋めないと、節と被修飾名詞の位置に元の表記で報告する', async () => {
    await explains('規則 `no-omitted-argument` のテストです。記録した KNP の出力で、項の省略された連体修飾節だけを報告することを確認します。語句は、括弧と助詞を除き、インラインコードを元の表記で示します。')
    const result = await step('記録した解析結果で文書に規則を適用する', () => lintWith(recordedAnalyzer(), fixture('phrases.md')))
    stepSync('報告の位置と文言を比べる', () => {
      expect(result.messages.map(message => [message.loc.start.line, message.range, message.message])).toEqual([
        [4, [30, 34], 'The noun-modifying clause "試す依頼" omits the ヲ-case argument of the verb "試す".'],
        [5, [37, 40], 'The noun-modifying clause "直す前" omits the ヲ-case argument of the verb "直す".'],
        [9, [74, 79], 'The noun-modifying clause "試す依頼" omits the ヲ-case argument of the verb "試す".'],
        [10, [85, 101], 'The noun-modifying clause "組み立てに使う `cmake`" omits the ヲ-case argument of the verb "使う".'],
      ])
    })
  })

  it('KNP が導入されていないと、導入の手順を文書全体に 1 回だけ報告する', async () => {
    await explains('規則 `no-omitted-argument` のテストです。KNP が導入されていない場合に、解析せずに、導入のコマンドを示す文を 1 件だけ報告することを確認します。')
    const parse = vi.fn(() => Promise.resolve(''))
    const result = await step('KNP の無い解析器で文書に規則を適用する', () => lintWith(recordedAnalyzer({ root: undefined, parse }), '試す依頼。\n\n直す前。\n'))
    stepSync('報告の数と文言を比べる', () => {
      expect(parse).not.toHaveBeenCalled()
      expect(result.messages.map(message => [message.range, message.message])).toEqual([[[0, 12], missingMessage('KNP', RESOURCE)]])
    })
  })

  it('対象の文が無い文書では、KNP を呼ばずに何も報告しない', async () => {
    await explains('規則 `no-omitted-argument` のテストです。コードのブロックだけの文書で、解析器を呼ばず、何も報告しないことを確認します。')
    const parse = vi.fn(() => Promise.resolve(''))
    const result = await step('コードのブロックだけの文書に規則を適用する', () => lintWith(recordedAnalyzer({ root: undefined, parse }), '```sh\nls\n```\n'))
    stepSync('報告が無いことを比べる', () => {
      expect(parse).not.toHaveBeenCalled()
      expect(result.messages).toEqual([])
    })
  })

  it('KNP が解析できなかった文は、文全体の位置に確認を促す文言で報告する', async () => {
    await explains('規則 `no-omitted-argument` のテストです。KNP の出力にその文の結果が存在しない場合に、文全体の位置へ確認を促す文言を報告することを確認します。')
    const result = await step('結果を返さない解析器で文書に規則を適用する', () => lintWith(recordedAnalyzer({ parse: () => Promise.resolve('') }), '前置き。試す依頼。\n'))
    stepSync('報告の位置と文言を比べる', () => {
      expect(result.messages.map(message => [message.range, message.message])).toEqual([
        [[0, 4], 'KNP could not parse this sentence. Check its noun-modifying clauses yourself.'],
        [[4, 9], 'KNP could not parse this sentence. Check its noun-modifying clauses yourself.'],
      ])
    })
  })

  it('KNP の出力の語が元の文とそろわないときは、文全体の位置に報告する', async () => {
    await explains('規則 `no-omitted-argument` のテストです。KNP の出力の語をつないだ文字列が元の文と一致しない場合に、文全体の位置へ報告することを確認します。')
    const result = await step('別の文の解析結果を返す解析器で文書に規則を適用する', () => lintWith(recordedAnalyzer({ parse: parseAnotherSentence }), '試す依頼の件。\n'))
    stepSync('報告の位置を比べる', () => {
      expect(result.messages.map(message => message.range)).toEqual([[0, 7]])
    })
  })
})

describe('casesOf', () => {
  it('省略された格の数に応じて、報告の文の格の句を単数と複数で書き分ける', async () => {
    await explains('報告の文の格の句を作る `casesOf` のテストです。格が 1 つ・2 つ・3 つの場合に、英語の単数と複数の句を返すことを確認します。')
    stepSync('格の句を比べる', () => {
      expect(casesOf(['ヲ'])).toBe('the ヲ-case argument')
      expect(casesOf(['ガ', 'ヲ'])).toBe('the ガ- and ヲ-case arguments')
      expect(casesOf(['ガ', 'ヲ', 'ニ'])).toBe('the ガ-, ヲ- and ニ-case arguments')
    })
  })
})

describe('defaultAnalyzer', () => {
  let directory: string | undefined

  afterEach(async () => {
    vi.unstubAllEnvs()
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  it('XDG_CACHE_HOME の下に導入の終わった KNP があると、その場所を導入先として返す', async () => {
    await explains('既定の解析器 `defaultAnalyzer` のテストです。`XDG_CACHE_HOME` の下に版の目印のある KNP が存在する場合に、その場所を導入先として返すことを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const knp = path.join(created, 'pecot', 'ja-writing', 'knp')
    await step('導入の終わった KNP の場所を用意する', async () => {
      await writeIn(knp, VERSION_FILE, '1\n')
      vi.stubEnv('XDG_CACHE_HOME', created)
    })
    stepSync('導入先と格フレームの読み手を比べる', () => {
      expect(defaultAnalyzer.root).toBe(knp)
      expect(defaultAnalyzer.caseFrames(knp).framesOf).toBeTypeOf('function')
    })
  })
})

describe('preset', () => {
  it('規則 no-omitted-argument と heading-terms を持ち、設定が無くても有効にする', async () => {
    await explains('textlint のプリセットのテストです。`rules` と `rulesConfig` が、規則 `no-omitted-argument` と `heading-terms` を持ち、設定が無くても有効にすることを確認します。')
    stepSync('プリセットの規則と設定を比べる', () => {
      expect(Object.keys(rules)).toEqual(['no-omitted-argument', 'heading-terms'])
      expect(rulesConfig).toEqual({ 'no-omitted-argument': true, 'heading-terms': true })
    })
  })
})
