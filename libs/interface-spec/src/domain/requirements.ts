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
  readonly owner: string
  readonly document: DocumentLike
}

export interface Scenario {
  readonly name: string
  readonly level: string
  readonly eval: boolean
}

export interface Requirement {
  readonly id: string
  readonly rule: string
  readonly file: string
  readonly owner: string
  readonly feature: string
  readonly scenarios: readonly Scenario[]
}

export interface Requirements {
  readonly requirements: readonly Requirement[]
  // 識別子の重複。`<ファイル>:<行>: requirement id '@req-NNN' is also used at <ファイル>:<行>`
  readonly problems: readonly string[]
}

const REQUIREMENT = /^@(req-\d{3,})$/u
const LEVELS = new Set(['component', 'component-integration', 'system-integration', 'system'])
// サイトに載せる配布物の置き場。libs/ の要件は、重複の検査にだけ使う
const DISTRIBUTED = /^(?:plugins|actions)\//u

interface Found {
  readonly id: string
  readonly line: number
  readonly requirement: Requirement
}

function names(tags: readonly TagLike[]): string[] {
  return tags.map(tag => tag.name)
}

function scenarioOf(name: string, own: readonly string[], inherited: readonly string[]): Scenario {
  const all = [...own, ...inherited]
  return {
    name,
    level: own.find(tag => LEVELS.has(tag.slice(1)))?.slice(1) ?? inherited.find(tag => LEVELS.has(tag.slice(1)))?.slice(1) ?? '',
    eval: all.includes('@eval'),
  }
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
    const ruleTags = names(rule.tags)
    const featureTags = names(feature.tags)
    const scenarios = rule.children.flatMap(item => item.scenario === undefined
      ? []
      : [scenarioOf(item.scenario.name, names(item.scenario.tags), [...ruleTags, ...featureTags])])
    found.push({
      id,
      line: tag.location.line,
      requirement: { id, rule: rule.name, file: file.path, owner: file.owner, feature: feature.name, scenarios },
    })
  }
  return found
}

// 識別子の付与された Rule を集める。重複は libs/ を含む全部で見るが、返す要件は plugins/・actions/ だけにする
export function buildRequirements(files: readonly FeatureFile[]): Requirements {
  const seen = new Map<string, { readonly file: string, readonly line: number }>()
  const problems: string[] = []
  const requirements: Requirement[] = []
  for (const file of files) {
    for (const { id, line, requirement } of collect(file)) {
      const first = seen.get(id)
      if (first === undefined) seen.set(id, { file: file.path, line })
      else problems.push(`${file.path}:${String(line)}: requirement id '@${id}' is also used at ${first.file}:${String(first.line)}`)
      if (DISTRIBUTED.test(file.path)) requirements.push(requirement)
    }
  }
  return { requirements: requirements.toSorted((a, b) => a.id.localeCompare(b.id)), problems }
}
