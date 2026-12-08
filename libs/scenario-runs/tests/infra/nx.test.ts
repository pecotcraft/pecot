import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { buildTargetInputs, commandProjects } from '../../src/infra/nx.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const REPOSITORY_ROOT = path.resolve(import.meta.dirname, '../../../..')

describe('buildTargetInputs', () => {
  it('build-cli の入力に、同梱するライブラリのファイルを含める', async () => {
    await explains('nx の build の入力の読み取りのテストです。このリポの pecot-workflow の場合に、`build-cli` の入力として、同梱する `libs/workflow-core` の下のファイルを含むファイルの一覧を返すことを確認します。')
    const project = givenStepSync('build-cli を持つ pecot-workflow がある', () => 'pecot-workflow')
    const files = whenStepSync('build の入力を問い合わせる', () => buildTargetInputs(REPOSITORY_ROOT, project))
    thenStepSync('自分のファイルと同梱するライブラリのファイルを含む', () => {
      expect(files).toEqual(expect.arrayContaining(['plugins/pecot-workflow/cli/package.json', 'libs/workflow-core/package.json']))
    })
  })

  it('build-cli の無い project は build の入力を返し、どちらも無い project は何も返さない', async () => {
    await explains('nx の build の入力の読み取りのテストです。`build-cli` が無く `build` を持つ project の場合に `build` の入力を返し、どちらも持たない project の場合に何も返さないことを確認します。')
    const projects = givenStepSync('build だけを持つ workflow-core と、どちらも持たない pecot-coordinator がある', () => ['workflow-core', 'pecot-coordinator'])
    const files = whenStepSync('build の入力を問い合わせる', () => projects.map(project => buildTargetInputs(REPOSITORY_ROOT, project)))
    thenStepSync('build の入力と、何も無いことを返す', () => {
      expect(files[0]).toEqual(expect.arrayContaining(['libs/workflow-core/package.json']))
      expect(files[1]).toBeUndefined()
    })
  })
})

describe('commandProjects', () => {
  it('workspace の package の bin のコマンドを、package を持つ nx project に結び付ける', async () => {
    await explains('bin のコマンドの引き当てのテストです。このリポの workspace の場合に、`package.json` の `bin` で宣言したコマンドの名前から、その package を持つ nx project とディレクトリを返すことを確認します。')
    const root = givenStepSync('このリポの workspace がある', () => REPOSITORY_ROOT)
    const projects = whenStepSync('bin のコマンドを引き当てる', () => commandProjects(root))
    thenStepSync('MCP サーバとライブラリのコマンドを nx project に結び付ける', () => {
      expect(projects.get('pecot-workflow-mcp')).toEqual({ project: 'pecot-workflow', root: 'plugins/pecot-workflow' })
      expect(projects.get('pecot-text-lint')).toEqual({ project: 'text-rules', root: 'libs/text-rules' })
      expect(projects.get('scenario-runs')).toEqual({ project: 'scenario-runs', root: 'libs/scenario-runs' })
    })
  })
})
