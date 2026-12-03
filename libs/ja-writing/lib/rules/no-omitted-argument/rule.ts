// 規則「連体修飾節での項の省略の禁止」。連体修飾節の動詞の必要な格を、節の中の語と被修飾名詞のどちらも埋めていない箇所を報告する。
// 候補には誤検出があるため、書き手が候補ごとに判定する（.claude/skills/japanese-writing/references/omitted-argument-check.md）。
import path from 'node:path'
import type { TxtNode, TxtParentNode } from '@textlint/ast-node-types'
import type { TextlintRuleModule } from '@textlint/types'
import { findResource, missingMessage } from '../../resources.ts'
import { sentencesOf } from '../../text/sentences.ts'
import { openCaseFrames } from './case-frames.ts'
import type { CaseFrames } from './case-frames.ts'
import { detectOmissions } from './detect.ts'
import { parseKnp, runKnp } from './knp.ts'
import type { Tag } from './knp.ts'
import { normalize } from './normalize.ts'

export const RESOURCE = 'knp'

export interface Analyzer {
  // 導入先。導入されていなければ undefined
  readonly root: string | undefined
  readonly parse: (root: string, sentences: readonly string[]) => Promise<string>
  readonly caseFrames: (root: string) => CaseFrames
}

export const defaultAnalyzer: Analyzer = {
  get root() {
    return findResource(RESOURCE)
  },
  parse: runKnp,
  caseFrames: root => openCaseFrames(path.join(root, 'share', 'knp', 'dict', 'ebcf')),
}

interface Target {
  readonly node: TxtParentNode
  readonly text: string
  readonly range: readonly [number, number]
}

function surfaceOf(tags: readonly Tag[]): string {
  return tags.map(tag => tag.surface).join('')
}

export function createRule(analyzer: Readonly<Analyzer>): TextlintRuleModule {
  return (context) => {
    const { Syntax, RuleError, report, locator } = context
    const targets: Target[] = []
    const collect = (node: TxtParentNode): void => {
      for (const sentence of sentencesOf(node)) targets.push({ node, ...sentence })
    }
    const analyze = async (document: TxtNode): Promise<void> => {
      if (targets.length === 0) return
      const root = analyzer.root
      if (root === undefined) {
        report(document, new RuleError(missingMessage('KNP', RESOURCE)))
        return
      }
      const items = targets.map(target => ({ target, ...normalize(target.text) }))
      const output = await analyzer.parse(root, items.map(item => item.text))
      const parsed = new Map(parseKnp(output).map(sentence => [sentence.id, sentence.tags]))
      const caseFrames = analyzer.caseFrames(root)
      for (const [index, { target, text, origins }] of items.entries()) {
        const tags = parsed.get(index + 1)
        if (!tags) {
          report(target.node, new RuleError('KNP が解析できなかった文です。この文の連体修飾節を確かめてください。', { padding: locator.range(target.range) }))
          continue
        }
        const isAligned = surfaceOf(tags) === text
        for (const omission of detectOmissions(tags, caseFrames)) {
          const [first, last] = omission.tags
          const phrase = surfaceOf(tags.slice(first, last + 1))
          const offset = surfaceOf(tags.slice(0, first)).length
          // 語が元の文とそろわないときは、文全体を示す
          const [start = 0, end = target.range[1] - target.range[0] - 1] = isAligned ? [origins.at(offset), origins.at(offset + phrase.length - 1)] : []
          const message = `連体修飾節「${phrase.normalize('NFKC')}」の動詞「${omission.verb.normalize('NFKC')}」の${omission.cases.join('・')}格が記載されていません。`
          report(target.node, new RuleError(message, { padding: locator.range([target.range[0] + start, target.range[0] + end + 1]) }))
        }
      }
    }
    return {
      [Syntax.Paragraph]: collect,
      [Syntax.Header]: collect,
      [Syntax.TableCell]: collect,
      [Syntax.DocumentExit]: analyze,
    }
  }
}

export default createRule(defaultAnalyzer)
