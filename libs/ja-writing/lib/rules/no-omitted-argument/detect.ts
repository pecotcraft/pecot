// 連体修飾節の動詞の必要な格のうち、節の中の語と被修飾名詞のどちらも埋めていない格を求める。
// 内の関係・外の関係の区別は寺村秀夫「連体修飾のシンタクスと意味」、格と用例は京都大学格フレームによる。
import type { CaseFrames, Frame } from './case-frames.ts'
import type { Tag } from './knp.ts'

type CoreCase = 'ガ' | 'ヲ' | 'ニ'
export const CORE_CASES: readonly CoreCase[] = ['ガ', 'ヲ', 'ニ']
// 必要な格は、ガ・ヲ・ニ・デ・トのうち最も多い格の頻度に対する、この割合以上の格
const REQUIRED_RATIO = 0.5
const COUNTED_CASES: readonly string[] = [...CORE_CASES, 'デ', 'ト']

export interface Omission {
  // 連体修飾節と被修飾名詞の、基本句の範囲（両端を含む）
  readonly tags: readonly [number, number]
  readonly verb: string
  readonly cases: readonly CoreCase[]
}

function frequency(examples: readonly string[]): number {
  let total = 0
  for (const example of examples) {
    const count = example.slice(example.lastIndexOf(':') + 1)
    if (/^\d+$/u.test(count)) total += Number(count)
  }
  return total
}

export function requiredCases(frames: ReadonlyMap<string, Frame>): Set<CoreCase> {
  const totals = new Map<string, number>()
  for (const [id, frame] of frames) {
    if (!id.includes(':動')) continue
    for (const kase of COUNTED_CASES) {
      const examples = frame.get(kase)
      if (examples) totals.set(kase, (totals.get(kase) ?? 0) + frequency(examples))
    }
  }
  const max = Math.max(0, ...totals.values())
  return new Set(CORE_CASES.filter(kase => max > 0 && (totals.get(kase) ?? 0) >= REQUIRED_RATIO * max))
}

const CASE_RESULT = /<格解析結果:([^:>]+):([^:>]+):([^>]*)>/u
const NORMALIZED = /<正規化代表表記:([^>]+)>/u

// 被修飾名詞が、選ばれた用法のその格の用例にあれば、その格を埋めるとする。格フレームに無い語は埋めるとする。
function isFilledBy(caseFrames: Readonly<CaseFrames>, frame: Frame | undefined, kase: string, tag: Readonly<Tag>): boolean {
  const normalized = NORMALIZED.exec(tag.features)?.[1]
  if (normalized === undefined) return true
  const ids = new Set(caseFrames.idsOf(normalized.split('?', 1)[0] ?? normalized))
  if (ids.size === 0) return true
  return (frame?.get(kase) ?? []).some((example) => {
    const key = example.slice(0, example.lastIndexOf(':'))
    return key.replaceAll('?', '+').split('+').some(id => ids.has(id))
  })
}

// 被修飾名詞が「の」で次の名詞に続くときは、次の名詞もたどる
function headChain(tags: readonly Tag[], head: number): number[] {
  const chain = [head]
  for (let current = tags.at(head); current?.features.includes('<係:ノ格>') && current.dep > (chain.at(-1) ?? head); current = tags.at(current.dep)) {
    chain.push(current.dep)
  }
  return chain
}

export function detectOmissions(tags: readonly Tag[], caseFrames: Readonly<CaseFrames>): Omission[] {
  const omissions: Omission[] = []
  for (const [index, tag] of tags.entries()) {
    if (!tag.features.includes('<係:連格>') || !tag.features.includes('<用言:動>')) continue
    const result = CASE_RESULT.exec(tag.features)
    const head = tag.dep
    if (!result || head <= index || head >= tags.length) continue
    const [, predicate = '', frameId = '', slots = ''] = result
    const frames = caseFrames.framesOf(predicate)
    const required = requiredCases(frames)
    // 受身の動詞のニ格は動作主で、Web の文でもほとんど省略されるため外す
    if (/\+ら?れる\//u.test(predicate)) required.delete('ニ')
    const filled = new Set<string>()
    for (const slot of slots.split(';')) {
      const [kase = '', kind, , position] = slot.split('/', 4)
      if (kind === undefined || kind === 'U' || position === undefined || Number(position) === head) continue
      filled.add(kase)
    }
    const frame = frames.get(`${predicate}:${frameId}`)
    const open = CORE_CASES.filter(kase => required.has(kase) && !filled.has(kase))
    const heads = headChain(tags, head).map(position => tags.at(position)).filter(candidate => candidate !== undefined)
    const byHead = open.find(kase => heads.some(candidate => isFilledBy(caseFrames, frame, kase, candidate)))
    const missing = open.filter(kase => kase !== byHead)
    if (missing.length === 0) continue
    let start = index
    for (let target = tags.at(start - 1)?.dep ?? -1; start > 0 && target >= start && target <= index; target = tags.at(start - 1)?.dep ?? -1) start--
    omissions.push({ tags: [start, head], verb: tag.surface, cases: missing })
  }
  return omissions
}
