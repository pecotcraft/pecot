import path from 'node:path'

export interface ScenarioProject {
  readonly project: string
  readonly root: string
  readonly features: string
}

// シナリオは project の直下の features/ の .feature に書く。pecot のサーバの名前は root のディレクトリの名前と同じ
export const SCENARIO_PROJECTS: readonly ScenarioProject[] = [
  { project: 'pecot-workflow', root: 'plugins/pecot-workflow', features: 'plugins/pecot-workflow/features' },
  { project: 'pecot-visual', root: 'plugins/pecot-visual', features: 'plugins/pecot-visual/features' },
  { project: 'pecot-tools', root: 'plugins/pecot-tools', features: 'plugins/pecot-tools/features' },
  { project: 'pecot-coordinator', root: 'plugins/pecot-coordinator', features: 'plugins/pecot-coordinator/features' },
  { project: 'pecot-actions', root: 'libs/actions', features: 'libs/actions/features' },
  { project: 'scenario-runs', root: 'libs/scenario-runs', features: 'libs/scenario-runs/features' },
]

/**
Scenario の判定の手段。@eval のタグがあれば eval、無ければ 1 回の実行の assert
*/
export type Kind = 'assert' | 'eval'

export function scenarioProject(name: string): ScenarioProject {
  const found = SCENARIO_PROJECTS.find(entry => entry.project === name)
  if (found === undefined) {
    throw new Error(`シナリオを持つ project ではありません: ${name}（${SCENARIO_PROJECTS.map(entry => entry.project).join('・')}）`)
  }
  return found
}

export function featuresDirectory(project: ScenarioProject): string {
  return project.features
}

/**
.feature の記録のファイルのパス。同じディレクトリの runs/<名前>.json
*/
export function recordPath(feature: string): string {
  return path.posix.join(path.posix.dirname(feature), 'runs', `${path.posix.basename(feature, '.feature')}.json`)
}

/**
.feature のパスが、どの project の features/ の下にあるかを求める。どれの下にも無ければ undefined
*/
export function featureProject(feature: string): ScenarioProject | undefined {
  return feature.endsWith('.feature')
    ? SCENARIO_PROJECTS.find(entry => feature.startsWith(`${featuresDirectory(entry)}/`))
    : undefined
}

// 記録のファイルは、同じ実行で続けて書くので HEAD と比べない
export function isRunRecord(file: string): boolean {
  const parts = file.split('/')
  const name = parts.at(-1) ?? ''
  return parts.at(-2) === 'runs' && name.length > '.json'.length && name.endsWith('.json') && parts.slice(0, -2).includes('features')
}
