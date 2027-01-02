/**
@module-tag component-integration
*/
import { rm } from 'node:fs/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../living-docs/src/vitest/step.ts'
import { knpInput, parseKnp, runKnp, splitLongMorphemes } from '../src/text/knp.ts'
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

testFeature('JA_WRITING-COMMAND-LINT')

describe('parseKnp', () => {
  it('文ごとに、基本句の係り先・素性・表層・内容語の長さ・形態素を読み、ERROR の文と基本句の無い文を除く', async () => {
    await explains('KNP の出力を読む `parseKnp` のテストです。基本句ごとに係り先・素性・表層・内容語までの長さと、形態素の表層・見出し・品詞を読み、`ERROR` を含む文と基本句の存在しない文を返さないことを確認します。')
    const output = givenStepSync('KNP の出力がある', () => [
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
    ].join('\n'))
    const sentences = whenStepSync('KNP の出力を読む', () => parseKnp(output))
    thenStepSync('読んだ文と基本句が期待どおりになる', () => {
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
    const sentences = givenStepSync('2 つの文がある', () => ['試す依頼', '直す前'])
    const input = whenStepSync('KNP への入力を作る', () => knpInput(sentences))
    thenStepSync('入力が期待どおりになる', () => {
      expect(input).toBe('# S-ID:1\n試す依頼\n# S-ID:2\n直す前\n')
    })
  })
})

// Juman++ の未定義語の行。表層・読み・見出しに同じ文字列を記載する
function unknownLine(word: string, rest = '未定義語 15 その他 1 * 0 * 0 "未知語:漢字 品詞推定:名詞"'): string {
  return `${word} ${word} ${word} ${rest}`
}

describe('splitLongMorphemes', () => {
  it('表層が 128 バイトを超える形態素を、128 バイト以下の形態素に分け、品詞以降の欄を引き継ぐ', async () => {
    await explains('KNP に渡す前の Juman++ の出力を直す `splitLongMorphemes` のテストです。漢字 100 字の未定義語と漢数字 50 字の数詞を、128 バイト以下の形態素に分割し、品詞以降の欄が元の行のまま残ることを確認します。')
    const number = '名詞 6 数詞 7 * 0 * 0 "カテゴリ:数量 未知語:数字"'
    const digits = ['一二三四五', '六七八九十'].join('')
    const lines = givenStepSync('漢字 100 字と漢数字 50 字の行がある', () => [unknownLine('漢'.repeat(100)), unknownLine(digits.repeat(5), number), 'EOS'])
    const output = whenStepSync('漢字 100 字と漢数字 50 字の行を分ける', () => splitLongMorphemes(lines.join('\n')))
    thenStepSync('分けた行が期待どおりになる', () => {
      expect(output.split('\n')).toEqual([
        unknownLine('漢'.repeat(42)),
        unknownLine('漢'.repeat(42)),
        unknownLine('漢'.repeat(16)),
        unknownLine(digits.repeat(4) + digits.slice(0, 2), number),
        unknownLine(digits.slice(2), number),
        'EOS',
      ])
    })
  })

  it('2 バイトの文字は 64 字ずつ、4 バイトの文字は 32 字ずつに分け、サロゲートペアの文字を分けない', async () => {
    await explains('KNP に渡す前の Juman++ の出力を直す `splitLongMorphemes` のテストです。文字の UTF-8 のバイト数で区切り、キリル文字を 64 字ずつ、`𠮷` を 32 字ずつに分けることを確認します。今の Juman++ は `𠮷` を 1 字ずつの形態素にするため、組み立てた行で確かめます。')
    const lines = givenStepSync('キリル文字 70 字と 𠮷 40 字の行がある', () => [unknownLine('ж'.repeat(70)), unknownLine('𠮷'.repeat(40))])
    const output = whenStepSync('キリル文字 70 字と 𠮷 40 字の行を分ける', () => splitLongMorphemes(lines.join('\n')))
    thenStepSync('分けた行が期待どおりになる', () => {
      expect(output.split('\n')).toEqual([
        unknownLine('ж'.repeat(64)),
        unknownLine('ж'.repeat(6)),
        unknownLine('𠮷'.repeat(32)),
        unknownLine('𠮷'.repeat(8)),
      ])
    })
  })

  it('128 バイト以下の形態素と S-ID と EOS の行は変えず、128 バイトを超える別の候補の行を除く', async () => {
    await explains('KNP に渡す前の Juman++ の出力を直す `splitLongMorphemes` のテストです。128 バイトちょうどの形態素や `# S-ID` と `EOS` の行が変わらず、128 バイトを超える `@` の行（形態素の別の候補）が除かれることを確認します。')
    const lines = givenStepSync('分ける対象の無い行と別の候補の行がある', () => ['# S-ID:1', unknownLine('ж'.repeat(64)), `@ ${unknownLine('漢'.repeat(50))}`, `@ ${unknownLine('漢')}`, 'EOS', ''])
    const output = whenStepSync('分ける対象の無い行と別の候補の行を渡す', () => splitLongMorphemes(lines.join('\n')))
    thenStepSync('除いた行のほかが変わらない', () => {
      expect(output).toBe(['# S-ID:1', unknownLine('ж'.repeat(64)), `@ ${unknownLine('漢')}`, 'EOS', ''].join('\n'))
    })
  })
})

describe('runKnp', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  async function install(knp: string, jumanpp = 'sed "s/^/juman:/"'): Promise<string> {
    const created = await temporaryDirectory()
    directory = created
    await writeIn(created, 'bin/jumanpp', `#!/bin/sh\n${jumanpp}\n`, 0o755)
    await writeIn(created, 'bin/knp', `#!/bin/sh\n${knp}\n`, 0o755)
    return created
  }

  it('導入先の Juman++ の出力を KNP の -tab に渡し、KNP の出力を返す', async () => {
    await explains('KNP を動かす `runKnp` のテストです。導入先の `jumanpp` の出力が `knp -tab` に渡り、その出力が返ることを確認します。')
    const root = await givenStep('入力を写す Juman++ と KNP がある', () => install('echo "$1"; cat'))
    const output = await whenStep('KNP を動かす', () => runKnp(root, ['試す依頼']))
    thenStepSync('KNP の出力が期待どおりになる', () => {
      expect(output).toBe('-tab\njuman:# S-ID:1\njuman:試す依頼\n')
    })
  })

  it('Juman++ の出力の 128 バイトを超える形態素を分けてから KNP に渡す', async () => {
    await explains('KNP を動かす `runKnp` のテストです。Juman++ が漢字 50 字の形態素を出力した場合に、42 字と 8 字の形態素に分けた行が `knp -tab` に届くことを確認します。')
    const long = unknownLine('漢'.repeat(50))
    const root = await givenStep('長い形態素を出力する Juman++ と、入力を写す KNP がある', () => install('cat', String.raw`cat > /dev/null; printf '%s\nEOS\n' '${long}'`))
    const output = await whenStep('KNP を動かす', () => runKnp(root, ['漢']))
    thenStepSync('KNP に届いた行が期待どおりになる', () => {
      expect(output).toBe([unknownLine('漢'.repeat(42)), unknownLine('漢'.repeat(8)), 'EOS', ''].join('\n'))
    })
  })

  it('KNP が 0 でない終了コードで終わると、終了コードと標準エラー出力を含むエラーにする', async () => {
    await explains('KNP を動かす `runKnp` のテストです。KNP が失敗した場合に、終了コードと標準エラー出力の内容を含むエラーで終わることを確認します。')
    const root = await givenStep('失敗する KNP がある', () => install('cat > /dev/null; echo broken >&2; exit 3'))
    const failure = await whenStep('KNP を動かし、エラーを受け取る', async () => {
      try {
        await runKnp(root, ['試す依頼'])
      }
      catch (error) {
        return error
      }
      return new Error('呼び出しが失敗しませんでした')
    })
    thenStepSync('終了コードと標準エラー出力を含むエラーになる', () => {
      expect(() => {
        throw failure
      }).toThrow('knp exited with code 3: broken')
    })
  })
})
