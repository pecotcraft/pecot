// プラグインのリリースとみなす nx release group の名前を、1 行 1 件で stdout に出す (#1297)。
// 対象は、プラグイン自身の group と、plugins/<plugin>/package.json が `workspace:` で依存する project の group。
// 求められないときは exit 1 で止める。
//
//   node release-groups.mjs <repo root> <plugin>

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { isSelfExecuted } from '../src/self-exec.mjs'

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

// pnpm-workspace.yaml の packages ブロックのメンバーを相対パスで返す。
// 同じ解析を、pecot-visual の list_workspace_members (cli/src/pm-guard-lib.sh) も別実装で持つ。
// 解析の規則を変えるときは、両方をそろえる。
function workspaceMembers(file) {
  const members = []
  let inPackages = false
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (/^[^\s#]/.test(line)) {
      inPackages = line.startsWith('packages:')
      continue
    }
    const matched = inPackages ? /^\s*-\s*["']?([^"'\s#]+)["']?/.exec(line) : null
    if (matched?.[1] !== undefined) members.push(matched[1])
  }
  return members
}

export function releaseGroups(repoRoot, plugin) {
  const pluginRoot = path.join(repoRoot, 'plugins', plugin)
  const manifest = readJson(path.join(pluginRoot, 'package.json'))
  const nxConfig = readJson(path.join(repoRoot, 'nx.json'))
  const groups = nxConfig?.release?.groups ?? {}

  const workspaceDependencies = []
  for (const field of ['dependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries(manifest[field] ?? {})) {
      if (String(range).startsWith('workspace:')) workspaceDependencies.push(name)
    }
  }

  const memberByName = new Map()
  for (const member of workspaceMembers(path.join(repoRoot, 'pnpm-workspace.yaml'))) {
    const memberManifest = path.join(repoRoot, member, 'package.json')
    if (existsSync(memberManifest)) memberByName.set(readJson(memberManifest).name, member)
  }

  const result = new Set([plugin])
  for (const name of workspaceDependencies) {
    const member = memberByName.get(name)
    if (member === undefined) throw new Error(`workspace 依存 ${name} に対応するメンバーが pnpm-workspace.yaml に無い`)
    const projectFile = path.join(repoRoot, member, 'project.json')
    if (!existsSync(projectFile)) throw new Error(`workspace 依存 ${name} の project.json が無い: ${projectFile}`)
    const projectName = readJson(projectFile).name
    const owners = Object.entries(groups)
      .filter(([, group]) => (group.projects ?? []).includes(projectName))
      .map(([groupName]) => groupName)
    if (owners.length === 0) throw new Error(`project ${projectName} を含む release group が nx.json に無い`)
    for (const owner of owners) result.add(owner)
  }
  return [...result]
}

if (isSelfExecuted(import.meta.url)) {
  const [repoRoot, plugin] = process.argv.slice(2)
  if (repoRoot === undefined || plugin === undefined) {
    console.error('usage: node release-groups.mjs <repo root> <plugin>')
    process.exit(2)
  }
  try {
    process.stdout.write(releaseGroups(repoRoot, plugin).map((group) => `${group}\n`).join(''))
  } catch (error) {
    console.error(`ERROR: release group を解決できない: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
}
