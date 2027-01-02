/**
@module-tag component-integration
*/
// フックが呼ぶ file_brief の応答のテスト。規約を返す振る舞いは、features/pv-mcp-file-brief.feature のシナリオが確かめる。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの組み立てだけ */
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { fileBriefTool } from '../../src/mcp/tools/file-brief.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { RECOVERY_LINE, useFileTool, writeFile, writePage } from '../_helpers/file-tools.js'
import { stubPluginRoot } from '../_helpers/plugin-root-stub.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PV-MCP-FILE_BRIEF')

vi.mock('../../src/infra/_shared/plugin-root.js', async (importOriginal) => {
  const { pluginRootMock } = await import('../_helpers/plugin-root-stub.js')
  return await pluginRootMock(importOriginal)
})

const { workDirectory, shared, callHook } = useFileTool(fileBriefTool)

describe('file_brief', () => {
  it('パスを含む layout を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を通知しない場合のテストです。`layout` に `../plain` のようなパスを書いた場合に、通知を返さないことを確認します。')
    const page = givenStepSync('layout がパスのページが Slidev のプロジェクトに書かれている', () =>
      writePage(shared.project, 'path-layout.md', ['layout: ../plain']))

    const notice = await whenStep('layout がパスのページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('layout がパスのページに通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('Slidev のプロジェクトの README を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を通知しない場合のテストです。Slidev のプロジェクトの `README.md` を渡した場合に、通知を返さないことを確認します。')
    const input = givenStepSync('callHook に渡す入力がある', () => ['file_brief', { file_path: path.join(shared.project, 'README.md') }] satisfies Parameters<typeof callHook>)

    const notice = await whenStep('Slidev のプロジェクトの README を file_brief に渡す', async () => await callHook(...input))

    thenStepSync('README に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('空の file_path を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、入力の検証のテストです。`file_path` に空の文字列を渡した場合に、通知を返さないことを確認します。')
    const input = givenStepSync('callHook に渡す入力がある', () => ['file_brief', { file_path: '' }] satisfies Parameters<typeof callHook>)

    const notice = await whenStep('空の file_path を file_brief に渡す', async () => await callHook(...input))

    thenStepSync('空の file_path の規約に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('参照の yaml を読み込めないと、yaml のパスと理由を返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を取得できない場合のテストです。参照の yaml と同じ名前のディレクトリがあるときに、yaml のパスと読み込みに失敗した理由を通知することを確認します。')
    const yaml = path.join(shared.project, 'references', 'unreadable.yaml')
    const page = givenStepSync('Slidev のプロジェクトに、参照の yaml と同じ名前のディレクトリと、その layout のページがある', () => {
      mkdirSync(yaml, { recursive: true })
      return writePage(shared.project, 'unreadable.md', ['layout: unreadable'])
    })

    const notice = await whenStep('yaml を読み込めない layout のページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知が、見出しと yaml のパスと EISDIR を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: layout conventions not provided: ${page}`)
      expect(notice).toContain(`The reference yaml could not be read (${yaml}): EISDIR`)
    })
  })

  it('参照の yaml がフロー形式だと、書き方の案内を返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、規約を取得できない場合のテストです。参照の yaml の全体が `{ }` のフロー形式で書かれているときに、1 行に 1 つのキーを書く案内を通知することを確認します。')
    const page = givenStepSync('Slidev のプロジェクトに、フロー形式の参照の yaml と、その layout のページが書かれている', () => {
      writeFile(path.join(shared.project, 'references', 'flow.yaml'), '{ layout: flow, best_practices: [項目] }\n')
      return writePage(shared.project, 'flow.md', ['layout: flow'])
    })

    const notice = await whenStep('フロー形式の yaml の layout のページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知が、書き方の案内を含む', () => {
      expect(notice).toContain('write one key per line')
    })
  })

  it('同梱の _shared が無いと、復旧の案内を返す', async () => {
    await explains('フックが呼ぶ `file_brief` の、実行環境が不完全な場合のテストです。ページを解析する同梱のモジュールが無いときに、規約を取得できないことと復旧の案内を通知することを確認します。')
    const page = givenStepSync('_shared を持たない空のプラグインルートに差し替えられ、ページが書かれている', () => {
      stubPluginRoot(workDirectory('empty-root'))
      return writePage(shared.project, 'cover.md', ['layout: plain'])
    })

    const notice = await whenStep('_shared が無い状態でページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知が、見出しと復旧の案内を含む', () => {
      expect(notice?.split('\n', 1)[0]).toBe(`warning: layout conventions not provided: ${page}`)
      expect(notice).toContain(RECOVERY_LINE)
    })
  })

  it.for([
    { name: 'テーマの指定が無いとき', theme: undefined, frontmatter: ['layout: plain'], isNoticed: false },
    { name: 'テーマが none のとき', theme: 'none', frontmatter: ['layout: plain'], isNoticed: false },
    { name: 'テーマをパスで指定したとき', theme: './theme', frontmatter: ['layout: plain'], isNoticed: true },
    { name: 'テーマをパスで指定し、ページに layout が無いとき', theme: './theme', frontmatter: ['heading: 見出し'], isNoticed: false },
  ])('$name、規約を取得できない通知の有無は $isNoticed になる', async ({ theme, frontmatter, isNoticed }) => {
    await explains('フックが呼ぶ `file_brief` の、テーマを使用できない場合のテストです。テーマの指定が無いページと `layout` の無いページでは通知を返さず、使用できない指定のときだけ理由を通知することを確認します。')
    const page = givenStepSync('slides.md のテーマの指定だけが異なる Slidev のプロジェクトに、ページが書かれている', () => {
      const project = workDirectory('theme-field', String(Math.random()).slice(2))
      writeFile(path.join(project, 'slides.md'), ['---', ...(theme === undefined ? [] : [`theme: ${theme}`]), 'title: 資料', '---', ''].join('\n'))
      return writePage(project, 'cover.md', frontmatter)
    })

    const notice = await whenStep('ページを file_brief に渡す', () => callHook('file_brief', { file_path: page }))

    thenStepSync('通知の有無が、期待した値と一致する', () => {
      expect({ isNoticed: notice !== undefined, hasReason: notice?.includes('(reason: theme-none)') ?? false }).toEqual({ isNoticed, hasReason: isNoticed })
    })
  })
})
