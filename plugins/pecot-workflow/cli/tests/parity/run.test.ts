import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'
import { collectFiles } from './run.js'
import { parseScenario } from './scenario.js'
import { createSandbox, destroySandbox } from './setup.js'

describe('collectFiles', () => {
  it('作業リポジトリの .pecot と、データ置き場の venv・runtime のほかを集める', async () => {
    await explains('シナリオの実行結果に含めるファイルのテストです。作業リポジトリの `.pecot` の中身と、データ置き場のうち `venv`・`runtime` を除いた中身が集められ、コミットしたファイルは含まれないことを確認します。')
    const scenario = parseScenario('pr-show-ok', `id: pr-show-ok
tool: pr_show
setup:
  repo:
    commits:
      - message: add files
        files: { a.txt: A }
    files: { .pecot/x: X, .pecot/link: { symlink: x } }
  data: { config/hosts.json: H, venv/a: V, runtime/b: R }
`)
    const sandbox = stepSync('サンドボックスを作る', () => createSandbox(scenario))
    try {
      const files = stepSync('ファイルを集める', () => collectFiles(sandbox.repositoryDirectory, sandbox.dataDirectory, []))
      stepSync('集めたファイルを比べる', () => {
        expect(files).toEqual({
          '.pecot/link': { symlink: 'x' },
          '.pecot/x': 'X',
          'data/config/hosts.json': 'H',
        })
      })
    }
    finally {
      destroySandbox(sandbox)
    }
  })
})
