/**
@module-tag component
*/
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../living-docs/src/vitest/step.ts'
import { missingMessage, VERSION_FILE } from '../src/resources.ts'
import { casesOf, defaultAnalyzer, RESOURCE } from '../src/rules/no-omitted-argument/rule.ts'
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'
import { fixture, lintWith, recordedAnalyzer, recordedSentence } from './helpers/recorded.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

testFeature('JA_WRITING-COMMAND-LINT')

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
    const analyzer = givenStepSync('記録した解析結果の解析器がある', () => recordedAnalyzer())
    const result = await whenStep('記録した解析結果で文書に規則を適用する', () => lintWith(analyzer, fixture('phrases.md')))
    thenStepSync('報告の位置と文言が期待どおりになる', () => {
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
    const parse = givenStepSync('空の出力を返す解析の関数がある', () => vi.fn(() => Promise.resolve('')))
    const result = await whenStep('KNP の無い解析器で文書に規則を適用する', () => lintWith(recordedAnalyzer({ root: undefined, parse }), '試す依頼。\n\n直す前。\n'))
    thenStepSync('解析せず、導入の手順を 1 件だけ報告する', () => {
      expect(parse).not.toHaveBeenCalled()
      expect(result.messages.map(message => [message.range, message.message])).toEqual([[[0, 12], missingMessage('KNP', RESOURCE)]])
    })
  })

  it('対象の文が無い文書では、KNP を呼ばずに何も報告しない', async () => {
    await explains('規則 `no-omitted-argument` のテストです。コードのブロックだけの文書で、解析器を呼ばず、何も報告しないことを確認します。')
    const parse = givenStepSync('空の出力を返す解析の関数がある', () => vi.fn(() => Promise.resolve('')))
    const result = await whenStep('コードのブロックだけの文書に規則を適用する', () => lintWith(recordedAnalyzer({ root: undefined, parse }), '```sh\nls\n```\n'))
    thenStepSync('解析せず、報告が 1 件も返らない', () => {
      expect(parse).not.toHaveBeenCalled()
      expect(result.messages).toEqual([])
    })
  })

  it('KNP が解析できなかった文は、文全体の位置に確認を促す文言で報告する', async () => {
    await explains('規則 `no-omitted-argument` のテストです。KNP の出力にその文の結果が存在しない場合に、文全体の位置へ確認を促す文言を報告することを確認します。')
    const analyzer = givenStepSync('結果を返さない解析器がある', () => recordedAnalyzer({ parse: () => Promise.resolve('') }))
    const result = await whenStep('結果を返さない解析器で文書に規則を適用する', () => lintWith(analyzer, '前置き。試す依頼。\n'))
    thenStepSync('報告の位置と文言が期待どおりになる', () => {
      expect(result.messages.map(message => [message.range, message.message])).toEqual([
        [[0, 4], 'KNP could not parse this sentence. Check its noun-modifying clauses yourself.'],
        [[4, 9], 'KNP could not parse this sentence. Check its noun-modifying clauses yourself.'],
      ])
    })
  })

  it('KNP の出力の語が元の文とそろわないときは、文全体の位置に報告する', async () => {
    await explains('規則 `no-omitted-argument` のテストです。KNP の出力の語をつないだ文字列が元の文と一致しない場合に、文全体の位置へ報告することを確認します。')
    const analyzer = givenStepSync('別の文の解析結果を返す解析器がある', () => recordedAnalyzer({ parse: parseAnotherSentence }))
    const result = await whenStep('別の文の解析結果を返す解析器で文書に規則を適用する', () => lintWith(analyzer, '試す依頼の件。\n'))
    thenStepSync('報告の位置が期待どおりになる', () => {
      expect(result.messages.map(message => message.range)).toEqual([[0, 7]])
    })
  })
})

describe('casesOf', () => {
  it('省略された格の数に応じて、報告の文の格の句を単数と複数で書き分ける', async () => {
    await explains('報告の文の格の句を作る `casesOf` のテストです。格が 1 つ・2 つ・3 つの場合に、英語の単数と複数の句を返すことを確認します。')
    const caseLists = givenStepSync('格が 1 つ・2 つ・3 つの一覧がある', () => [['ヲ'], ['ガ', 'ヲ'], ['ガ', 'ヲ', 'ニ']])
    const phrases = whenStepSync('格の句を作る', () => caseLists.map(cases => casesOf(cases)))
    thenStepSync('格の句が期待どおりになる', () => {
      expect(phrases[0]).toBe('the ヲ-case argument')
      expect(phrases[1]).toBe('the ガ- and ヲ-case arguments')
      expect(phrases[2]).toBe('the ガ-, ヲ- and ニ-case arguments')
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
    await givenStep('導入の終わった KNP がある', async () => {
      await writeIn(knp, VERSION_FILE, '1\n')
      vi.stubEnv('XDG_CACHE_HOME', created)
    })
    const caseFrames = whenStepSync('既定の解析器から格フレームの読み手を作る', () => defaultAnalyzer.caseFrames(knp))
    thenStepSync('導入先と格フレームの読み手が期待どおりになる', () => {
      expect(defaultAnalyzer.root).toBe(knp)
      expect(caseFrames.framesOf).toBeTypeOf('function')
    })
  })
})
