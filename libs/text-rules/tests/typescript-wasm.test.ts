/**
@module-tag component
*/
import type * as NodeModule from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { buildDescriptor } from '../src/descriptor.js'
import { main } from '../src/main.js'
import type { IgnoreCheck, MainDependencies } from '../src/main.js'
import { typescriptStrings } from '../src/plugins/typescript.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('TEXT_RULES-ALL-RUNTIME_ENVIRONMENT')

// wasm の置き場を解決できない環境を、comments plugin の package.json の解決だけを失敗させて作る。
vi.mock('node:module', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeModule>()
  const createRequire = (url: string): NodeJS.Require => {
    const real = actual.createRequire(url)
    const resolve = (id: string): string => {
      if (id.includes('textlint-plugin-comments/package.json')) {
        throw new Error('wasm の置き場を解決できません')
      }
      return real.resolve(id)
    }
    return Object.assign(real, { resolve: Object.assign(resolve, { paths: (request: string) => real.resolve.paths(request) }) })
  }
  return Object.assign({}, actual, { createRequire })
})

describe('typescript plugin: wasm の置き場の解決', () => {
  it('wasm の置き場の解決は、最初の解析で行い、失敗を呼び出し側へ例外として返す', async () => {
    await explains('TypeScript の文字列を取り出す plugin が、wasm ファイルの置き場を解決する処理のテストです。解決に失敗する環境で最初の解析を呼んだ場合に、モジュールの読み込みでは失敗せず、解析が例外で失敗することを確認します。')
    const source = givenStepSync('wasm の置き場を解決できない環境で、TypeScript のソースがある', () => 'const a = 1\n')
    const parse = typescriptStrings('typescript')
    const failure = await whenStep('ソースを解析して、失敗を受け取る', async () => {
      try {
        await parse(source)
      }
      catch (error) {
        return error
      }
      return new Error('解析が失敗しませんでした')
    })
    thenStepSync('解析が、wasm の置き場を解決できない例外で失敗する', () => {
      expect(() => {
        throw failure
      }).toThrow('wasm の置き場を解決できません')
    })
  })

  it('wasm の置き場を解決できないと、違反ありの 1 ではなく、実行失敗の 2 を返す', async () => {
    await explains('`pecot-text-lint` の `main` のテストです。wasm の置き場の解決に失敗する環境で `.ts` ファイルを渡した場合に、エラーメッセージを標準エラーへ 1 件出力し、終了コード 2 を返すことを確認します。')
    const stderr: string[] = []
    const source = givenStepSync('wasm の置き場を解決できない環境で、.ts ファイルがある', () => 'a.ts')
    const code = await whenStep('.ts ファイルを規則にかける', () => main([source], {
      descriptor: buildDescriptor,
      readFile: () => Promise.resolve('const a = 1\n'),
      ignoreCheck: vi.fn<MainDependencies['ignoreCheck']>().mockResolvedValue(vi.fn<IgnoreCheck>().mockResolvedValue(false)),
      stdout: vi.fn(),
      stderr: (text) => {
        stderr.push(text)
      },
    }))
    thenStepSync('終了コード 2 を返し、エラーを標準エラーへ 1 件出力する', () => {
      expect(code).toBe(2)
      expect(stderr).toHaveLength(1)
      expect(stderr[0]).toMatch(/^pecot-text-lint: a\.ts: .*wasm の置き場を解決できません.*\n$/)
    })
  })
})
