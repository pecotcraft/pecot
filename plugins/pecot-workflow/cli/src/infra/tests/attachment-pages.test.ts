/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// 一時ブランチに push するファイルの確認と、ページの保存。git とのやり取りは attachment-files.test.ts と attachment-files-git-double.test.ts が見る
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { outcomeOf, replay } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { namedFiles, writePages } from '../attachment-files.js'

testFeature('PW-MCP-PR_ATTACHMENT_CREATE')

describe('namedFiles', () => {
  it.for([
    { name: 'ファイルを 1 つも渡さない', isRender: false, files: [], message: /files is empty/u },
    { name: '存在しないパスを渡す', isRender: false, files: ['missing.png'], message: /not a file/u },
    { name: '描画に .md でないファイルを渡す', isRender: true, files: ['a/shot.png'], message: /only \.md files can be rendered/u },
    { name: '同じ名前のファイルを 2 つ渡す', isRender: false, files: ['a/shot.png', 'b/shot.png'], message: /two files have the same name/u },
    { name: '添付にログのファイルを渡す', isRender: false, files: ['a/note.log'], message: /note\.log is not one of \.png/u },
    { name: '添付に空の画像を渡す', isRender: false, files: ['a/empty.png'], message: /empty\.png is empty/u },
    { name: '添付に 51 件の画像を渡す', isRender: false, files: Array.from({ length: 51 }, () => 'a/shot.png'), message: /at most 50 files/u },
  ])('$name と、理由を示す失敗を投げる', async ({ name, isRender, files, message }) => {
    await explains(`push するファイルの確認のテストです。条件が「${name}」の場合に、理由を示す失敗を投げることを確認します。`)
    const root = givenStepSync('2 つのディレクトリに同じ名前の画像があり、片方にログと空の画像もある', () => {
      const created = makeTemporaryDirectory()
      for (const directory of ['a', 'b']) {
        mkdirSync(path.join(created, directory))
        writeFileSync(path.join(created, directory, 'shot.png'), 'image')
      }
      writeFileSync(path.join(created, 'a', 'note.log'), 'started')
      writeFileSync(path.join(created, 'a', 'empty.png'), '')
      return created
    })
    const naming = whenStepSync('ファイルを、commit に入れる名前と対にする', () => outcomeOf(() => namedFiles(isRender ? 'markdown-render' : 'pr-attach', files.map(file => path.join(root, file)))))
    thenStepSync('理由を示す失敗を投げる', () => {
      expect(() => replay(naming)).toThrow(message)
    })
  })
})

describe('writePages', () => {
  it('描画された HTML を、CSS を含むページとして保存し、保存したパスを返す', async () => {
    await explains('ページの保存のテストです。描画された `note.html` を渡した場合に、保存先に CSS と本文を含む `note.html` を保存し、そのパスを返すことを確認します。')
    const destination = givenStepSync('空の保存先がある', () => path.join(makeTemporaryDirectory(), 'pages'))
    const pages = whenStepSync('ページを保存する', () => writePages(destination, '.upstream { color: red }', [{ name: 'note.html', body: '<h1>note</h1>' }]))
    thenStepSync('保存したパスを返し、ページが CSS と本文を含む', () => {
      expect(pages).toEqual([path.join(destination, 'note.html')])
      const page = readFileSync(path.join(destination, 'note.html'), 'utf8')
      expect(page).toContain('.upstream { color: red }')
      expect(page).toContain('<h1>note</h1>')
    })
  })
})
