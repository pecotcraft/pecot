/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { attachNameProblem, attachSizeProblem, referencedFiles } from '../attachments.js'

testFeature('PW-MCP-PR_ATTACHMENT_CREATE')

const MEGABYTE = 1024 * 1024
// 文の規則が文字列の感嘆符を止めるため、画像の記法の先頭の文字を符号位置で書く
const MARK = String.fromCodePoint(0x21)

describe('referencedFiles', () => {
  it.for([
    ['画像の記法', `${MARK}[画面](./a.png)`],
    ['リンクの記法', '[画面](./a.png)'],
    ['`./` の無い宛先', `${MARK}[画面](a.png)`],
    ['% エンコードした宛先', `${MARK}[画面](./%61.png)`],
    ['バックスラッシュでエスケープした宛先', String.raw`${MARK}[画面](./a\.png)`],
    ['山括弧で囲んだ宛先', `${MARK}[画面](<./a.png>)`],
    ['題のある宛先', `${MARK}[画面](./a.png "題")`],
    ['リンクの中の画像', `[${MARK}[画面](./a.png)](https://example.com)`],
    ['表の中の画像', `| 前 |\n|---|\n| ${MARK}[画面](./a.png) |`],
    ['使われている参照の定義', `${MARK}[画面][shot]\n\n[shot]: ./a.png`],
  ])('%s がファイルを指していると、そのファイルの名前を返す', async ([label = '', body = '']) => {
    await explains(`本文の参照を探す \`referencedFiles\` のテストです。${label}が \`a.png\` を指す場合に、\`a.png\` だけを返すことを確認します。`)
    const names = givenStepSync('本文が、2 つの画像のうち a.png だけを指している', () => ['a.png', 'b.png'])
    const referenced = whenStepSync('本文から、画像の参照を探す', () => referencedFiles(body, names))
    thenStepSync('a.png だけを返す', () => {
      expect(referenced).toEqual(['a.png'])
    })
  })

  it.for([
    ['コードブロック', `\`\`\`markdown\n${MARK}[画面](./a.png)\n\`\`\``],
    ['コードスパン', `\`${MARK}[画面](./a.png)\``],
    ['img 要素', '<img src="./a.png">'],
    ['HTML コメント', `<!-- ${MARK}[画面](./a.png) -->`],
    ['使われていない参照の定義', '[shot]: ./a.png'],
    ['名前だけの文', './a.png'],
    ['ほかのディレクトリの同じ名前', `${MARK}[画面](./images/a.png)`],
    ['リモートの URL', `${MARK}[画面](https://example.com/a.png)`],
    ['壊れた % エンコード', `${MARK}[画面](./%E3a.png)`],
    ['空の本文', ''],
  ])('本文に %s だけがあると、参照の無い本文として空の配列を返す', async ([label = '', body = '']) => {
    await explains(`本文の参照を探す \`referencedFiles\` のテストです。本文に${label}だけがある場合に、\`gh pr edit --attach\` と同じく参照に数えないことを確認します。`)
    const names = givenStepSync('a.png を添付する', () => ['a.png'])
    const referenced = whenStepSync('本文から、画像の参照を探す', () => referencedFiles(body, names))
    thenStepSync('空の配列を返す', () => {
      expect(referenced).toEqual([])
    })
  })
})

describe('添付できない理由', () => {
  it('拡張子が大文字の画像では、添付できない理由を返さない', async () => {
    await explains('ファイルの名前を確認する `attachNameProblem` のテストです。拡張子が大文字の場合に、小文字の拡張子と同じく添付できることを確認します。')
    const name = givenStepSync('拡張子が大文字の画像がある', () => 'A.PNG')
    const problem = whenStepSync('名前を確認する', () => attachNameProblem(name))
    thenStepSync('理由を返さない', () => {
      expect(problem).toBeUndefined()
    })
  })

  it.for([
    { name: 'a.png', bytes: 0, expected: 'a.png is empty' },
    { name: 'a.png', bytes: 10 * MEGABYTE, expected: undefined },
    { name: 'a.png', bytes: 10 * MEGABYTE + 1, expected: 'a.png is larger than 10 MB, the limit for images' },
    { name: 'a.mp4', bytes: 100 * MEGABYTE, expected: undefined },
    { name: 'a.mp4', bytes: 100 * MEGABYTE + 1, expected: 'a.mp4 is larger than 100 MB, the limit for videos' },
  ])('$name の大きさが $bytes バイトのとき、理由として $expected を返す', async ({ name, bytes, expected }) => {
    await explains('ファイルの大きさを確認する `attachSizeProblem` のテストです。画像は 10 MB、動画は 100 MB までを添付でき、上限を超える場合と空の場合に理由を返すことを確認します。')
    const size = givenStepSync('ファイルの大きさが決まっている', () => bytes)
    const problem = whenStepSync('大きさを確認する', () => attachSizeProblem(name, size))
    thenStepSync('大きさに合う結果を返す', () => {
      expect(problem).toBe(expected)
    })
  })
})
