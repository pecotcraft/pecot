// 一時ブランチへの push と、描画された HTML の取得・保存を、一時の git リポ（origin は bare リポ）で確かめる。
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { outcomeOf, replay, replayAsync, settledOf } from '../../../../../../libs/interface-spec/src/vitest/outcome.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { openWorkspace } from '../../../tests/_helpers/workspace.js'
import type { Workspace } from '../../../tests/_helpers/workspace.js'
import { fetchRendered, namedFiles, pushOpsBranch, writePages } from '../attachment-files.js'

useIsolatedEnvironment()

const ID = 'abc12345'
const RENDER_BRANCH = `pecot-render/${ID}`
// 改行コードを含むバイト列。text の属性の変換が掛かると、CRLF が LF に変わる
const IMAGE = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x0D, 0x0A])

function temporaryIndexes(workspace: Readonly<Workspace>): readonly string[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時リポの .git を読む
  return readdirSync(path.join(workspace.directory, '.git')).filter(name => name.endsWith('.index') || name.endsWith('.index.lock'))
}

function localReferences(workspace: Readonly<Workspace>): string {
  return workspace.git(['for-each-ref', '--format=%(refname)', 'refs/remotes/origin/pecot-render', 'refs/remotes/origin/pecot-attach', 'refs/pecot-tmp'])
}

// origin に、Markdown と描画された HTML を含む一時ブランチを作成し、先頭の commit を返す
async function renderedBranch(workspace: Readonly<Workspace>, files: Readonly<Record<string, string>>): Promise<string> {
  const entries = Object.entries(files).map(([name, body]): [string, string] => {
    const file = path.join(workspace.root, name)
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの一時ディレクトリに書く
    writeFileSync(file, body)
    return [name, file]
  })
  const pushed = await pushOpsBranch(workspace.directory, 'origin', 'markdown-render', ID, new Map(entries))
  return pushed.sha
}

describe('namedFiles', () => {
  it.for([
    { name: 'ファイルを 1 つも渡さない', isRender: false, files: [], message: /files is empty/u },
    { name: '存在しないパスを渡す', isRender: false, files: ['missing.png'], message: /not a file/u },
    { name: '描画に .md でないファイルを渡す', isRender: true, files: ['a/shot.png'], message: /only \.md files can be rendered/u },
    { name: '同じ名前のファイルを 2 つ渡す', isRender: false, files: ['a/shot.png', 'b/shot.png'], message: /two files have the same name/u },
  ])('$name と、理由を示す失敗を投げる', async ({ name, isRender, files, message }) => {
    await explains(`push するファイルの確認のテストです。条件が「${name}」の場合に、理由を示す失敗を投げることを確認します。`)
    const root = givenStepSync('2 つのディレクトリに、同じ名前の画像がある', () => {
      const opened = openWorkspace()
      for (const directory of ['a', 'b']) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの一時ディレクトリに書く
        mkdirSync(path.join(opened.root, directory))
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの一時ディレクトリに書く
        writeFileSync(path.join(opened.root, directory, 'shot.png'), IMAGE)
      }
      return opened.root
    })
    const naming = whenStepSync('ファイルを、commit に入れる名前と対にする', () => outcomeOf(() => namedFiles(isRender ? 'markdown-render' : 'pr-attach', files.map(file => path.join(root, file)))))
    thenStepSync('理由を示す失敗を投げる', () => {
      expect(() => replay(naming)).toThrow(message)
    })
  })
})

describe('pushOpsBranch', () => {
  it('text の属性が付いた画像も、バイト列を変えずに一時ブランチへ push し、手元に index と remote-tracking のブランチを残さない', async () => {
    await explains('一時ブランチへの push のテストです。`.gitattributes` で text の属性が付いた画像を渡した場合に、origin の blob が元のバイト列と一致することを確認します。手元には、一時の index と remote-tracking のブランチが残りません。')
    const { workspace, image } = givenStepSync('作業ツリーに、text の属性を持つ画像がある', () => {
      const opened = openWorkspace()
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時リポに書く
      writeFileSync(path.join(opened.directory, '.gitattributes'), '*.png text eol=lf\n')
      const file = path.join(opened.directory, 'result.png')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時リポに書く
      writeFileSync(file, IMAGE)
      return { workspace: opened, image: file }
    })
    const pushed = await whenStep('pr-attach の一時ブランチへ push する', async () => await pushOpsBranch(workspace.directory, 'origin', 'pr-attach', ID, new Map([['result.png', image]])))
    thenStepSync('origin の blob が元のバイト列で、手元に index とブランチが残らない', () => {
      expect(pushed.branch).toBe(`pecot-attach/${ID}`)
      expect(workspace.remoteGit(['rev-parse', `refs/heads/${pushed.branch}`]).trim()).toBe(pushed.sha)
      expect(workspace.remoteGit(['cat-file', '-s', `${pushed.sha}:result.png`]).trim()).toBe(String(IMAGE.length))
      expect(temporaryIndexes(workspace)).toEqual([])
      expect(localReferences(workspace)).toBe('')
    })
  })

  it('push が失敗すると、失敗を投げ、一時の index を残さない', async () => {
    await explains('push の失敗のテストです。存在しない remote を渡した場合に、`git push failed` の失敗を投げ、手元に一時の index が残らないことを確認します。')
    const { workspace, note } = givenStepSync('作業ツリーに Markdown がある', () => {
      const opened = openWorkspace()
      const file = path.join(opened.directory, 'note.md')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストが作成した一時リポに書く
      writeFileSync(file, '# note\n')
      return { workspace: opened, note: file }
    })
    const pushing = await whenStep('存在しない remote へ push する', async () => await settledOf(async () => await pushOpsBranch(workspace.directory, 'nowhere', 'markdown-render', ID, new Map([['note.md', note]]))))
    await thenStep('失敗を投げ、一時の index が残らない', async () => {
      await expect(replayAsync(pushing)).rejects.toThrow(/git push failed/u)
      expect(temporaryIndexes(workspace)).toEqual([])
    })
  })
})

