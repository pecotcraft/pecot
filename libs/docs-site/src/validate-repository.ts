import path from 'node:path'
import { descriptionFindings } from './domain/descriptions.js'
import { formatFinding, sortFindings } from './domain/finding.js'
import { TARGETS_PATH, validateDefinitions, validateTargets } from './domain/validate.js'
import { loadFeatures } from './infra/features.js'
import { loadJson, loadPlugin } from './infra/load.js'
import { loadSkillDescriptions } from './infra/skills.js'
import { loadSubjects } from './infra/subjects.js'

// リポジトリの定義書と説明文を検証し、失敗の行を決定的な順で返す。targets.json に載っていないプラグインは検証しない。
export async function validateRepository(root: string): Promise<string[]> {
  const { targets, findings } = validateTargets(await loadJson(path.join(root, TARGETS_PATH)))
  if (targets === undefined) return findings.map(finding => formatFinding(finding))
  const plugins = await Promise.all(Object.entries(targets.plugins).map(([name, setting]) => loadPlugin(root, name, setting)))
  const [files, subjects] = [await loadFeatures(root), await loadSubjects(root)]
  const skillDescriptions = await loadSkillDescriptions(root, subjects)
  return sortFindings([...validateDefinitions(plugins), ...descriptionFindings(plugins, subjects, files, skillDescriptions)]).map(finding => formatFinding(finding))
}
