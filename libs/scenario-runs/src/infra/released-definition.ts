/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポのルートの nx.json とプラグインの plugin.json */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import type { ServerToolsOptions } from '../domain/server-tools.js'

function git(cwd: string, arguments_: readonly string[]): string {
  return execFileSync('git', arguments_, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
}

function hasReference(repositoryRoot: string, reference: string): boolean {
  try {
    git(repositoryRoot, ['rev-parse', '--verify', '--quiet', `${reference}^0`])
    return true
  }
  catch {
    return false
  }
}

function valueAt(value: unknown, keys: readonly string[]): unknown {
  let current = value
  for (const key of keys) {
    if (typeof current !== 'object' || current === null || Array.isArray(current)) return undefined
    current = new Map(Object.entries(current)).get(key)
  }
  return current
}

/**
nx.json の release.groups.<project>.releaseTag.pattern を読みます
*/
export function releaseTagPattern(repositoryRoot: string, project: string): string {
  const nx: unknown = JSON.parse(readFileSync(path.join(repositoryRoot, 'nx.json'), 'utf8'))
  const pattern = valueAt(nx, ['release', 'groups', project, 'releaseTag', 'pattern'])
  if (typeof pattern !== 'string') throw new TypeError(`nx.json に ${project} の releaseTag.pattern がありません`)
  return pattern
}

/**
ref の時点の plugins/<directory>/interface/generated.json を読む関数を返します。タグが手元に無ければ origin から取得します
*/
export function definitionAt(repositoryRoot: string, directory: string): (reference: string) => unknown {
  return (reference: string): unknown => {
    if (!hasReference(repositoryRoot, reference)) {
      git(repositoryRoot, ['fetch', '--quiet', '--no-tags', 'origin', `refs/tags/${reference}:refs/tags/${reference}`])
    }
    return JSON.parse(git(repositoryRoot, ['show', `${reference}:plugins/${directory}/interface/generated.json`]))
  }
}

/**
plugins/<directory> のサーバの接続の確かめに渡すものを、作業ツリーの plugin.json と nx.json から組み立てます
*/
export function serverToolsOptions(repositoryRoot: string, directory: string): ServerToolsOptions {
  const manifest: unknown = JSON.parse(readFileSync(path.join(repositoryRoot, 'plugins', directory, '.claude-plugin', 'plugin.json'), 'utf8'))
  const plugin = valueAt(manifest, ['name'])
  if (typeof plugin !== 'string') throw new TypeError(`plugins/${directory}/.claude-plugin/plugin.json に name がありません`)
  return {
    plugin,
    server: directory,
    tagPattern: releaseTagPattern(repositoryRoot, directory),
    readDefinition: definitionAt(repositoryRoot, directory),
  }
}
