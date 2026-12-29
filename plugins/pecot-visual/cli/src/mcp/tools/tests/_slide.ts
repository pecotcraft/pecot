// slide 系のツールのテストが共有する、呼び出し・出力先・Slidev のプロジェクトの準備。
/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の型とテストダブルは可変 */

import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { afterEach } from 'vitest'

import { seedDependencyRoot } from '../../../../tests/_helpers/dependency-probes.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { copyFixtureTheme } from '../../../../tests/_helpers/theme-fixtures.js'
import type { ToolDefinition } from '../../server.js'
import { CALL } from './_call.js'
import { expectDeclaredOutput } from './_output.js'

export const THEME_NAME = 'slidev-theme-pecotv-test-declared'

export async function call(
  tool: ToolDefinition,
  arguments_: Readonly<Record<string, unknown>>,
): Promise<CallToolResult> {
  const result = await tool.handler(arguments_, CALL)
  await expectDeclaredOutput(tool, result)
  return result
}

export interface CapturedStream {
  readonly chunks: string[]
  write: (data: string) => boolean
}

export function makeStream(): CapturedStream {
  const chunks: string[] = []
  return {
    chunks,
    write(data: string): boolean {
      chunks.push(data)
      return true
    },
  }
}

export function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream に narrowing
  return captured as unknown as NodeJS.WritableStream
}

interface SlideWorkspace {
  readonly temporaryRoot: (...segments: readonly string[]) => string
  readonly makePluginRoot: () => string
  readonly makeThemeSpec: () => string
  readonly makeProjectDirectory: (name: string, slidesContent?: string) => string
  readonly makeThemedProjectDirectory: (name: string) => string
}

/**
テストごとの一時ディレクトリと、その中に fixture を作る関数を返す。
*/
export function useSlideWorkspace(): SlideWorkspace {
  const temporaryRoot = useTemporaryDirectory('pecotv-test-slide-')
  afterEach(() => {
    rmSync(temporaryRoot(), { recursive: true, force: true })
  })

  /**
  依存ルートだけを持つ plugin root の fixture を作る。
  eslint は同梱しないので、自動 deck lint は起動前に解決失敗して skipped に畳まれる。
  */
  function makePluginRoot(): string {
    const pluginRoot = temporaryRoot('plugin-root')
    seedDependencyRoot(pluginRoot)
    return pluginRoot
  }

  /**
  fixture テーマ (宣言あり) の写しを作り、`file:` の指定を返す。
  */
  function makeThemeSpec(): string {
    return copyFixtureTheme('with-declaration', temporaryRoot('theme')).spec
  }

  /**
  slides.md だけを持つ Slidev のプロジェクト。sync / convert の対象として最小構成。
  テーマを参照しない形 (theme 無し)。
  */
  function makeProjectDirectory(name: string, slidesContent = '---\ntitle: デモ\n---\n\n# hello\n'): string {
    const directory = temporaryRoot(name)
    mkdirSync(directory, { recursive: true })
    writeFileSync(path.join(directory, 'slides.md'), slidesContent, 'utf8')
    return directory
  }

  /**
  テーマを参照する Slidev のプロジェクト。lint が宣言を読むため、node_modules にテーマ (fixture) を張る。
  */
  function makeThemedProjectDirectory(name: string): string {
    const directory = makeProjectDirectory(name, `---\ntheme: ${THEME_NAME}\ntitle: デモ\n---\n\n# hello\n`)
    writeFileSync(
      path.join(directory, 'package.json'),
      JSON.stringify({ name, dependencies: { [THEME_NAME]: 'file:../theme' } }),
      'utf8',
    )
    const theme = copyFixtureTheme('with-declaration', temporaryRoot(`${name}-theme`))
    mkdirSync(path.join(directory, 'node_modules'), { recursive: true })
    symlinkSync(theme.directory, path.join(directory, 'node_modules', THEME_NAME), 'dir')
    return directory
  }

  return { temporaryRoot, makePluginRoot, makeThemeSpec, makeProjectDirectory, makeThemedProjectDirectory }
}
