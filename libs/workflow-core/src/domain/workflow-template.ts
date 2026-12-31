// 導入先のリポに置く pecot-actions のワークフローの一覧と、版・利用者の行・要る設定の判定。

/**
secret か変数の名前 1 つ
*/
export interface SettingName {
  readonly kind: 'secret' | 'variable'
  readonly name: string
}

/**
ワークフローが動くのに要る設定。候補のどれか 1 つの組が、全部そろっている
*/
export interface SettingRequirement {
  readonly type: 'anyOf'
  readonly options: readonly (readonly SettingName[])[]
  readonly missing: string
  /**
  この設定が登録されていると、ワークフローはほかの候補を使わず、この組だけを読む
  */
  readonly exclusive?: { readonly when: SettingName, readonly option: readonly SettingName[], readonly missing: string }
}

export interface WorkflowTemplate {
  readonly name: string
  /**
  `cli/workflows/` の下のファイル名
  */
  readonly templateFile: string
  /**
  リポのルートからの置き先
  */
  readonly destination: string
  readonly requirements: readonly SettingRequirement[]
}

const AGENT_ANTHROPIC_VARIABLES: readonly SettingName[] = ['FEDERATION_RULE_ID', 'ORGANIZATION_ID', 'SERVICE_ACCOUNT_ID', 'WORKSPACE_ID']
  .map(suffix => ({ kind: 'variable', name: `PECOT_AGENT_ANTHROPIC_${suffix}` }))

const APP_CLIENT_ID: SettingName = { kind: 'variable', name: 'PECOT_WORKFLOW_APP_CLIENT_ID' }
const APP_PRIVATE_KEY: SettingName = { kind: 'secret', name: 'PECOT_WORKFLOW_APP_PRIVATE_KEY' }

/**
ワークフローが読む App の鍵の組
*/
export const APP_SETTINGS: readonly SettingName[] = [APP_CLIENT_ID, APP_PRIVATE_KEY]

/**
前の名前の App の鍵と、移行先の名前
*/
export interface PreviousSetting {
  readonly previous: SettingName
  readonly current: SettingName
}

export const PREVIOUS_APP_SETTINGS: readonly PreviousSetting[] = ['PECOT_AGENT_APP', 'PECOT_BOARD_SYNC_APP'].flatMap(prefix => [
  { previous: { kind: 'variable', name: `${prefix}_CLIENT_ID` }, current: APP_CLIENT_ID },
  { previous: { kind: 'secret', name: `${prefix}_PRIVATE_KEY` }, current: APP_PRIVATE_KEY },
])

const MODEL_AUTH_REQUIREMENT: SettingRequirement = {
  type: 'anyOf',
  options: [[{ kind: 'secret', name: 'CLAUDE_CODE_OAUTH_TOKEN' }], AGENT_ANTHROPIC_VARIABLES],
  missing: 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*',
}

/**
review・handoff はモデルの認証だけを読み、自前の App は読まない
*/
const AGENT_REQUIREMENTS: readonly SettingRequirement[] = [MODEL_AUTH_REQUIREMENT]

/**
github-ops は自前の App だけを使い、モデルの認証は要らない。必須の 1 つの名前は、候補 1 つの anyOf で書く
*/
const GITHUB_OPS_REQUIREMENTS: readonly SettingRequirement[] = [
  { type: 'anyOf', options: [[APP_CLIENT_ID]], missing: 'variable PECOT_WORKFLOW_APP_CLIENT_ID' },
  { type: 'anyOf', options: [[APP_PRIVATE_KEY]], missing: 'secret PECOT_WORKFLOW_APP_PRIVATE_KEY' },
]

const BOARD_SYNC_USE_PAT: SettingName = { kind: 'variable', name: 'PECOT_BOARD_SYNC_USE_PAT' }
const BOARD_SYNC_TOKEN: SettingName = { kind: 'secret', name: 'PECOT_BOARD_SYNC_TOKEN' }
const BOARD_SYNC_PAT_SETTINGS: readonly SettingName[] = [BOARD_SYNC_USE_PAT, BOARD_SYNC_TOKEN]

/**
ボードの同期は App か PAT のどちらかの組を使う。両方があれば PAT を使う（ワークフローの先頭のコメント）
*/
const BOARD_SYNC_REQUIREMENTS: readonly SettingRequirement[] = [
  {
    type: 'anyOf',
    options: [
      APP_SETTINGS,
      BOARD_SYNC_PAT_SETTINGS,
    ],
    missing: 'variable PECOT_WORKFLOW_APP_CLIENT_ID and secret PECOT_WORKFLOW_APP_PRIVATE_KEY, or variable PECOT_BOARD_SYNC_USE_PAT and secret PECOT_BOARD_SYNC_TOKEN',
    exclusive: { when: BOARD_SYNC_USE_PAT, option: BOARD_SYNC_PAT_SETTINGS, missing: 'secret PECOT_BOARD_SYNC_TOKEN' },
  },
]

