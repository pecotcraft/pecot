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
  readonly description: string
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

// サイトのページの主題。product は製品の共通仕様、item は MCP のツールか Action、skill はスキルのページ。
// workflow は pecot-actions のワークフロー、project は「開発者向け」のページ
export interface Subject {
  readonly kind: 'product' | 'item' | 'skill' | 'workflow' | 'project'
  // 製品の名前（targets.json のキー）。スキルは plugins/ の下のディレクトリの名前、project は project.json の name
  readonly product: string
  readonly name: string
  // エラーに出す主題の種類（product・MCP tool・Action・skill・workflow・project）
  readonly label: string
  // 製品か project のディレクトリ。product と project だけが持つ
  readonly root?: string | undefined
}

export interface Scenario {
  readonly name: string
  readonly level: string
  readonly eval: boolean
}

// 非機能要件の項目。w-active のスキルの requirement-items.md の「非機能要件」の表と同じにする（tests/requirements.test.ts で比較する）
export const NON_FUNCTIONAL_FEATURES: ReadonlySet<string> = new Set([
  'ユーザビリティ及びアクセシビリティ', 'システム方式', '規模', '性能', '信頼性', '拡張性',
  '上位互換性', '中立性', '継続性', '情報セキュリティ', '情報システム稼働環境', 'データマネジメント',
  'テスト', '移行', '引継ぎ', '教育', '運用', '保守',
])

export interface Requirement {
  readonly id: string
  readonly rule: string
  readonly feature: string
  // 要件の種類。Feature の名前が非機能要件の項目なら non-functional にする
  readonly category: 'functional' | 'non-functional'
  readonly file: string
  // Rule のキーワードの行
  readonly line: number
  readonly subject: Pick<Subject, 'kind' | 'product' | 'name'>
  readonly scenarios: readonly Scenario[]
}

// `Feature:` の下の説明文。段落の間は空行 1 つにする
export interface FeatureDescription {
  readonly name: string
  readonly description: string
  readonly subject: Pick<Subject, 'kind' | 'product' | 'name'>
}

export interface Requirements {
  readonly requirements: readonly Requirement[]
  // 説明文のある Feature のうち、名前がサイトのページの主題と一致するものと、project に配置したもの
  readonly features: readonly FeatureDescription[]
  // 識別子の重複と、載せるページの決まらない Feature の名前。1 件 1 行の `<ファイル>:<行>: ...`
  readonly problems: readonly string[]
}

// <製品の表記か project の名前>-<適用する範囲>-<機能>-<番号>。変更前の形の req-<ファイル名>-<番号> は、リリース済みのタグの要件だけにある
const REQUIREMENT = /^@((?:req-[\d_a-z-]+|[A-Z_]+-[A-Z]+-[\dA-Z_]+)-\d{3,})$/u
const LEVELS = new Set(['component', 'component-integration', 'system-integration', 'system'])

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

// `.feature` を配置した製品か project。入れ子なら、`.feature` に最も近いディレクトリのものにする
function ownerOf(filePath: string, subjects: readonly Subject[]): Subject | undefined {
  const depth = (subject: Subject): number => subject.root?.length ?? 0
  const [nearest] = subjects
    .filter(subject => subject.root !== undefined && filePath.startsWith(`${subject.root}/`))
    .toSorted((a, b) => depth(b) - depth(a))
  return nearest
}

// 英語の行の間の改行だけを空白にし、日本語の行はそのままつなぐ
const ENGLISH_BREAK = /(?<=\p{ASCII})\n(?=\p{ASCII})/gu

// `Feature:` の下の説明文を、行の字下げを除いた段落にする。説明文が無ければ空文字を返す
export function descriptionOf(document: DocumentLike): string {
  const text = (document.feature?.description ?? '').split('\n').map(line => line.trim()).join('\n').trim()
  return text.split(/\n{2,}/u).map(paragraph => paragraph.replaceAll(ENGLISH_BREAK, ' ').replaceAll('\n', '')).join('\n\n')
}

// 説明文を表示するページの主題。どのページの名前でもない Feature は、project のページの Feature の名前の見出しの下に表示する
function describedSubject({ path, document }: FeatureFile, subjects: readonly Subject[]): FeatureDescription['subject'] | undefined {
  const name = document.feature?.name ?? ''
  const matched = subjects.find(candidate => candidate.kind !== 'project' && candidate.name === name)
  if (matched !== undefined) return { kind: matched.kind, product: matched.product, name }
  const owner = ownerOf(path, subjects)
  return owner?.kind === 'project' ? { kind: 'project', product: owner.product, name } : undefined
}

function describedFeatures(files: readonly FeatureFile[], subjects: readonly Subject[]): FeatureDescription[] {
  return files.flatMap((file) => {
    const description = descriptionOf(file.document)
    const subject = describedSubject(file, subjects)
    return description === '' || subject === undefined ? [] : { name: subject.name, description, subject }
  })
}

// 識別子の付与された Rule を集め、Feature の名前と `.feature` の場所から、載せるページの主題を決める
export function buildRequirements(files: readonly FeatureFile[], subjects: readonly Subject[]): Requirements {
  const seen = new Map<string, { readonly file: string, readonly line: number }>()
  const problems: string[] = []
  const requirements: Requirement[] = []
  for (const file of files) {
    for (const { id, tagLine, rule, feature, scenarios } of collect(file)) {
      const first = seen.get(id)
      if (first === undefined) seen.set(id, { file: file.path, line: tagLine })
      else problems.push(`${file.path}:${String(tagLine)}: requirement id '@${id}' is also used at ${first.file}:${String(first.line)}`)
      const where = `${file.path}:${String(rule.location.line)}`
      const matched = subjects.filter(subject => subject.kind !== 'project' && subject.name === feature)
      const [subject = ownerOf(file.path, subjects)] = matched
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
        category: NON_FUNCTIONAL_FEATURES.has(feature) ? 'non-functional' : 'functional',
        file: file.path,
        line: rule.location.line,
        subject: { kind: subject.kind, product: subject.product, name: subject.name },
        scenarios,
      })
    }
  }
  return {
    requirements: requirements.toSorted((a, b) => a.id.localeCompare(b.id)),
    features: describedFeatures(files, subjects),
    problems,
  }
}
