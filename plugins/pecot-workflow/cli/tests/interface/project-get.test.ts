/* eslint-disable unicorn/no-null -- 読み取りと設定の JSON の null を使う */
// project_get の振る舞いを、ツールをプロセス内で呼んで確かめる。
import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { DEFAULT_HOST, projectConfig } from '../_helpers/command-harness.js'
import type { CommandRun } from '../_helpers/command-harness.js'
import { explains } from '../_helpers/explains.js'
import { CONFIG_NAME, configPathOf, run, tool } from '../_helpers/project-tools.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'

useIsolatedEnvironment()

const NO_ACTIVE = 'error: no active project\n  call project_activate with project: <PROJECT>\n'
const withAggregation = (value?: string): Partial<CommandRun> => ({ config: projectConfig(value === undefined ? {} : { extra: { aggregation_repo: value } }) })

describe('project_get', () => {
  it('値を設定していると、その値を標準出力に出す', async () => {
    await explains('`project_get` の値の出力のテストです。値を設定している場合は、その値を標準出力へ出力することを確認します。')
    const request = givenStepSync('値を設定している場合の入力がある', () => ({ key: 'aggregation_repo' }))
    const result = await whenStep('project_get を呼ぶ', () => run('project_get', request, { config: projectConfig({ extra: { aggregation_repo: 'acme/roadmap' } }) }))
    await thenStep('aggregation_repo の標準出力が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(result.stdout).toBe('acme/roadmap\n')
    })
  })

  it('未設定だと、none を標準出力に出す', async () => {
    await explains('`project_get` の未設定の場合のテストです。値が未設定の場合は、`none` を標準出力へ出力することを確認します。')
    const request = givenStepSync('未設定のキーへの入力がある', () => ({ key: 'aggregation_repo' }))
    const result = await whenStep('project_get を呼ぶ', () => run('project_get', request))
    await thenStep('未設定の標準出力が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(result.stdout).toBe('none\n')
    })
  })

  it('key を省くと、アクティブなプロジェクトと登録したリポジトリの要約を 1 行ずつ出す', async (context) => {
    await verifies(context, 'PW-PROJECT-GET-05')
    await explains('`project_get` の `key` を省略した場合のテストです。プロジェクトの名前と host と番号、`aggregation_repo`、リポジトリごとのブランチを標準出力へ出力することを確認します。')
    const repositories = [{ owner: 'acme', name: 'demo', develop_branch: 'main', release_branch: 'release' }, { owner: 'acme', name: 'mono' }]
    const request = givenStepSync('key を省く場合の入力がある', () => ({}))
    const result = await whenStep('project_get を呼ぶ', () => run('project_get', request, { config: projectConfig({ repositories, extra: { aggregation_repo: 'acme/roadmap' } }) }))
    const empty = await whenStep('project_get を呼ぶ', () => run('project_get', {}, { config: projectConfig({ repositories: [] }) }))
    await thenStep('全体の標準出力が期待どおりになっている', () => {
      expect(result.code).toBe(0)
      expect(result.stdout).toBe(`project: ${CONFIG_NAME} (${DEFAULT_HOST}, acme #1)\naggregation_repo: acme/roadmap\nrepositories:\n- acme/demo (develop: main, release: release)\n- acme/mono\nconfig: ${configPathOf(result)}\n`)
    })
    await thenStep('空のときの標準出力が期待どおりになっている', () => {
      expect(empty.stdout).toBe(`project: ${CONFIG_NAME} (${DEFAULT_HOST}, acme #1)\naggregation_repo: none\nrepositories:\n- none\nconfig: ${configPathOf(empty)}\n`)
    })
  })

  it('アクティブなプロジェクトが存在しないと、終了コード 1 で終わる', async () => {
    await explains('`project_get` のアクティブなプロジェクトが存在しない場合のテストです。アクティブなプロジェクトが存在しない場合は、エラーを出力して終了コード 1 で終わることを確認します。')
    const request = givenStepSync('アクティブなプロジェクトが存在しない場合の入力がある', () => ({ key: 'aggregation_repo' }))
    const result = await whenStep('project_get を呼ぶ', () => run('project_get', request, { config: false }))
    await thenStep('アクティブなプロジェクトが無いときの標準出力と標準エラーが期待どおりになっている', () => {
      expect(result.code).toBe(1)
      expect(result.stdout).toBe('')
      expect(result.stderr).toBe(NO_ACTIVE)
    })
  })

  describe('MCP の data', () => {
    it('値があると key と value を返す', async (context) => {
      await verifies(context, 'PW-PROJECT-GET-01')
      await explains('`project_get` の結果のテストです。値を設定している場合は、結果に `key` と `value` を含めることを確認します。')
      const request = givenStepSync('値がある場合の入力がある', () => ({ key: 'aggregation_repo' }))
      const result = await whenStep('project_get を呼ぶ', () => tool('project_get', request, withAggregation('acme/roadmap')))
      await thenStep('値の structuredContent が期待どおりになっている', () => {
        expect(result.structured).toEqual({ key: 'aggregation_repo', value: 'acme/roadmap' })
      })
    })

    it('値が未設定だと value を返さない', async (context) => {
      await verifies(context, 'PW-PROJECT-GET-02')
      await explains('`project_get` の未設定の場合のテストです。値が未設定の場合は、結果に `value` を含めないことを確認します。')
      const request = givenStepSync('値が未設定のキーへの入力がある', () => ({ key: 'aggregation_repo' }))
      const result = await whenStep('project_get を呼ぶ', () => tool('project_get', request))
      await thenStep('未設定の structuredContent が期待どおりになっている', () => {
        expect(result.structured).toEqual({ key: 'aggregation_repo' })
      })
    })

    it('key を省くと、project と repositories に要約を返す', async (context) => {
      await verifies(context, 'PW-PROJECT-GET-05')
      await explains('`project_get` の `key` を省略した場合の結果のテストです。`project` にプロジェクトの要約を、`repositories` にリポジトリごとのブランチを含めることを確認します。')
      const repositories = [{ owner: 'acme', name: 'demo', develop_branch: 'main' }, { owner: 'acme', name: 'mono', release_branch: 'release' }]
      const request = givenStepSync('key を省く場合の入力がある', () => ({}))
      const result = await whenStep('project_get を呼ぶ', () => tool('project_get', request, { config: projectConfig({ repositories }) }))
      await thenStep('全体の structuredContent が期待どおりになっている', () => {
        expect(result.structured).toEqual({
          project: { name: CONFIG_NAME, host: DEFAULT_HOST, owner: 'acme', number: 1, aggregation_repo: null },
          repositories: [
            { full_name: 'acme/demo', develop_branch: 'main', release_branch: null },
            { full_name: 'acme/mono', develop_branch: null, release_branch: 'release' },
          ],
          configPath: configPathOf(result),
        })
      })
    })

    it('key を省いてアクティブなプロジェクトが存在しないと、kind が no-active-project の失敗を返す', async (context) => {
      await verifies(context, 'PW-PROJECT-GET-03')
      await explains('`project_get` の `key` を省略した場合のテストです。アクティブなプロジェクトが存在しない場合は、`kind` が `no-active-project` の失敗を返すことを確認します。')
      const request = givenStepSync('key を省いてアクティブなプロジェクトが存在しない場合の入力がある', () => ({}))
      const result = await whenStep('project_get を呼ぶ', () => tool('project_get', request, { config: false }))
      await thenStep('no-active-project の失敗が期待どおりになっている', () => {
        expect(result).toMatchObject({ isError: true, structured: { kind: 'no-active-project' } })
      })
    })

    it('アクティブなプロジェクトが存在しないと、kind が no-active-project の失敗を返す', async (context) => {
      await verifies(context, 'PW-PROJECT-GET-03')
      await explains('`project_get` のアクティブなプロジェクトが存在しない場合のテストです。アクティブなプロジェクトが存在しない場合は、`kind` が `no-active-project` の失敗を返すことを確認します。')
      const request = givenStepSync('アクティブなプロジェクトが存在しない場合の入力がある', () => ({ key: 'aggregation_repo' }))
      const result = await whenStep('project_get を呼ぶ', () => tool('project_get', request, { config: false }))
      await thenStep('no-active-project の失敗が期待どおりになっている', () => {
        expect(result).toMatchObject({ isError: true, structured: { kind: 'no-active-project' } })
      })
    })

    it('aggregation_repo でないキーを渡すと、kind が invalid-input の失敗を返す', async (context) => {
      await verifies(context, 'PW-PROJECT-GET-04')
      await explains('`project_get` のキーのテストです。`aggregation_repo` 以外のキーを指定した場合は、`kind` が `invalid-input` の失敗を返すことを確認します。')
      const request = givenStepSync('aggregation_repo でないキーを渡す場合の入力がある', () => ({ key: 'foo' }))
      const result = await whenStep('project_get を呼ぶ', () => tool('project_get', request))
      await thenStep('invalid-input の失敗が期待どおりになっている', () => {
        expect(result).toMatchObject({ isError: true, structured: { kind: 'invalid-input' } })
      })
    })
  })
})
