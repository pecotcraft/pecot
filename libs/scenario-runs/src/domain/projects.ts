import path from 'node:path'

export interface PluginProject {
  readonly project: string
  readonly root: string
  readonly tests: string
}

// data-model の「単位と配置」の <プラグインの tests>。pecot のサーバの名前は root のディレクトリの名前と同じ
export const PLUGIN_PROJECTS: readonly PluginProject[] = [
  { project: 'pecot-workflow', root: 'plugins/pecot-workflow', tests: 'plugins/pecot-workflow/cli/tests' },
  { project: 'pecot-visual', root: 'plugins/pecot-visual', tests: 'plugins/pecot-visual/cli/tests' },
  { project: 'pecot-tools', root: 'plugins/pecot-tools', tests: 'plugins/pecot-tools/cli/tests' },
  { project: 'pecot-coordinator', root: 'plugins/pecot-coordinator', tests: 'plugins/pecot-coordinator/tests' },
]

export type Kind = 'cuj' | 'eval'

export function pluginProject(name: string): PluginProject {
  const found = PLUGIN_PROJECTS.find(entry => entry.project === name)
  if (found === undefined) {
    throw new Error(`プラグインの project ではありません: ${name}（${PLUGIN_PROJECTS.map(entry => entry.project).join('・')}）`)
  }
  return found
}

/**
シナリオのパス（.feature かケースのディレクトリ）から、記録のファイルのパスを求める
*/
export function recordPath(kind: Kind, scenario: string): string {
  const name = kind === 'cuj' ? path.posix.basename(scenario, '.feature') : path.posix.basename(scenario)
  return path.posix.join(path.posix.dirname(scenario), 'runs', `${name}.json`)
}

/**
CUJ のテストの .feature のパスが、どのプラグインの tests/cuj の直下にあるかを求める
*/
export function cujProject(scenario: string): PluginProject {
  const found = PLUGIN_PROJECTS.find(entry => path.posix.dirname(scenario) === `${entry.tests}/cuj`)
  if (found === undefined || !scenario.endsWith('.feature')) {
    throw new Error(`CUJ のテストの .feature ではありません: ${scenario}（<プラグインの tests>/cuj/<名前>.feature）`)
  }
  return found
}

/**
eval のケースのディレクトリが、どのプラグインの tests/evals の直下にあるかを求める
*/
export function evalProject(scenario: string): PluginProject {
  const name = path.posix.basename(scenario)
  const found = PLUGIN_PROJECTS.find(entry => path.posix.dirname(scenario) === `${entry.tests}/evals`)
  if (found === undefined || ['runs', 'mocks', 'scaffold'].includes(name)) {
    throw new Error(`eval のケースのディレクトリではありません: ${scenario}（<プラグインの tests>/evals/<名前>）`)
  }
  return found
}

// 記録のファイルは、同じ実行で続けて書くので HEAD と比べない
export function isRunRecord(file: string): boolean {
  return /(?:^|\/)(?:cuj|evals)\/runs\//.test(file)
}