/**
ワークフローの一覧。ワークフローを足すときは行を足す
*/
export const WORKFLOW_TEMPLATES: readonly WorkflowTemplate[] = [
  { name: 'board-sync', templateFile: 'pecot-board-sync.yml', destination: '.github/workflows/pecot-board-sync.yml', requirements: BOARD_SYNC_REQUIREMENTS },
  { name: 'review', templateFile: 'pecot-review.yml', destination: '.github/workflows/pecot-review.yml', requirements: AGENT_REQUIREMENTS },
  { name: 'handoff', templateFile: 'pecot-handoff.yml', destination: '.github/workflows/pecot-handoff.yml', requirements: AGENT_REQUIREMENTS },
  { name: 'github-ops', templateFile: 'pecot-github-ops.yml', destination: '.github/workflows/pecot-github-ops.yml', requirements: GITHUB_OPS_REQUIREMENTS },
]

export function findWorkflowTemplate(name: string): WorkflowTemplate | undefined {
  return WORKFLOW_TEMPLATES.find(template => template.name === name)
}

export interface TemplateVersion {
  readonly name: string
  readonly version: number
}

const VERSION_MARKER = /^# pecot-workflow-template: (\S+) (\d+)\s*$/u

/**
1 行目の `# pecot-workflow-template: <名前> <版>` を読む。無ければ undefined
*/
export function readTemplateVersion(text: string): TemplateVersion | undefined {
  const match = VERSION_MARKER.exec(text.split('\n', 1)[0] ?? '')
  return match === null ? undefined : { name: match[1] ?? '', version: Number(match[2]) }
}

/**
ワークフローの版が、同梱の版より古いか。版の記載の無いもの、名前の違うもの、版の番号の小さいものを古いとする
*/
export function isTemplateVersionOutdated(installed: Readonly<TemplateVersion> | undefined, bundled: Readonly<TemplateVersion> | undefined): boolean {
  if (bundled === undefined) throw new Error('the bundled template has no version marker')
  return installed?.name !== bundled.name || installed.version < bundled.version
}

/**
置いたファイルが同梱のワークフローより古いか
*/
export function isOutdated(installed: string, bundled: string): boolean {
  return isTemplateVersionOutdated(readTemplateVersion(installed), readTemplateVersion(bundled))
}

/**
ワークフローが pecot の action を指す行の、action の名前とタグ
*/
export interface PecotActionReference {
  readonly action: string
  readonly tag: string
}

// eslint-disable-next-line security/detect-unsafe-regex -- 行ごとに当てる。繰り返す群は空白と `- ` だけで、再試行は行の長さに比例して増えない
const PECOT_ACTION_TAG = /^(\s*(?:-\s+)?uses:\s*)pecotcraft\/pecot\/actions\/([a-z][a-z-]*)@(pecot-actions\/v\S+)\s*$/u
// eslint-disable-next-line security/detect-unsafe-regex -- 各行の先頭に錨がある。省ける群は空白と `- ` だけで、ほかの群は固定の文字列
const PECOT_ACTION_USE = /^\s*(?:-\s+)?uses:\s*(?:pecotcraft\/pecot\/actions\/|\.\/(?:\.pecot-actions\/)?actions\/)/mu
const NPX_WORKFLOW_MCP = /\bnpx\b.*@pecot\/workflow-mcp\b/u

/**
タグで pecot の action を指す行を、出てくる順に返す
*/
export function pecotActionReferences(text: string): readonly PecotActionReference[] {
  return text.split('\n').flatMap((line) => {
    const match = PECOT_ACTION_TAG.exec(line)
    return match === null ? [] : { action: match[2] ?? '', tag: match[3] ?? '' }
  })
}

/**
タグで pecot の action を指す行を、`<SHA> # <タグ>` の形に直す。SHA は shaOf がタグごとに返す
*/
export function pinPecotActions(text: string, shaOf: (tag: string) => string): string {
  return text.split('\n').map((line) => {
    const match = PECOT_ACTION_TAG.exec(line)
    if (match === null) return line
    const [, prefix = '', action = '', tag = ''] = match
    return `${prefix}pecotcraft/pecot/actions/${action}@${shaOf(tag)} # ${tag}`
  }).join('\n')
}

/**
`@pecot/workflow-mcp` を npx で呼ぶ行。pecot の action に移す前のワークフローにある
*/
export function npxWorkflowMcpLines(text: string): readonly string[] {
  return text.split('\n').filter(line => NPX_WORKFLOW_MCP.test(line) && !line.trimStart().startsWith('#'))
}

/**
pecot の action を uses で呼ぶ行があるか
*/
export function hasPecotActionStep(text: string): boolean {
  return PECOT_ACTION_USE.test(text)
}

