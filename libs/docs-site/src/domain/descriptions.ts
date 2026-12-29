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

function describedOf(plugins: readonly PluginInput[], subjects: readonly Subject[]): Described[] {
  const items = plugins.flatMap(plugin => namesOf(plugin).map(name => ({
    name,
    file: `${plugin.root}/features/${name.replaceAll(' ', '-')}.feature`,
    data: plugin.authored.kind === 'ok' ? plugin.authored.data : undefined,
  })))
  const workflows = subjects.filter(subject => subject.kind === 'workflow').map((subject) => {
    const owner = plugins.find(plugin => plugin.name === subject.product)?.authored
    return { name: subject.name, file: `actions/workflows/${subject.name}.yml`, data: owner?.kind === 'ok' ? owner.data : undefined }
  })
  return [...items, ...workflows]
}

// 定義書のツール・action と、pecot-actions のワークフローの `.feature` に、定義書と同じ言語の説明文があるかを確かめる
export function descriptionFindings(plugins: readonly PluginInput[], subjects: readonly Subject[], files: readonly FeatureFile[]): Finding[] {
  return describedOf(plugins, subjects).flatMap(({ name, file, data }): Finding[] => {
    const feature = files.find(candidate => candidate.document.feature?.name === name)
    const description = feature === undefined ? '' : descriptionOf(feature.document)
    const place = feature?.path ?? file
    if (description === '') return [{ file: place, reason: `Feature '${name}' has no description` }]
    return data === undefined ? [] : japaneseFindings(place, undefined, [['description', description]], proseOf(data))
  })
}
