/**
@module-tag component
*/
// domain/slidev-project/sync.ts の unit test。fs とテーマの取得は port のテストダブルにする。

import { describe, expect, it, vi } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { ThemeFetchError } from '../../slidev-theme/store-layout.js'
import { SlideCreateRuntimeError } from '../errors.js'
import { runSlideSync } from '../sync.js'
import type { EnsureThemeLinkedPort, SlideSyncDependencies } from '../sync.js'

testFeature('PV-MCP-SLIDE_SYNC')

const PROJECT = '/work/talk'
const THEME = { name: 'slidev-theme-sample', spec: 'git+https://example.com/org/theme.git#v1.0.0', directory: '/store/abc/v1.0.0/package' }

function setup(ensureThemeLinked: EnsureThemeLinkedPort, relink: () => Promise<void> = () => Promise.resolve()): {
  readonly dependencies: SlideSyncDependencies
  readonly linkNodeModules: ReturnType<typeof vi.fn>
} {
  const linkNodeModules = vi.fn(async () => {
    await relink()
    return { nodeModulesTarget: '/runtime/relinked/node_modules', entries: 3 }
  })
  return {
    linkNodeModules,
    dependencies: {
      dependencyRoot: '/runtime/current',
      fs: {
        projectDirectoryExists: () => Promise.resolve({ exists: true, isDirectory: true }),
        doesSlidesMdExist: () => Promise.resolve(true),
        linkNodeModules,
      },
      ensureThemeLinked,
    },
  }
}

describe('runSlideSync', () => {
  it('テーマのリンクの張り直しが完了していた場合は、その結果を使い、リンクをもう一度張らない', async () => {
    await explains('`node_modules` を作成し直す `runSlideSync` のテストです。テーマの取得の処理がリンクを張り直していた場合に、その結果を返し、リンクをもう一度張らないことを確認します。')
    const { dependencies, linkNodeModules } = givenStepSync('リンクを張り直した結果を返す port がある', () => setup(() => Promise.resolve({ theme: THEME, nodeModulesTarget: '/runtime/current/node_modules' })))
    const summary = await whenStep('同期する', async () => await runSlideSync(PROJECT, dependencies))
    thenStepSync('port の結果を返し、リンクを張らない', () => {
      expect(summary).toStrictEqual({ directory: PROJECT, nodeModulesTarget: '/runtime/current/node_modules', theme: THEME })
      expect(linkNodeModules).not.toHaveBeenCalled()
    })
  })

  it('テーマの状態が前回と同じで張り直しが不要だった場合も、リンクを張り直す', async () => {
    await explains('`node_modules` を作成し直す `runSlideSync` のテストです。テーマの状態が前回と同じ場合にも、テーマを指定してリンクを張り直すことを確認します。')
    const { dependencies, linkNodeModules } = givenStepSync('張り直しが不要だった結果を返す port がある', () => setup(() => Promise.resolve({ theme: THEME, nodeModulesTarget: undefined })))
    const summary = await whenStep('同期する', async () => await runSlideSync(PROJECT, dependencies))
    thenStepSync('テーマを指定してリンクを張り直す', () => {
      expect(linkNodeModules).toHaveBeenCalledWith(PROJECT, '/runtime/current', [{ name: THEME.name, directory: THEME.directory }])
      expect(summary.nodeModulesTarget).toBe('/runtime/relinked/node_modules')
    })
  })

  it.for([
    { name: 'テーマの取得の失敗', failure: new ThemeFetchError('接続できません', 'connection') },
    { name: 'テーマ名の不一致', failure: new SlideCreateRuntimeError('名前が一致しません', 'theme-name-mismatch') },
  ])('$name は、原因のエラーのまま返す', async ({ name, failure }) => {
    await explains(`\`runSlideSync\` のエラーのテストです。${name} が発生した場合に、\`symlink-failed\` に変換せず、原因のエラーをそのまま返すことを確認します。`)
    const { dependencies } = givenStepSync(`${name} が発生する port がある`, () => setup(() => Promise.reject(failure)))
    const error = await whenStep('同期し、エラーを受け取る', async () => await rejectionOf(runSlideSync(PROJECT, dependencies)))
    thenStepSync('原因のエラーをそのまま返す', () => {
      expect(error).toBe(failure)
    })
  })

  it('リンクの張り直しで想定外の例外が発生した場合は、理由 symlink-failed のエラーで対処の方法を案内する', async () => {
    await explains('`runSlideSync` のエラーのテストです。リンクの張り直しが `EACCES` で失敗した場合に、理由が `symlink-failed` になり、原因と対処の方法が含まれることを確認します。')
    const { dependencies } = givenStepSync('リンクの張り直しが EACCES で失敗する', () => setup(
      () => Promise.resolve({ theme: THEME, nodeModulesTarget: undefined }),
      () => Promise.reject(new Error('EACCES: permission denied')),
    ))
    const error = await whenStep('同期し、エラーを受け取る', async () => await rejectionOf(runSlideSync(PROJECT, dependencies)))
    thenStepSync('理由が symlink-failed で、原因と対処の方法を含む', () => {
      expect(error).toMatchObject({ reason: 'symlink-failed' })
      expect(error).toHaveProperty('message', expect.stringMatching(/EACCES.*\(fix: make \/work\/talk /))
    })
  })
})
