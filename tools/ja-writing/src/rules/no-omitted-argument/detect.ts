// 連体修飾節の動詞の必要な格のうち、節の中の語と被修飾名詞のどちらも埋めていない格を求める。
// 必要な格は京都大学格フレームの頻度で決め、節の語と被修飾名詞が埋めた格は KNP の格解析による。
import type { CaseFrames, Frame } from './case-frames.ts'
import type { Tag } from '../../text/knp.ts'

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

const CASE_RESULT = /<格解析結果:([^:>]+):[^:>]+:([^>]*)>/u

export function detectOmissions(tags: readonly Tag[], caseFrames: Readonly<CaseFrames>): Omission[] {
  const omissions: Omission[] = []
  for (const [index, tag] of tags.entries()) {
    if (!tag.features.includes('<係:連格>') || !tag.features.includes('<用言:動>')) continue
    const result = CASE_RESULT.exec(tag.features)
    const head = tag.dep
    if (!result || head <= index || head >= tags.length) continue
    const [, predicate = '', slots = ''] = result
    const frames = caseFrames.framesOf(predicate)
    const required = requiredCases(frames)
    // 受身の動詞のニ格は動作主で、Web の文でもほとんど省略されるため外す
    if (/\+ら?れる\//u.test(predicate)) required.delete('ニ')
    const filled = new Set<string>()
    const byHead = new Set<string>()
    for (const slot of slots.split(';')) {
      const [kase = '', kind, , position] = slot.split('/', 4)
      if (kind === undefined || kind === 'U' || position === undefined) continue
      if (Number(position) === head) byHead.add(kase)
      else filled.add(kase)
    }
    const open = CORE_CASES.filter(kase => required.has(kase) && !filled.has(kase))
    // KNP が被修飾名詞を格に当てたときは、被修飾名詞が空いた格の 1 つを埋めるとする。外の関係のときは埋めない
    const isInner = byHead.size > 0 && !byHead.has('外の関係')
    const headCase = isInner ? (open.find(kase => byHead.has(kase)) ?? open[0]) : undefined
    const missing = open.filter(kase => kase !== headCase)
    if (missing.length === 0) continue
    let start = index
    for (let target = tags.at(start - 1)?.dep ?? -1; start > 0 && target >= start && target <= index; target = tags.at(start - 1)?.dep ?? -1) start--
    omissions.push({ tags: [start, head], verb: tag.surface, cases: missing })
  }
  return omissions
}
