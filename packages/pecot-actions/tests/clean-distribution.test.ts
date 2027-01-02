/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリの中だけ */
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

import { cleanDistribution } from '../bin/clean-distribution.js'
import { makeTemporaryDirectory, writeTree } from '../../../libs/workflow-core/tests/_helpers/temporary.js'

testFeature('PA-ALL-MAINTENANCE')

describe('cleanDistribution', () => {
  it('直下のディレクトリの dist を消し、node_modules の dist を残す', async () => {
    await explains('build の前に dist を消す `cleanDistribution` のテストです。`packages/pecot-actions/<処理>/dist` を消して、そのパスを返し、`node_modules/dist` と dist の外のファイルを残すことを確認します。')
    const actions = givenStepSync('複数の action の dist と node_modules の dist を持つディレクトリがある', () => {
      const root = makeTemporaryDirectory()
      writeTree(root, {
        'packages/pecot-actions/session-finish/dist/index.mjs': 'export const a = 1\n',
        'packages/pecot-actions/src/session-finish.ts': 'export const a = 1\n',
        'packages/pecot-actions/old-action/dist/index.mjs': 'export const c = 1\n',
        'packages/pecot-actions/node_modules/dist/index.mjs': 'export const e = 1\n',
      })
      return path.join(root, 'packages', 'pecot-actions')
    })
    const removed = whenStepSync('cleanDistribution を呼び出す', () => cleanDistribution(actions))
    thenStepSync('dist を消してそのパスを返し、node_modules の dist と dist の外のファイルを残す', () => {
      expect(removed).toEqual([path.join('old-action', 'dist'), path.join('session-finish', 'dist')])
      expect(existsSync(path.join(actions, 'session-finish', 'dist'))).toBe(false)
      expect(existsSync(path.join(actions, 'old-action', 'dist'))).toBe(false)
      expect(existsSync(path.join(actions, 'node_modules', 'dist', 'index.mjs'))).toBe(true)
      expect(existsSync(path.join(actions, 'src', 'session-finish.ts'))).toBe(true)
    })
  })
})