const BLOCK_MARKER = /^\s*# pecot-[\w-]+:([\w-]+):(begin|end)\s*$/u

function blocksOf(text: string): ReadonlyMap<string, readonly string[]> {
  const blocks = new Map<string, string[]>()
  let current: string[] | undefined
  for (const line of text.split('\n')) {
    const match = BLOCK_MARKER.exec(line)
    if (match === null) {
      current?.push(line)
      continue
    }
    if (match[2] === 'begin') {
      current = []
      blocks.set(match[1] ?? '', current)
    }
    else {
      current = undefined
    }
  }
  return blocks
}

/**
置いたファイルの begin・end の囲みの中で、同梱のワークフローの同じ囲みに無い行。
同梱のワークフローと比べるので、後の版で囲みの中の既定の行を変えると、古い既定の行もここに出る（警告に出るだけなので許す）
*/
export function userLines(installed: string, bundled: string): readonly string[] {
  const bundledBlocks = blocksOf(bundled)
  return [...blocksOf(installed)].flatMap(([block, lines]) => {
    const known = new Set(bundledBlocks.get(block))
    return lines.filter(line => line.trim() !== '' && !known.has(line))
  })
}

/**
読めた一覧の名前と、読めなかった一覧が無いか（complete）
*/
export interface SettingList {
  readonly names: ReadonlySet<string>
  readonly complete: boolean
  /**
  一覧が読めなくても、登録が無いと分かっている名前
  */
  readonly absent?: ReadonlySet<string>
}

export interface SettingNames {
  readonly secrets: SettingList
  readonly variables: SettingList
}

export type RequirementState = 'ok' | 'missing' | 'skipped'

export interface RequirementResult {
  readonly name: string
  readonly state: RequirementState
}

/**
名前の登録の有無。見つからず、読めなかった一覧に頼るなら undefined
*/
export function isSettingPresent(names: Readonly<SettingNames>, setting: Readonly<SettingName>): boolean | undefined {
  const list = setting.kind === 'secret' ? names.secrets : names.variables
  if (list.names.has(setting.name)) return true
  return list.complete || list.absent?.has(setting.name) === true ? false : undefined
}

function allPresent(names: Readonly<SettingNames>, settings: readonly SettingName[]): boolean | undefined {
  const found = new Set(settings.map(setting => isSettingPresent(names, setting)))
  if (found.has(false)) return false
  return found.has(undefined) ? undefined : true
}

function stateOf(names: Readonly<SettingNames>, requirement: Readonly<SettingRequirement>): RequirementState {
  const found = new Set(requirement.options.map(option => allPresent(names, option)))
  const { exclusive } = requirement
  // ほかの候補がそろっていても、exclusive の設定の有無が分からなければ、読まれる組が決まらない
  if (exclusive !== undefined && found.has(true) && isSettingPresent(names, exclusive.when) === undefined) return 'skipped'
  if (found.has(true)) return 'ok'
  return found.has(undefined) ? 'skipped' : 'missing'
}

/**
登録の状態で候補が 1 つに決まる要件を、その候補だけの要件にする
*/
export function activeRequirements(requirements: readonly SettingRequirement[], names: Readonly<SettingNames>): readonly SettingRequirement[] {
  return requirements.map(requirement => requirement.exclusive !== undefined && isSettingPresent(names, requirement.exclusive.when) === true
    ? { type: 'anyOf', options: [requirement.exclusive.option], missing: requirement.exclusive.missing }
    : requirement)
}

/**
組の名前がすべて登録されているか。読めなかった一覧に頼るなら undefined
*/
export function areSettingsPresent(names: Readonly<SettingNames>, settings: readonly SettingName[]): boolean | undefined {
  return allPresent(names, settings)
}

/**
要件ごとに、そろっているか（ok）・足りないか（missing）・読めない一覧に頼るので決まらないか（skipped）を返す
*/
export function evaluateRequirements(requirements: readonly SettingRequirement[], names: Readonly<SettingNames>): readonly RequirementResult[] {
  return activeRequirements(requirements, names).map(requirement => ({ name: requirement.missing, state: stateOf(names, requirement) }))
}

/**
pecot-github-ops.yml が、登録の有無を workflow-doctor に渡す名前。ワークフローの要件の名前と、前の名前の App の鍵
*/
export function registeredSettingNames(): readonly SettingName[] {
  const required = WORKFLOW_TEMPLATES.flatMap(template => template.requirements.flatMap(requirement => requirement.options.flat()))
  const all = [...required, ...PREVIOUS_APP_SETTINGS.map(setting => setting.previous)]
  const keys = all.map(setting => `${setting.kind} ${setting.name}`)
  return all.filter((_setting, index) => keys.indexOf(keys.at(index) ?? '') === index)
}
