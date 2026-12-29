// project_list の振る舞いを、ツールをプロセス内で呼んで確かめる。
import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { DEFAULT_HOST, projectConfig } from '../_helpers/command-harness.js'
import { explains } from '../_helpers/explains.js'
import { CONFIG_NAME, PROJECTS_DIRECTORY, run, tool } from '../_helpers/project-tools.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

useIsolatedEnvironment()

const OTHER_NAME = `${DEFAULT_HOST}_acme_other_acme`
const otherFile = { [`${PROJECTS_DIRECTORY}/${OTHER_NAME}.json`]: `${JSON.stringify(projectConfig(), undefined, 2)}\n` }

describe('project_list', () => {
  const other = { [`${PROJECTS_DIRECTORY}/${DEFAULT_HOST}_acme_other_acme.json`]: `${JSON.stringify(projectConfig(), undefined, 2)}\n` }

  it('設定ファイルがあると、ファイル名の順に 1 行ずつ出す', async () => {
    await explains('`project_list` の出力のテストです。設定ファイルが存在する場合は、ファイル名の順に 1 行ずつ標準出力へ出力することを確認します。')
    const request = givenStepSync('設定ファイルがある場合の入力がある', () => ({}))
    const result = await whenStep('project_list を呼ぶ', () => run('project_list', request, { files: other }))
    await thenStep('一覧の出力が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(result.stdout).toBe(`=== Projects ===\n  ${DEFAULT_HOST}_acme_1 [ACTIVE]\n  ${DEFAULT_HOST}_acme_other_acme\n`)
      expect(result.stderr).toBe('')
    })
  })

  it('アクティブなプロジェクトの設定ファイルの行の末尾に、[ACTIVE] を付ける', async () => {
    await explains('`project_list` のアクティブなプロジェクトの表示のテストです。アクティブなプロジェクトの設定ファイルの行の末尾にだけ、`[ACTIVE]` を付けることを確認します。')
    const request = givenStepSync('project_list への入力がある', () => ({}))
    const result = await whenStep('project_list を呼ぶ', () => run('project_list', request, { files: other }))
    const lines = result.stdout.split('\n')
    await thenStep('アクティブの印が期待どおりになっている', () => {
      expect(lines.filter(line => line.endsWith('[ACTIVE]'))).toEqual([`  ${DEFAULT_HOST}_acme_1 [ACTIVE]`])
    })
  })

  it('設定ファイルが 1 つも存在しないと、none の行を出す', async () => {
    await explains('`project_list` の設定ファイルが存在しない場合のテストです。設定ファイルが 1 つも存在しない場合は、`none` の行を出力して終了コード 0 で終わることを確認します。')
    const request = givenStepSync('設定ファイルが 1 つも存在しない場合の入力がある', () => ({}))
    const result = await whenStep('project_list を呼ぶ', () => run('project_list', request, { config: false }))
    await thenStep('設定が無いときの出力が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(result.stdout).toBe('=== Projects ===\n  none\n')
    })
  })

  describe('MCP の data', () => {
    it('設定ファイルがあると、ファイル名の順で projects に並べ、アクティブな設定の active を true にする', async (context) => {
      await verifies(context, 'PW-PROJECT-LIST-01')
      await verifies(context, 'PW-PROJECT-LIST-02')
      await explains('`project_list` の MCP の結果のテストです。設定ファイルが存在する場合は、ファイル名の順に `projects` へ並べ、アクティブな設定の `active` を `true` にすることを確認します。')
      const request = givenStepSync('設定ファイルがある場合の入力がある', () => ({}))
      const result = await whenStep('project_list を呼ぶ', () => tool('project_list', request, { files: otherFile }))
      await thenStep('structuredContent の projects が期待どおりになっている', () => {
        expect(result.structured).toEqual({ projects: [{ name: CONFIG_NAME, active: true, owner: 'acme', project_number: 1 }, { name: OTHER_NAME, active: false, owner: 'acme', project_number: 1 }] })
      })
    })

    it('設定が 1 つも存在しないと projects を空の配列で返す', async (context) => {
      await verifies(context, 'PW-PROJECT-LIST-03')
      await explains('`project_list` の MCP の結果のテストです。設定ファイルが 1 つも存在しない場合は、`projects` を空の配列で返すことを確認します。')
      const request = givenStepSync('設定が 1 つも存在しない場合の入力がある', () => ({}))
      const result = await whenStep('project_list を呼ぶ', () => tool('project_list', request, { config: false }))
      await thenStep('空の projects が期待どおりになっている', () => {
        expect(result.structured).toEqual({ projects: [] })
      })
    })
  })
})
