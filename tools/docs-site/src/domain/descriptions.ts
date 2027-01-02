import type { Finding } from './finding.js'
import { descriptionOf } from './requirements.js'
import type { FeatureFile, Subject } from './requirements.js'
import { isRecord } from './utility.js'
import { japaneseFindings, proseOf } from './validate.js'
import type { PluginInput } from './validate.js'

// 説明文の要る機能。file は `.feature` が無いときに報告する場所
interface Described {
  readonly name: string
  readonly file: string
  readonly data: unknown
}

// 要件の識別子の、製品の表記と適用する範囲。`.feature` のファイル名の先頭になる
const FEATURE_PREFIXES: Readonly<Record<string, string>> = {
  'pecot-actions': 'pa-action',
  'pecot-tools': 'pt-mcp',
  'pecot-visual': 'pv-mcp',
  'pecot-workflow': 'pw-mcp',
}

function featureFile(plugin: PluginInput, name: string): string {
  const prefix = FEATURE_PREFIXES[plugin.name] ?? plugin.name
  return `${plugin.root}/features/${prefix}-${name.replaceAll(/[ _]/gu, '-')}.feature`
}

function namesOf(plugin: PluginInput): string[] {
  if (plugin.generated.kind !== 'ok' || plugin.authored.kind !== 'ok') return []
  const { data: generated } = plugin.generated
  const { data: authored } = plugin.authored
  if (!isRecord(generated) || !Array.isArray(generated['entries']) || !isRecord(authored) || !isRecord(authored['entries'])) return []
  const written = authored['entries']
  const entries: unknown[] = generated['entries']
  return entries.filter(entry => isRecord(entry))
    .filter(entry => typeof entry['id'] === 'string' && Object.hasOwn(written, entry['id']))
    .map(entry => entry['name']).filter(name => typeof name === 'string')
}

export function skillsOf(subjects: readonly Subject[]): Subject[] {
  return subjects.filter(subject => subject.kind === 'skill')
}

export function skillFile(skill: Subject): string {
  return `plugins/${skill.product}/skills/${skill.name}/SKILL.md`
}

function describedOf(plugins: readonly PluginInput[], subjects: readonly Subject[]): Described[] {
  const items = plugins.flatMap(plugin => namesOf(plugin).map(name => ({
    name,
    file: featureFile(plugin, name),
    data: plugin.authored.kind === 'ok' ? plugin.authored.data : undefined,
  })))
  const workflows = subjects.filter(subject => subject.kind === 'workflow').map((subject) => {
    const owner = plugins.find(plugin => plugin.name === subject.product)?.authored
    return { name: subject.name, file: `packages/pecot-actions/workflows/${subject.name}.yml`, data: owner?.kind === 'ok' ? owner.data : undefined }
  })
  // SKILL.md の言語は定義書が決めないので、スキルの説明文の言語は確かめない
  const skills = skillsOf(subjects).map(skill => ({ name: skill.name, file: skillFile(skill), data: undefined }))
  return [...items, ...workflows, ...skills]
}

// 折り返しの違いで別の文にしないよう、空白を除いて比べる。等幅の部分（split の奇数番目）の「。」では区切らない
function sentencesOf(text: string): string[] {
  const parts = text.replaceAll(/\s+/gu, '').split(/(`[^`]*`)/u)
  const lines = parts.map((part, index) => index % 2 === 0 ? part.replaceAll('。', '。\n') : part).join('')
  return lines.split('\n').filter(line => line !== '')
}

function repeatedFindings(subjects: readonly Subject[], files: readonly FeatureFile[], skillDescriptions: ReadonlyMap<string, string>): Finding[] {
  return skillsOf(subjects).flatMap((skill): Finding[] => {
    const feature = files.find(candidate => candidate.document.feature?.name === skill.name)
    if (feature === undefined) return []
    const skillDescription = skillDescriptions.get(skillFile(skill)) ?? ''
    const written = new Set(sentencesOf(skillDescription))
    const sentences = sentencesOf(descriptionOf(feature.document))
    const isRepeated = sentences.some(sentence => written.has(sentence))
    return isRepeated ? [{ file: feature.path, reason: `Feature '${skill.name}' repeats a sentence of the SKILL.md description` }] : []
  })
}

// ツール・action・ワークフロー・スキルの `.feature` の説明文を確かめる。skillDescriptions は、SKILL.md のパスごとの description
export function descriptionFindings(plugins: readonly PluginInput[], subjects: readonly Subject[], files: readonly FeatureFile[], skillDescriptions: ReadonlyMap<string, string>): Finding[] {
  const missing = describedOf(plugins, subjects).flatMap(({ name, file, data }): Finding[] => {
    const feature = files.find(candidate => candidate.document.feature?.name === name)
    const description = feature === undefined ? '' : descriptionOf(feature.document)
    const place = feature?.path ?? file
    if (description === '') return [{ file: place, reason: `Feature '${name}' has no description` }]
    return data === undefined ? [] : japaneseFindings(place, undefined, [['description', description]], proseOf(data))
  })
  return [...missing, ...repeatedFindings(subjects, files, skillDescriptions)]
}
