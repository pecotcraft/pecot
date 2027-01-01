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
ワークフローのファイルに更新が必要か。ワークフローの版か pecot の action の版が同梱のファイルより古いか、action のパスがその版に存在しなければ、必要とする
*/
export function isOutdated(installed: string, bundled: string): boolean {
  return isTemplateVersionOutdated(readTemplateVersion(installed), readTemplateVersion(bundled))
    || outdatedPecotActionVersions(installed, bundled).length > 0
    || movedPecotActionVersions(installed).length > 0
}

/**
ワークフローが pecot の action を指す行の、action の名前とタグ
*/
export interface PecotActionReference {
  readonly action: string
  readonly tag: string
}

// 4 系までの action は actions/<処理> に、5.0.0 からの action は packages/pecot-actions/<処理> にある。利用者のワークフローにはどちらの行もある
// eslint-disable-next-line security/detect-unsafe-regex -- 行ごとに当てる。繰り返す群は空白と `- ` だけで、再試行は行の長さに比例して増えない
const PECOT_ACTION_TAG = /^(\s*(?:-\s+)?uses:\s*pecotcraft\/pecot\/(?:packages\/pecot-)?actions\/)([a-z][a-z-]*)@(pecot-actions\/v\S+)\s*$/u
// eslint-disable-next-line security/detect-unsafe-regex -- 各行の先頭に錨がある。省ける群は空白と `- ` だけで、ほかの群は固定の文字列
const PECOT_ACTION_USE = /^\s*(?:-\s+)?uses:\s*(?:pecotcraft\/pecot\/|\.\/(?:\.pecot-actions\/)?)(?:packages\/pecot-)?actions\//mu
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

// タグか、SHA の後のコメントに、版の記載がある行。Dependabot は、SHA と一緒にコメントの版も更新する
// eslint-disable-next-line security/detect-unsafe-regex -- 行ごとに当てる。繰り返す群は無く、省ける群は空白と固定の文字列だけ
const PECOT_ACTION_VERSION = /^\s*(?:-\s+)?uses:\s*pecotcraft\/pecot\/(packages\/pecot-)?actions\/[a-z][a-z-]*@(?:pecot-actions\/v|[0-9a-f]{40}\s+#\s*(?:pecot-actions\/)?v?)(\d+\.\d+\.\d+)(?!\d)/u

function pecotActionVersionOf(line: string): string | undefined {
  return PECOT_ACTION_VERSION.exec(line)?.[2]
}

// メジャー・マイナー・パッチの順に、数値で比べる
function compareVersions(left: string, right: string): number {
  return left.localeCompare(right, 'en', { numeric: true })
}

/**
ワークフローが使用する pecot の action の版。古い順に、重複なく返す。版の記載が無い行は含めない
*/
export function pecotActionVersions(text: string): readonly string[] {
  const versions = new Set(text.split('\n').flatMap(line => pecotActionVersionOf(line) ?? []))
  return [...versions].toSorted(compareVersions)
}

/**
同梱のワークフローの action より古い、pecot の action の版
*/
export function outdatedPecotActionVersions(installed: string, bundled: string): readonly string[] {
  const latest = pecotActionVersions(bundled).at(-1)
  return latest === undefined ? [] : pecotActionVersions(installed).filter(version => compareVersions(version, latest) < 0)
}

// action を packages/pecot-actions/ に移動した版
const MOVED_VERSION = '5.0.0'

/**
前のパス（actions/<処理>）で指定した、そのパスに action が存在しない版。Dependabot は版だけを更新するので、パスが前のまま残る
*/
export function movedPecotActionVersions(text: string): readonly string[] {
  const previous = text.split('\n').filter(line => PECOT_ACTION_VERSION.exec(line)?.[1] === undefined).join('\n')
  return pecotActionVersions(previous).filter(version => compareVersions(version, MOVED_VERSION) >= 0)
}

/**
タグで pecot の action を指す行を、`<SHA> # <タグ>` の形に直す。SHA は shaOf がタグごとに返す
*/
export function pinPecotActions(text: string, shaOf: (tag: string) => string): string {
  return text.split('\n').map((line) => {
    const match = PECOT_ACTION_TAG.exec(line)
    if (match === null) return line
    const [, prefix = '', action = '', tag = ''] = match
    return `${prefix}${action}@${shaOf(tag)} # ${tag}`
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

// 利用者が行を追加する記入欄は、`:begin` と `:end` のコメントの間
const FIELD_MARKER = /^\s*# (pecot-[\w-]+:[\w-]+):(begin|end)\s*$/u

interface UserField {
  readonly begin: number
  readonly end: number
}

function linesOf(text: string): readonly string[] {
  return text.replaceAll('\r\n', '\n').split('\n')
}

// 記入欄の名前と、`:begin` と `:end` の行の位置。どちらかの行が無い記入欄は、範囲を決定できないので含めない
function userFields(lines: readonly string[]): ReadonlyMap<string, UserField> {
  const fields = new Map<string, UserField>()
  let open: { readonly name: string, readonly begin: number } | undefined
  for (const [index, line] of lines.entries()) {
    const match = FIELD_MARKER.exec(line)
    if (match === null) continue
    const name = match[1] ?? ''
    if (match[2] === 'begin') {
      open = { name, begin: index }
      continue
    }
    if (open?.name === name && !fields.has(name)) fields.set(name, { begin: open.begin, end: index })
    open = undefined
  }
  return fields
}

/**
同梱のワークフローの記入欄を、置いたファイルの同じ名前の記入欄の行に替える。
既定の行を変更した記入欄もあるので、行を追加せずに、記入欄の全体を替える。
記入欄の既定の行を後の版で変更しても、置いたファイルには届かない。記入欄には、コメントと、利用者が値を設定する行だけを置く
*/
export function keepUserFields(installed: string, bundled: string): string {
  const source = linesOf(installed)
  const target = linesOf(bundled)
  const fields = userFields(source)
  const merged: string[] = []
  let next = 0
  for (const [name, { begin, end }] of userFields(target)) {
    const field = fields.get(name)
    if (field === undefined) continue
    merged.push(...target.slice(next, begin + 1), ...source.slice(field.begin + 1, field.end))
    next = end
  }
  return [...merged, ...target.slice(next)].join('\n')
}

/**
置いたファイルにあり、更新の後のファイルに無い行。同じ内容の行は、件数で比べる。
空の行、版の記載の行と、更新の後と同じ版か古い版の pecot の action の行は、更新で必ず変わるので含めない
*/
export function removedLines(installed: string, updated: string): readonly string[] {
  const latest = pecotActionVersions(updated).at(-1)
  const rest = Map.groupBy(linesOf(updated), line => line)
  return linesOf(installed).filter((line) => {
    if (rest.get(line)?.pop() !== undefined || line.trim() === '' || VERSION_MARKER.test(line)) return false
    const version = pecotActionVersionOf(line)
    return version === undefined || latest === undefined || compareVersions(version, latest) > 0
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
