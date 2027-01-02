/**
@module-tag component-integration
*/
// フックが呼ぶ file_validate の応答のテスト。validator は実物を動かし、時間切れだけ spawnPromise で作る。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの組み立てだけ */
import { readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import type * as Process from '../../src/infra/_shared/process.js'
import { fileValidateTool } from '../../src/mcp/tools/file-validate.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { RECOVERY_LINE, THEME_PACKAGE, referencesDirectory, useFileTool, writeFile } from '../_helpers/file-tools.js'
import { stubPluginRoot } from '../_helpers/plugin-root-stub.js'
import { createProjectDirectory } from '../_helpers/project-directory.js'
import { interceptSpawn, restoreSpawnAfterEach, spawnResult, TIMED_OUT } from '../_helpers/spawn-intercept.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PV-MCP-FILE_VALIDATE')

vi.mock('../../src/infra/_shared/plugin-root.js', async (importOriginal) => {
  const { pluginRootMock } = await import('../_helpers/plugin-root-stub.js')
  return await pluginRootMock(importOriginal)
})

vi.mock('../../src/infra/_shared/process.js', async (importOriginal) => {
  const actual = await importOriginal<typeof Process>()
  return { ...actual, spawnPromise: vi.fn(actual.spawnPromise) }
})

const { workDirectory, shared, callHook } = useFileTool(fileValidateTool)
restoreSpawnAfterEach()

describe('file_validate', () => {
  it('category の無い yaml には、語彙の元と slide_sync の案内を添える', async () => {
    await explains('フックが呼ぶ `file_validate` の、`category` が存在しない yaml のテストです。必須の項目が不足している違反とともに、`layout_categories` の参照元と `slide_sync` の案内を通知することを確認します。')
    const noCategory = await givenStep('category を外す yaml を持つ Slidev のプロジェクトがある', () => createProjectDirectory(workDirectory('no-category'), 'talk'))
    const yaml = path.join(referencesDirectory(noCategory), 'plain.yaml')
    givenStepSync('plain.yaml から category の行が取り除かれている', () => {
      writeFile(yaml, readFileSync(yaml, 'utf8').split('\n').filter(line => !line.startsWith('category:')).join('\n'))
    })

    const notice = await whenStep('category の無い yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('通知が必須の項目の不足と語彙の参照元と slide_sync の案内を含む', () => {
      expect(notice).toContain('required property \'category\'')
      expect(notice).toContain('layout_categories')
      expect(notice).toContain('relinking node_modules with slide_sync refreshes')
    })
  })

  it.for([
    { name: '_template.yaml', file: 'node_modules/slidev-theme-pecotv-test-declared/references/_template.yaml' },
    { name: 'yaml でないファイル', file: 'node_modules/slidev-theme-pecotv-test-declared/references/notes.md' },
  ])('$name を渡すと、検証せずに空のオブジェクトを返す', async ({ file }) => {
    await explains('フックが呼ぶ `file_validate` の、検証の対象外のファイルのテストです。`_template.yaml` と、yaml でないファイルを渡した場合に、検証せず、通知を返さないことを確認します。')
    const target = givenStepSync('検証の対象外のファイルが Slidev のプロジェクトに書かれている', () =>
      writeFile(path.join(shared.project, file), '- title: x\n'))

    const notice = await whenStep('検証の対象外のファイルを file_validate に渡す', () => callHook('file_validate', { file_path: target }))

    thenStepSync('対象外のファイルに通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('テーマが node_modules に張られていなくても、名前に ref を含まないディレクトリの yaml では、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、テーマが未リンクの場合のテストです。参照の yaml と無関係な `public/` の yaml を渡した場合に、通知を返さないことを確認します。')
    const unlinked = await givenStep('テーマのリンクを外す Slidev のプロジェクトがある', () => createProjectDirectory(workDirectory('validate-unlinked'), 'talk'))
    const yaml = givenStepSync('テーマのリンクが外れ、public/ に yaml が書かれている', () => {
      rmSync(path.join(unlinked, 'node_modules', THEME_PACKAGE), { force: true })
      return writeFile(path.join(unlinked, 'public', 'data.yaml'), '- title: x\n')
    })

    const notice = await whenStep('public/ の yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('参照の yaml でないファイルに通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })

  it('validator が無いと、検証しなかったことと 復旧の案内を返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、実行環境が不完全な場合のテストです。検証用のスクリプトが存在しないときに、検証しなかったことと 復旧の案内を通知することを確認します。')
    const yaml = path.join(referencesDirectory(shared.project), 'plain.yaml')
    givenStepSync('検証用のスクリプトを持たない空のプラグインルートに差し替えられている', () => {
      stubPluginRoot(workDirectory('empty-root'))
    })

    const notice = await whenStep('検証環境が不完全なまま yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('通知が不足の一覧と 復旧の案内を含む', () => {
      expect(notice).toContain('The validation environment is incomplete (missing: assets/slidev/scripts/eslint/validate-references/dist/index.js')
      expect(notice).toContain(RECOVERY_LINE)
    })
  })

  it('validator が時間切れになると、30 秒を超えたことを返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、時間切れのテストです。検証が時間切れとなった場合に、30 秒を超えたことを通知することを確認します。')
    const yaml = path.join(referencesDirectory(shared.project), 'plain.yaml')
    givenStepSync('validator の起動が時間切れの結果に差し替えられている', () => {
      interceptSpawn('index.js', () => Promise.resolve(spawnResult(TIMED_OUT)))
    })

    const notice = await whenStep('validator が時間切れになる状態で yaml を file_validate に渡す', () => callHook('file_validate', { file_path: yaml }))

    thenStepSync('通知が 30 秒を超えた旨の行を含む', () => {
      expect(notice?.split('\n')).toContain('  The validator timed out (over 30 seconds).')
    })
  })

  it('空の file_path を渡すと、空のオブジェクトを返す', async () => {
    await explains('フックが呼ぶ `file_validate` の、入力の検証のテストです。`file_path` に空の文字列を渡した場合に、通知を返さないことを確認します。')

    const input = givenStepSync('callHook に渡す入力がある', () => ['file_validate', { file_path: '' }] satisfies Parameters<typeof callHook>)
    const notice = await whenStep('空の file_path を file_validate に渡す', async () => await callHook(...input))

    thenStepSync('空の file_path の検証に通知が無い', () => {
      expect(notice).toBeUndefined()
    })
  })
})
