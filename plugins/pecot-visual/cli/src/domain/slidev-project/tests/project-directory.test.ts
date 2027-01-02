/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { ProjectDirectoryError, assertProjectDirectory } from '../project-directory.js'
import type { ProjectDirectoryFs } from '../project-directory.js'

testFeature('PV-MCP-COMMON')

function fakeFs(state: Readonly<{ exists: boolean, isDirectory: boolean, hasSlidesMd: boolean }>): ProjectDirectoryFs {
  return {
    projectDirectoryExists: () => Promise.resolve({ exists: state.exists, isDirectory: state.isDirectory }),
    doesSlidesMdExist: () => Promise.resolve(state.hasSlidesMd),
  }
}

describe('assertProjectDirectory', () => {
  it.for([
    { name: '相対パス', directory: 'relative/p', state: { exists: true, isDirectory: true, hasSlidesMd: true }, reason: 'relative-dir', advice: 'must be an absolute path' },
    { name: '存在しないパス', directory: '/work/none', state: { exists: false, isDirectory: false, hasSlidesMd: false }, reason: 'dir-not-found', advice: 'specify a directory created by slide_create' },
    { name: 'ファイル', directory: '/work/file', state: { exists: true, isDirectory: false, hasSlidesMd: false }, reason: 'not-a-directory', advice: 'specify a directory created by slide_create' },
    { name: 'slides.md の無いディレクトリ', directory: '/work/empty', state: { exists: true, isDirectory: true, hasSlidesMd: false }, reason: 'not-slidev-project', advice: 'specify a Slidev project created by slide_create' },
  ])('$name を指定すると、理由 $reason のエラーで指定の方法を案内する', async ({ name, directory, state, reason, advice }) => {
    await explains(`Slidev のプロジェクトのディレクトリを検証する \`assertProjectDirectory\` のテストです。${name} を指定した場合に、理由が \`${reason}\` のエラーが発生し、指定の方法が含まれることを確認します。`)
    const fs = givenStepSync(`${name} がある`, () => fakeFs(state))
    const error = await whenStep('ディレクトリを検証し、エラーを受け取る', async () => await rejectionOf(assertProjectDirectory(directory, fs)))
    thenStepSync('理由と、指定の方法を含むエラーになる', () => {
      expect(error).toBeInstanceOf(ProjectDirectoryError)
      expect(error).toMatchObject({ reason })
      expect(error).toHaveProperty('message', expect.stringContaining(advice))
    })
  })

  it('絶対パスのディレクトリに slides.md が存在する場合は、エラーなく完了する', async () => {
    await explains('Slidev のプロジェクトのディレクトリを検証する `assertProjectDirectory` のテストです。`slides.md` のあるディレクトリを絶対パスで指定した場合に、エラーが発生しないことを確認します。')
    const fs = givenStepSync('slides.md のあるディレクトリがある', () => fakeFs({ exists: true, isDirectory: true, hasSlidesMd: true }))
    const result = await whenStep('ディレクトリを検証する', async () => {
      await assertProjectDirectory('/work/talk', fs)
      return 'completed'
    })
    thenStepSync('エラーなく完了する', () => {
      expect(result).toBe('completed')
    })
  })
})
