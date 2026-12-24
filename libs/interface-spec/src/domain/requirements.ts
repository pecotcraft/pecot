// Gherkin の文書のうち、読む欄だけ。@cucumber/messages の型は readonly でないので、読むものだけを readonly で写す
interface TagLike {
  readonly name: string
  readonly location: { readonly line: number }
}
interface ScenarioLike {
  readonly name: string
  readonly tags: readonly TagLike[]
}
interface RuleLike {
  readonly name: string
  readonly location: { readonly line: number }
  readonly tags: readonly TagLike[]
  readonly children: readonly { readonly scenario?: ScenarioLike | undefined }[]
}
interface FeatureLike {
  readonly name: string
  readonly tags: readonly TagLike[]
  readonly children: readonly { readonly rule?: RuleLike | undefined }[]
}
export interface DocumentLike {
  readonly feature?: FeatureLike | undefined
}

export interface FeatureFile {
  readonly path: string
  readonly document: DocumentLike
}

// サイトのページの主題。product は製品の共通仕様、item は MCP のツールか Action、skill はスキル、workflow は pecot-actions のワークフローのページ
export interface Subject {
  readonly kind: 'product' | 'item' | 'skill' | 'workflow'
  // 製品の名前（targets.json のキー）。スキルは plugins/ の下のディレクトリの名前
  readonly product: string
  readonly name: string
  // エラーに出す主題の種類（product・MCP tool・Action・skill・workflow）
  readonly label: string
  // 製品のディレクトリ（`plugins/<名前>`・`libs/actions`）。product だけが持つ
  readonly root?: string | undefined
}

export interface Scenario {
  readonly name: string
  readonly level: string
  readonly eval: boolean
}

export interface Requirement {
  readonly id: string
  readonly rule: string
  readonly feature: string
  readonly file: string
  // Rule のキーワードの行
  readonly line: number
  readonly subject: Pick<Subject, 'kind' | 'product' | 'name'>
  readonly scenarios: readonly Scenario[]
}

export interface Requirements {
  readonly requirements: readonly Requirement[]
  // 識別子の重複と、載せるページの決まらない Feature の名前。1 件 1 行の `<ファイル>:<行>: ...`
  readonly problems: readonly string[]
}

const REQUIREMENT = /^@(req-[\d_a-z-]+-\d{3,})$/u
const LEVELS = new Set(['component', 'component-integration', 'system-integration', 'system'])
// サイトに載せる配布物の置き場。libs/ の要件は、重複の検査にだけ使う
const DISTRIBUTED = /^(?:plugins|libs\/actions)\//u

interface Found {
  readonly id: string
  readonly tagLine: number
  readonly rule: RuleLike
  readonly feature: string
  readonly scenarios: readonly Scenario[]
}

function names(tags: readonly TagLike[]): string[] {
  return tags.map(tag => tag.name)
}

function levelOf(tags: readonly string[]): string | undefined {
  return tags.find(tag => LEVELS.has(tag.slice(1)))?.slice(1)
}

// テストレベルと @eval は、Scenario・Rule・Feature の順に近いタグを受け継ぐ
function scenarioOf(name: string, own: readonly string[], inherited: readonly string[]): Scenario {
  return { name, level: levelOf(own) ?? levelOf(inherited) ?? '', eval: [...own, ...inherited].includes('@eval') }
}

function collect(file: FeatureFile): Found[] {
  const feature = file.document.feature
  if (feature === undefined) return []
  const found: Found[] = []
  for (const child of feature.children) {
    const rule = child.rule
    if (rule === undefined) continue
    const tag = rule.tags.find(candidate => REQUIREMENT.test(candidate.name))
    const id = tag === undefined ? undefined : REQUIREMENT.exec(tag.name)?.[1]
    if (tag === undefined || id === undefined) continue
    const inherited = [...names(rule.tags), ...names(feature.tags)]
    const scenarios = rule.children.flatMap(item => item.scenario === undefined ? [] : [scenarioOf(item.scenario.name, names(item.scenario.tags), inherited)])
    found.push({ id, tagLine: tag.location.line, rule, feature: feature.name, scenarios })
  }
  return found
}

function describe(subject: Subject): string {
  return subject.kind === 'product' ? `product '${subject.name}'` : `${subject.label} '${subject.name}' of ${subject.product}`
}

// 主題の名前でない Feature の要件は、`.feature` を配置した製品の共通仕様のページに載せる
function productOf(filePath: string, subjects: readonly Subject[]): Subject | undefined {
  return subjects.find(subject => subject.root !== undefined && filePath.startsWith(`${subject.root}/`))
}

// 識別子の付与された Rule を集め、Feature の名前と `.feature` の場所から、載せるページの主題を決める。
// 重複は libs/ を含む全部で見るが、返す要件と主題の検査は plugins/・libs/actions/ だけにする
export function buildRequirements(files: readonly FeatureFile[], subjects: readonly Subject[]): Requirements {
  const seen = new Map<string, { readonly file: string, readonly line: number }>()
  const problems: string[] = []
  const requirements: Requirement[] = []
  for (const file of files) {
    for (const { id, tagLine, rule, feature, scenarios } of collect(file)) {
      const first = seen.get(id)
      if (first === undefined) seen.set(id, { file: file.path, line: tagLine })
      else problems.push(`${file.path}:${String(tagLine)}: requirement id '@${id}' is also used at ${first.file}:${String(first.line)}`)
      if (!DISTRIBUTED.test(file.path)) continue
      const where = `${file.path}:${String(rule.location.line)}`
      const matched = subjects.filter(subject => subject.name === feature)
      const [subject = productOf(file.path, subjects)] = matched
      if (subject === undefined) {
        problems.push(`${where}: Feature '${feature}' of requirement '@${id}' names no product, MCP tool, Action, skill or workflow, and the file is in no product`)
        continue
      }
      if (matched.length > 1) {
        problems.push(`${where}: Feature '${feature}' of requirement '@${id}' names ${String(matched.length)} subjects: ${matched.map(item => describe(item)).join(', ')}`)
        continue
      }
      requirements.push({
        id,
        rule: rule.name,
        feature,
        file: file.path,
        line: rule.location.line,
        subject: { kind: subject.kind, product: subject.product, name: subject.name },
        scenarios,
      })
    }
  }
  return { requirements: requirements.toSorted((a, b) => a.id.localeCompare(b.id)), problems }
}
