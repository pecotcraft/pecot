/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// tests/_helpers/interface-case.ts の準備が動くことを、見本のツールで確かめる。
import { setTimeout as delay } from 'node:timers/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { defineTool } from '../src/commands/registry.js'
import { exitWith } from '../src/commands/tests/support.js'
import { gitCurrentBranch } from '@pecot/workflow-core/infra/git.js'
import { loadActiveConfig } from '@pecot/workflow-core/infra/config-store.js'
import { useIsolatedEnvironment } from '../../../../libs/workflow-core/tests/_helpers/environment.js'
import { enterGitRepository, runInProcess, setUpProject, settleWithFakeDelays, useFakeDelays } from './_helpers/interface-case.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from './_helpers/step.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

useIsolatedEnvironment()

const STARTING_DIRECTORY = process.cwd()

// 設定を読み、git のブランチを出し、3 秒ずつ 2 回待つ見本
const SAMPLE = defineTool({
  name: 'sample',
  title: 'Test tool',
  writes: { destructive: true, idempotent: false },
  description: '準備の確認用',
  input: z.object({}),
  output: z.strictObject({}),
  run: async (_input, io) => {
    const config = loadActiveConfig()
    await delay(3000)
    await delay(3000)
    io.stdout(`${config?.owner ?? '-'} ${gitCurrentBranch() ?? '-'} waited\n`)
    return await exitWith(0)
  },
})

describe('interface-case の準備', () => {
  it('設定・git・タイマーのテストダブルを組み合わせて、ツールをプロセス内で動かせる', async () => {
    await explains('`interface-case.ts`（インタフェースのテストの準備）のテストです。設定・git・タイマーのテストダブルを組み合わせて見本のツールを実行した場合に、設定の owner と git のブランチを含む出力で終了することを確認します。')
    const project = givenStepSync('プロジェクトの設定と状態のファイルがある', () => setUpProject({ files: { '.pecot/state/.pecot-base': '1' } }))
    const repository = givenStepSync('git のリポジトリに移り、タイマーが偽になっている', () => {
      const entered = enterGitRepository()
      useFakeDelays()
      return entered
    })
    const result = await whenStep('見本のツールをプロセス内で動かす', async () => await settleWithFakeDelays(runInProcess('sample', {}, [SAMPLE])))
    thenStepSync('終了コードが 0 で、設定の owner と git のブランチを含む出力になっている', () => {
      expect(result).toEqual({ code: 0, stdout: 'acme main waited\n', stderr: '' })
    })
    thenStepSync('作業ディレクトリが git のリポジトリで、設定のファイルが存在する', () => {
      expect(process.cwd()).toBe(repository)
      expect(existsSync(path.join(project.root, '.pecot/state/.pecot-base'))).toBe(true)
    })
  })

  it('ホスト名と owner から設定のファイル名を作り、CLAUDE_PROJECT_DIR をプロジェクトルートに向ける', async () => {
    await explains('`interface-case.ts` で、ホスト名と owner を指定してプロジェクトの設定を作った場合のテストです。設定のファイル名がホスト名と owner から作られ、`CLAUDE_PROJECT_DIR` がプロジェクトルートを指すことを確認します。')
    const project = givenStepSync('ホスト名 github.com と owner o を指定してプロジェクトの設定がある', () => setUpProject({ host: 'github.com', owner: 'o', repositories: [] }))
    const projectDirectory = whenStepSync('環境変数 CLAUDE_PROJECT_DIR を読む', () => process.env['CLAUDE_PROJECT_DIR'])
    thenStepSync('設定のファイル名がホスト名と owner から作られ、CLAUDE_PROJECT_DIR がプロジェクトルートになっている', () => {
      expect(project.configFile).toBe('github.com_o_board_o.json')
      expect(projectDirectory).toBe(project.root)
    })
  })

  it('前のテストで移った作業ディレクトリとタイマーのテストダブルは、次のテストに持ち越さない', async () => {
    await explains('`interface-case.ts` のテストです。前のテストで作業ディレクトリを移し、タイマーのテストダブルを有効にした場合は、次のテストの開始時に、どちらも元の状態へ戻っていることを確認します。')
    const expectedDirectory = givenStepSync('前のテストが作業ディレクトリを移し、タイマーのテストダブルを有効にした後で、元の作業ディレクトリが分かっている', () => STARTING_DIRECTORY)
    const state = whenStepSync('作業ディレクトリとタイマーのテストダブルの状態を読む', () => ({ cwd: process.cwd(), fakeTimers: vi.isFakeTimers() }))
    thenStepSync('作業ディレクトリが元の場所で、タイマーのテストダブルが無効になっている', () => {
      expect(state.cwd).toBe(expectedDirectory)
      expect(state.fakeTimers).toBe(false)
    })
  })

  it('入力の検証に失敗すると、ZodError をそのまま投げる', async () => {
    await explains('`interface-case.ts` のテストです。共通の `repo` に文字列でない値を渡した場合に、本体を呼ばずに `ZodError` を投げることを確認します。')
    const input = givenStepSync('文字列でない repo の入力がある', () => ({ repo: 1 }))
    const error = await whenStep('ツールをプロセス内で動かす', async () => {
      try {
        await runInProcess('sample', input, [SAMPLE])
      }
      catch (error_: unknown) {
        return error_
      }
      return
    })
    thenStepSync('ZodError が投げられる', () => {
      expect(error).toBeInstanceOf(z.ZodError)
    })
  })
})
