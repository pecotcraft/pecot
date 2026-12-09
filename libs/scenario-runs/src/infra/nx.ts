/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポのルートの下の project.json と package.json */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import type { ProjectReference } from '../domain/read-files.js'

// サーバとコマンドを作る target。build-cli を持たない project は build を使う
const BUILD_TARGETS: readonly string[] = ['build-cli', 'build']

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nxJson(repositoryRoot: string, arguments_: readonly string[]): unknown {
  const output = execFileSync('pnpm', ['exec', 'nx', ...arguments_, '--json'], { cwd: repositoryRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
  return JSON.parse(output)
}

/**
project の build-cli か build の入力のファイル（nx show target inputs の files）。どちらも無ければ undefined
*/
export function buildTargetInputs(repositoryRoot: string, project: string): string[] | undefined {
  const shown = nxJson(repositoryRoot, ['show', 'project', project])
  const targets = isObject(shown) && isObject(shown['targets']) ? shown['targets'] : {}
  const target = BUILD_TARGETS.find(name => Object.hasOwn(targets, name))
  if (target === undefined) return undefined
  const inputs = nxJson(repositoryRoot, ['show', 'target', 'inputs', `${project}:${target}`])
  const files = isObject(inputs) ? inputs['files'] : undefined
  if (!Array.isArray(files)) throw new TypeError(`nx show target inputs の files を読めません: ${project}:${target}`)
  return files.filter((file): file is string => typeof file === 'string')
}

function nearestProject(repositoryRoot: string, directory: string): ProjectReference | undefined {
  let current = directory
  while (current.startsWith(repositoryRoot)) {
    const projectJson = path.join(current, 'project.json')
    if (existsSync(projectJson)) {
      const parsed: unknown = JSON.parse(readFileSync(projectJson, 'utf8'))
      if (isObject(parsed) && typeof parsed['name'] === 'string') {
        return { project: parsed['name'], root: path.relative(repositoryRoot, current).split(path.sep).join('/') }
      }
    }
    if (current === repositoryRoot) break
    current = path.dirname(current)
  }
  return undefined
}

function binNames(manifest: Readonly<Record<string, unknown>>): string[] {
  const bin = manifest['bin']
  if (typeof bin === 'string' && typeof manifest['name'] === 'string') return [manifest['name'].replace(/^@[^/]+\//, '')]
  return isObject(bin) ? Object.keys(bin) : []
}

/**
workspace の package が package.json の bin で宣言したコマンドから、その package を持つ nx project
*/
export function commandProjects(repositoryRoot: string): Map<string, ProjectReference> {
  const listed: unknown = JSON.parse(execFileSync('pnpm', ['ls', '-r', '--depth', '-1', '--json'], { cwd: repositoryRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }))
  const projects = new Map<string, ProjectReference>()
  const entries: readonly unknown[] = Array.isArray(listed) ? listed : []
  for (const entry of entries) {
    if (!isObject(entry) || typeof entry['path'] !== 'string') continue
    const manifest: unknown = JSON.parse(readFileSync(path.join(entry['path'], 'package.json'), 'utf8'))
    if (!isObject(manifest)) continue
    const project = nearestProject(repositoryRoot, entry['path'])
    if (project === undefined) continue
    for (const name of binNames(manifest)) projects.set(name, project)
  }
  return projects
}
