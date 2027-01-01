import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { z } from 'zod'
import { formatFinding } from '../domain/finding.js'
import type { Subject } from '../domain/requirements.js'
import { TARGETS_PATH, validateTargets } from '../domain/validate.js'
import { LoadError, loadJson, pluginRoot } from './load.js'

const run = promisify(execFile)
// 形の確かめは lint-defs の validate が行う。ここでは名前と面だけを読む
const surfacesSchema = z.record(z.string(), z.unknown())
const entrySchema = z.object({ name: z.string(), surfaces: surfacesSchema }).loose()
const entriesSchema = z.object({ entries: z.array(entrySchema) }).loose()
const WORKFLOW = /^packages\/pecot-actions\/workflows\/([^/]+)\.yml$/u
const projectSchema = z.object({ name: z.string(), tags: z.array(z.string()).default([]) }).loose()
const PLUGIN_TAG = 'type:plugin'
const SKILL = /^plugins\/([^/]+)\/skills\/([^/]+)\/SKILL\.md$/u

async function tracked(root: string, pathspec: string): Promise<string[]> {
  const { stdout } = await run('git', ['ls-files', '-z', '--', pathspec], { cwd: root, maxBuffer: 64 * 1024 * 1024 })
  return stdout.split('\0').filter(file => file !== '').toSorted((a, b) => a.localeCompare(b))
}

// 製品でない project。製品でないプラグインは、「開発者向け」に載せないので除く
async function loadProjects(root: string, products: ReadonlySet<string>): Promise<Subject[]> {
  const files = await tracked(root, '**/project.json')
  const projects = await Promise.all(files.map(async (file): Promise<Subject[]> => {
    const loaded = await loadJson(path.join(root, file))
    const parsed = loaded.kind === 'ok' ? projectSchema.safeParse(loaded.data) : undefined
    if (parsed?.success !== true) throw new LoadError(`${file}: cannot read the project name and tags`)
    const { name, tags } = parsed.data
    const isExcluded = products.has(name) || tags.includes(PLUGIN_TAG)
    return isExcluded ? [] : [{ kind: 'project', product: name, name, label: 'project', root: path.posix.dirname(file) }]
  }))
  return projects.flat()
}

// サイトのページの主題を集める。製品は targets.json のキーと、スキルのあるプラグイン、MCP のツールと Action は各製品の generated.json の name。
// スキルは plugins/*/skills/<名前>/SKILL.md のディレクトリの名前、project は project.json の name。
// pecot-actions のワークフローは packages/pecot-actions/workflows/<名前>.yml のファイル名
export async function loadSubjects(root: string): Promise<Subject[]> {
  const { targets, findings } = validateTargets(await loadJson(path.join(root, TARGETS_PATH)))
  if (targets === undefined) throw new LoadError(findings.map(finding => formatFinding(finding)).join('; '))
  const subjects: Subject[] = []
  for (const [name, setting] of Object.entries(targets.plugins)) {
    const base = pluginRoot(name, setting)
    subjects.push({ kind: 'product', product: name, name, label: 'product', root: base })
    const generated = await loadJson(path.join(root, base, 'interface', 'generated.json'))
    const parsed = generated.kind === 'ok' ? entriesSchema.safeParse(generated.data) : undefined
    const entries = parsed?.success === true ? parsed.data.entries : []
    for (const entry of entries) {
      const label = Object.hasOwn(entry.surfaces, 'action') ? 'Action' : 'MCP tool'
      subjects.push({ kind: 'item', product: name, name: entry.name, label })
    }
  }
  const products = new Set(Object.keys(targets.plugins))
  const files = [...await tracked(root, 'plugins'), ...await tracked(root, 'packages/pecot-actions/workflows')]
  for (const file of files) {
    const [, plugin, skill] = SKILL.exec(file) ?? []
    if (plugin !== undefined && skill !== undefined) {
      if (!products.has(plugin)) subjects.push({ kind: 'product', product: plugin, name: plugin, label: 'product', root: `plugins/${plugin}` })
      products.add(plugin)
      subjects.push({ kind: 'skill', product: plugin, name: skill, label: 'skill' })
    }
    const workflow = WORKFLOW.exec(file)?.[1]
    if (workflow !== undefined) subjects.push({ kind: 'workflow', product: 'pecot-actions', name: workflow, label: 'workflow' })
  }
  const projects = await loadProjects(root, products)
  return [...subjects, ...projects]
}
