import { rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { step, stepSync } from '../../interface-spec/src/vitest/step.ts'
import { knpInput, parseKnp, runKnp } from '../lib/text/knp.ts'
import { explains } from './helpers/explains.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

describe('parseKnp', () => {
  it('文ごとに、基本句の係り先・素性・表層・内容語の長さ・形態素を読み、ERROR の文と基本句の無い文を除く', async () => {
    await explains('KNP の出力を読む `parseKnp` のテストです。基本句ごとに係り先・素性・表層・内容語までの長さと、形態素の表層・見出し・品詞を読み、`ERROR` を含む文と基本句の存在しない文を返さないことを確認します。')
    const output = [
      '# S-ID:1 KNP:5.0',
      '* 1D <連体修飾>',
      '+ 1D <係:連格>',
      '試す ためす 試す 動詞 2 * 0 子音動詞サ行 5 基本形 2 NIL <内容語>',
      '+ -1D <体言>',
      '依頼 いらい 依頼 名詞 6 サ変名詞 2 * 0 * 0 NIL <内容語>',
      'の の の 助詞 9 接続助詞 3 * 0 * 0 NIL <付属>',
      'EOS',
      '# S-ID:2 KNP:5.0 ERROR:Cannot make mrph',
      'EOS',
      '# S-ID:3 KNP:5.0',
      'EOS',
      '',
    ].join('\n')
    const sentences = stepSync('KNP の出力を読む', () => parseKnp(output))
    stepSync('読んだ文と基本句を比べる', () => {
      expect(sentences).toEqual([{ id: 1, tags: [
        { dep: 1, features: '<係:連格>', surface: '試す', contentLength: 2, morphemes: [
          { surface: '試す', base: '試す', pos: '動詞', line: '試す ためす 試す 動詞 2 * 0 子音動詞サ行 5 基本形 2 NIL <内容語>' },
        ] },
        { dep: -1, features: '<体言>', surface: '依頼の', contentLength: 2, morphemes: [
          { surface: '依頼', base: '依頼', pos: '名詞', line: '依頼 いらい 依頼 名詞 6 サ変名詞 2 * 0 * 0 NIL <内容語>' },
          { surface: 'の', base: 'の', pos: '助詞', line: 'の の の 助詞 9 接続助詞 3 * 0 * 0 NIL <付属>' },
        ] },
      ] }])
    })
  })

  it('入力の文の前に、出力で文を見分ける S-ID の行を付ける', async () => {
    await explains('KNP への入力を作る `knpInput` のテストです。各文の前に、1 から始まる番号の `# S-ID` の行を付けることを確認します。')
    stepSync('入力を作って比べる', () => {
      expect(knpInput(['試す依頼', '直す前'])).toBe('# S-ID:1\n試す依頼\n# S-ID:2\n直す前\n')
    })
  })
})

describe('runKnp', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  async function install(knp: string): Promise<string> {
    const created = await temporaryDirectory()
    directory = created
    await writeIn(created, 'bin/jumanpp', '#!/bin/sh\nsed "s/^/juman:/"\n', 0o755)
    await writeIn(created, 'bin/knp', `#!/bin/sh\n${knp}\n`, 0o755)
    return created
  }

  it('導入先の Juman++ の出力を KNP の -tab に渡し、KNP の出力を返す', async () => {
    await explains('KNP を動かす `runKnp` のテストです。導入先の `jumanpp` の出力が `knp -tab` に渡り、その出力が返ることを確認します。')
    const root = await step('入力を写す Juman++ と KNP を用意する', () => install('echo "$1"; cat'))
    const output = await step('KNP を動かす', () => runKnp(root, ['試す依頼']))
    stepSync('KNP の出力を比べる', () => {
      expect(output).toBe('-tab\njuman:# S-ID:1\njuman:試す依頼\n')
    })
  })

  it('KNP が 0 でない終了コードで終わると、終了コードと標準エラー出力を含むエラーにする', async () => {
    await explains('KNP を動かす `runKnp` のテストです。KNP が失敗した場合に、終了コードと標準エラー出力の内容を含むエラーで終わることを確認します。')
    const root = await step('失敗する KNP を用意する', () => install('cat > /dev/null; echo broken >&2; exit 3'))
    await step('KNP を動かし、エラーを比べる', async () => {
      await expect(runKnp(root, ['試す依頼'])).rejects.toThrow('knp exited with code 3: broken')
    })
  })
})
