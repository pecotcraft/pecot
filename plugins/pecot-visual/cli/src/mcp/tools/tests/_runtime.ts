// 実行時依存のインストールのテストダブルと、インストールできないときの結果の確かめ。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の型とテストダブルは可変 */
import type { CallToolResult } from '@modelcontextprotocol/server'
import { expect, vi, type Mock } from 'vitest'

import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import type { RuntimeDependencies } from '../_shared.js'
import { spawnResult } from './_spawn-result.js'

export const RUNTIME_ROOT = '/fake/pecotv-runtime'

export const NPM_FAILURE = spawnResult({ exitCode: 1, stderr: 'npm error code ENOTFOUND' })

/**
result を返す npm install のテストダブルを持つ依存。isResolvable が true なら、成功の後にパッケージを解決できる。
*/
export function fakeRuntime(options: Readonly<{ installed?: boolean, result?: SpawnResult, isResolvable?: boolean }> = {}): { deps: RuntimeDependencies, install: Mock<(signal?: AbortSignal) => Promise<SpawnResult>> } {
  let isInstalled = options.installed ?? false
  const install = vi.fn((_signal?: AbortSignal) => {
    const result = options.result ?? spawnResult()
    isInstalled = result.exitCode === 0 && (options.isResolvable ?? true)
    return Promise.resolve(result)
  })
  const dependencies: RuntimeDependencies = { isInstalled: () => isInstalled, root: () => RUNTIME_ROOT, install }
  return { deps: dependencies, install }
}

export function expectInstallFailure(result: Readonly<CallToolResult>, toolName: string): void {
  expect(result.isError).toBe(true)
  expect(result.structuredContent).toMatchObject({
    kind: 'runtime-install-failed',
    event: 'runtime-dependencies.unavailable',
    expectedAt: RUNTIME_ROOT,
  })
  expect(result.structuredContent).toHaveProperty('log', expect.stringContaining('npm error code ENOTFOUND'))
  expect(result.structuredContent).toHaveProperty('detail', expect.stringContaining(`cannot run ${toolName}`))
}

export function failingRuntime(): RuntimeDependencies {
  return fakeRuntime({ result: NPM_FAILURE }).deps
}