describe('fetchRendered', () => {
  it('一時ブランチの HTML を読み、手元に remote-tracking のブランチと取得用の ref を残さない', async () => {
    await explains('描画された HTML の取得のテストです。一時ブランチに `note.md` と `note.html` がある場合に、`note.html` の中身を返すことを確認します。手元には、remote-tracking のブランチと取得用の ref が残りません。')
    const { workspace, sha } = await givenStep('origin の一時ブランチに、Markdown と描画された HTML がある', async () => {
      const opened = openWorkspace()
      return { workspace: opened, sha: await renderedBranch(opened, { 'note.md': '# note\n', 'note.html': '<h1>note</h1>\n' }) }
    })
    const rendered = await whenStep('描画された HTML を取得する', async () => await fetchRendered(workspace.directory, 'origin', RENDER_BRANCH, sha))
    thenStepSync('HTML の中身を返し、手元に ref が残らない', () => {
      expect(rendered).toEqual([{ name: 'note.html', body: '<h1>note</h1>\n' }])
      expect(localReferences(workspace)).toBe('')
    })
  })

  it.for([
    { name: 'ブランチの先頭が、渡した commit と違う', files: { 'note.md': '# note\n', 'note.html': '<h1>note</h1>\n' }, sha: '1111111111111111111111111111111111111111', message: /is not the commit that markdown-render reported/u },
    { name: 'Markdown に対応する HTML が無い', files: { 'note.md': '# note\n' }, sha: undefined, message: /has no rendered HTML for note\.html/u },
  ])('$name と、失敗を投げる', async ({ name, files, sha, message }) => {
    await explains(`描画された HTML の取得の失敗のテストです。条件が「${name}」の場合に、理由を示す失敗を投げることを確認します。`)
    const { workspace, head } = await givenStep('origin に一時ブランチがある', async () => {
      const opened = openWorkspace()
      return { workspace: opened, head: await renderedBranch(opened, files) }
    })
    const fetching = await whenStep('描画された HTML を取得する', async () => await settledOf(async () => await fetchRendered(workspace.directory, 'origin', RENDER_BRANCH, sha ?? head)))
    await thenStep('理由を示す失敗を投げる', async () => {
      await expect(replayAsync(fetching)).rejects.toThrow(message)
    })
  })

  it('一時ブランチが remote に無いと、git fetch の失敗を投げる', async () => {
    await explains('描画された HTML の取得の失敗のテストです。remote に一時ブランチが存在しない場合に、`git fetch failed` で始まる失敗を投げることを確認します。')
    const workspace = givenStepSync('origin に一時ブランチが無い', () => openWorkspace())
    const fetching = await whenStep('描画された HTML を取得する', async () => await settledOf(async () => await fetchRendered(workspace.directory, 'origin', RENDER_BRANCH, '1111111111111111111111111111111111111111')))
    await thenStep('git fetch の失敗を投げる', async () => {
      await expect(replayAsync(fetching)).rejects.toThrow(/git fetch failed/u)
    })
  })
})

describe('writePages', () => {
  it('描画された HTML を、CSS を含むページとして保存し、保存したパスを返す', async () => {
    await explains('ページの保存のテストです。描画された `note.html` を渡した場合に、保存先に CSS と本文を含む `note.html` を保存し、そのパスを返すことを確認します。')
    const destination = givenStepSync('空の保存先がある', () => path.join(openWorkspace().root, 'pages'))
    const pages = whenStepSync('ページを保存する', () => writePages(destination, '.upstream { color: red }', [{ name: 'note.html', body: '<h1>note</h1>' }]))
    thenStepSync('保存したパスを返し、ページが CSS と本文を含む', () => {
      expect(pages).toEqual([path.join(destination, 'note.html')])
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの一時ディレクトリを読む
      const page = readFileSync(path.join(destination, 'note.html'), 'utf8')
      expect(page).toContain('.upstream { color: red }')
      expect(page).toContain('<h1>note</h1>')
    })
  })
})
