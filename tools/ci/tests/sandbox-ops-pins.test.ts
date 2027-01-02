/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリの中だけ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../living-docs/src/vitest/explains.ts'
import { testFeature } from '../../living-docs/src/vitest/test-feature.ts'
import { givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.ts'

import { syncFilePins } from '../bin/sync-template-pins.ts'
import { makeTemporaryDirectory, writeTree } from '../../../libs/workflow-core/tests/_helpers/temporary.ts'

testFeature('CI-COMMAND-SYNC_TEMPLATE_PINS')

describe('syncFilePins', () => {
  it('写しの元のワークフローが 2 つあると、それぞれにある action のバージョンを反映する', async () => {
    await explains('テスト環境の `sandbox-ops.yml` に action のバージョンを書き写す処理のテストです。action ごとに写しの元のワークフローが違う場合に、どちらのバージョンも反映することを確認します。')
    const root = givenStepSync('checkout とトークンの action が、別々のワークフローで更新されている', () => {
      const directory = makeTemporaryDirectory()
      writeTree(directory, {
        'system-integration.yml': '        uses: actions/create-github-app-token@bbb # v3.5.0\n',
        'ci.yml': '        uses: actions/checkout@aaa # v7.0.2\n',
        'sandbox-ops.yml': '        uses: actions/checkout@old # v7.0.1\n        uses: actions/create-github-app-token@old # v3.4.0\n',
      })
      return directory
    })
    const file = path.join(root, 'sandbox-ops.yml')
    const changed = whenStepSync('バージョンを書き写す', () => syncFilePins(file, ['system-integration.yml', 'ci.yml'].map(name => path.join(root, name))))
    thenStepSync('2 つの action のバージョンが、写しの元と同じになる', () => {
      expect(changed).toEqual([file])
      expect(readFileSync(file, 'utf8')).toBe('        uses: actions/checkout@aaa # v7.0.2\n        uses: actions/create-github-app-token@bbb # v3.5.0\n')
    })
  })
})
