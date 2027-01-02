/**
@module-tag component-integration
*/
import { execFile } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../living-docs/src/vitest/step.ts'
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'
import { temporaryDirectory } from './helpers/temporary.ts'

testFeature('JA_WRITING-ALL-RUNTIME_ENVIRONMENT')

const run = promisify(execFile)
const script = path.resolve(import.meta.dirname, '../src/resources/wordnet-index.py')
const fixture = path.resolve(import.meta.dirname, 'fixtures/wordnet-lmf.xml')

async function exitOf(commandArguments: readonly string[]): Promise<{ code: unknown, stderr: unknown }> {
  try {
    const { stderr } = await run('python3', commandArguments)
    return { code: 0, stderr }
  }
  catch (error: unknown) {
    if (error instanceof Error && 'code' in error && 'stderr' in error) return { code: error.code, stderr: error.stderr }
    throw error
  }
}

describe('wordnet-index.py', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  it('WN-LMF の XML から動詞の見出しと語義だけを取り出し、同義語を Sense の ID から見出しに引き直した JSON を書く', async () => {
    await explains('日本語 WordNet の XML を規則が読む JSON に変換する `wordnet-index.py` のテストです。名詞の見出しと語義を除き、`-plus-` を含む ID の同義語を見出しに引き直し、定義の存在しない語義を空文字列にすることを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const output = path.join(created, 'verbs.json')
    await givenStep('WN-LMF の XML がある', () => Promise.resolve(fixture))
    await whenStep('XML を JSON に変換する', () => run('python3', ['-I', script, fixture, output]))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- テスト用に作った一時ディレクトリの中のパス
    const text = await whenStep('JSON を読む', () => readFile(output, 'utf8'))
    thenStepSync('見出しと語義が期待どおりになる', () => {
      const index: unknown = JSON.parse(text)
      expect(index).toEqual({
        senses: {
          '確認+する': ['omw-ja-00000001-v', 'omw-ja-00000002-v'],
          '確かめる': ['omw-ja-00000003-v', 'omw-ja-00000001-v', 'omw-ja-00000004-v'],
        },
        synsets: {
          'omw-ja-00000001-v': { definition: '正しいかを調べる', lemmas: ['確かめる', '確認+する'] },
          'omw-ja-00000002-v': { definition: '', lemmas: ['確認+する'] },
          'omw-ja-00000003-v': { definition: 'はっきりさせる; 明らかにする', lemmas: ['確かめる'] },
          'omw-ja-00000004-v': { definition: '念を押す', lemmas: ['確かめる'] },
        },
      })
      expect(text).toBe(JSON.stringify(index))
    })
  })

  it('引数が 2 つでないと、使い方を標準エラーに出して終了コード 2 で終わる', async () => {
    await explains('`wordnet-index.py` の引数の確認のテストです。出力の JSON のパスを渡さない場合に、使い方を `error:` の行で標準エラーに出し、終了コード 2 で終わることを確認します。')
    const commandArguments = givenStepSync('出力のパスを含まない引数がある', () => ['-I', script, fixture])
    const result = await whenStep('出力のパスを渡さずに動かす', () => exitOf(commandArguments))
    thenStepSync('終了コードと標準エラーが期待どおりになる', () => {
      expect(result.code).toBe(2)
      expect(result.stderr).toBe('error: usage: wordnet-index.py <WN-LMF XML> <output JSON>\n')
    })
  })
})
