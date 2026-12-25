// 取り消し済みの呼び出しで、各ツールがファイルを作成しないことのコンポーネント統合テスト。
// 順番を待つ間の取り消しは features/pecot-visual-reliability.feature が確かめる。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { drawioExportDefaultDependencies } from '../../../commands/drawio/export.js'
import { slideCreateDefaultDependencies } from '../../../commands/slidev-project/create.js'
import { slideSyncDefaultDependencies } from '../../../commands/slidev-project/sync.js'
import { seedDependencyRoot } from '../../../../tests/_helpers/dependency-probes.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { buildPng } from '../../../../tests/_helpers/image-fixture.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { copyFixtureTheme } from '../../../../tests/_helpers/theme-fixtures.js'
import type { ToolCallContext } from '../../server.js'
import { chromiumDefaultDependencies } from '../_shared.js'
import { drawioCreateTool, handleDrawioExport } from '../drawio.js'
import { evidenceCreateTool } from '../evidence.js'
import { slidePageTool } from '../slide-page.js'
import { slideCreateTool, slideSyncTool } from '../slide.js'

const MINIMAL = path.resolve(import.meta.dirname, '../../../../tests/fixtures/drawio/minimal.drawio')
const THEME_NAME = 'slidev-theme-pecotv-test-declared'

const CANCELLED: ToolCallContext = { signal: AbortSignal.abort() }

const workDirectory = useTemporaryDirectory('pecotv-test-cancel-')
vi.mock('playwright', async () => {
  const { launchablePlaywright } = await import('../../../../tests/_helpers/fake-playwright.js')
  return launchablePlaywright()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(workDirectory(), { recursive: true, force: true })
})

function makePluginRoot(): string {
  const pluginRoot = workDirectory('plugin-root')
  seedDependencyRoot(pluginRoot)
  return pluginRoot
}

function makeProject(): string {
  const project = workDirectory('talk')
  mkdirSync(path.join(project, 'pages'), { recursive: true })
  mkdirSync(path.join(project, 'node_modules'))
  writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${THEME_NAME}\n---\n`)
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'talk', dependencies: { [THEME_NAME]: 'file:../theme' } }))
  symlinkSync(copyFixtureTheme('with-declaration', workDirectory('theme')).directory, path.join(project, 'node_modules', THEME_NAME), 'dir')
  return project
}

interface CancelCase {
  readonly name: string
  /**
  入力を用意し、作成されてはならないファイルと、取り消し済みの呼び出しを返す。
  */
  readonly prepare: () => { readonly output: string, readonly call: () => Promise<CallToolResult> }
}

const CASES: readonly CancelCase[] = [
  {
    name: 'drawio_create',
    prepare: () => {
      const output = workDirectory('flow.drawio.html')
      return { output, call: async () => await drawioCreateTool.handler({ input_path: MINIMAL, out_path: output, png: false }, CANCELLED) }
    },
  },
  {
    name: 'drawio_export',
    prepare: () => {
      const output = workDirectory('flow.svg')
      return {
        output,
        call: async () => await handleDrawioExport({ input_path: MINIMAL, out_path: output, pdf: false }, CANCELLED, undefined, {
          chromium: chromiumDefaultDependencies(),
          export: {
            ...drawioExportDefaultDependencies(),
            exportSvg: () => Promise.resolve('<svg xmlns="http://www.w3.org/2000/svg"/>'),
          },
        }),
      }
    },
  },
  {
    name: 'evidence_create',
    prepare: () => {
      const imagePath = workDirectory('01-login.png')
      const input = workDirectory('spec.json')
      const output = workDirectory('login.xlsx')
      writeFileSync(imagePath, buildPng(40, 30))
      writeFileSync(input, JSON.stringify({ title: 'ログイン', createdDate: '2026-12-24', items: [{ imagePath, caption: 'ログイン画面' }] }))
      return { output, call: async () => await evidenceCreateTool.handler({ input_path: input, out_path: output }, CANCELLED) }
    },
  },
  {
    name: 'slide_create',
    prepare: () => {
      const output = workDirectory('new-talk')
      const { spec } = copyFixtureTheme('with-declaration', workDirectory('theme'))
      const tool = slideCreateTool(() => ({
        ...slideCreateDefaultDependencies(),
        pluginRoot: makePluginRoot(),
        themeStoreRoot: () => workDirectory('store'),
      }))
      return { output, call: async () => await tool.handler({ project_dir: output, theme: spec }, CANCELLED) }
    },
  },
  {
    name: 'slide_page',
    prepare: () => {
      const project = makeProject()
      return {
        output: path.join(project, 'pages', 'strategy.md'),
        call: async () => await slidePageTool().handler({ layout: 'plain', dir: project, file: 'strategy' }, CANCELLED),
      }
    },
  },
]

describe('取り消し済みの呼び出し', () => {
  it.for(CASES)('$name の呼び出しが取り消されていると、ファイルを作成しない', async ({ name, prepare }) => {
    await explains(`\`${name}\` の呼び出しの取り消しのテストです。取り消し済みの呼び出しを処理した場合に、結果のファイルを作成しないことを確認します。`)
    const { output, call } = givenStepSync('有効な入力と、まだ存在しない出力先がある', prepare)

    const result = await whenStep('取り消し済みの呼び出しとしてツールを実行する', call)

    thenStepSync('取り消しのエラーになり、出力先にファイルが存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('abort')
      expect(existsSync(output)).toBe(false)
    })
  })

  it('slide_sync の呼び出しが取り消されていると、テーマの取得を中断する', async () => {
    await explains('`slide_sync` の呼び出しの取り消しのテストです。取り消し済みの呼び出しで git のテーマを取得する場合に、取得を中断し、Slidev のプロジェクトに `node_modules` を作成しないことを確認します。')
    const { project, tool } = givenStepSync('git のテーマを参照する Slidev のプロジェクトがある', () => {
      const project = workDirectory('talk')
      mkdirSync(project, { recursive: true })
      writeFileSync(path.join(project, 'slides.md'), '---\ntheme: slidev-theme-demo\n---\n')
      writeFileSync(path.join(project, 'package.json'), JSON.stringify({
        dependencies: { 'slidev-theme-demo': 'git+https://127.0.0.1:1/x/y.git#v1.0.0' },
      }))
      const tool = slideSyncTool(() => ({
        ...slideSyncDefaultDependencies(),
        pluginRoot: makePluginRoot(),
        themeStoreRoot: () => workDirectory('store'),
      }))
      return { project, tool }
    })

    const result = await whenStep('取り消し済みの呼び出しとして slide_sync を実行する', async () =>
      await tool.handler({ dir: project }, CANCELLED))

    thenStepSync('git を起動しないままエラーを返し、node_modules が存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('cannot start git')
      expect(existsSync(path.join(project, 'node_modules'))).toBe(false)
    })
  })
})
