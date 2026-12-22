// 規則「連体修飾節での項の省略の禁止」。連体修飾節の動詞の必要な格を、節の中の語と被修飾名詞のどちらも埋めていない箇所を報告する。
// 候補には誤検出があるため、書き手が候補ごとに判定する（.claude/skills/japanese-writing/references/omitted-argument-check.md）。
import path from 'node:path'
import type { TxtNode, TxtParentNode } from '@textlint/ast-node-types'
import type { TextlintRuleModule } from '@textlint/types'
import { findResource, missingMessage } from '../../resources.ts'
import { sentencesOf } from '../../text/sentences.ts'
import type { Sentence } from '../../text/sentences.ts'
import { openCaseFrames } from './case-frames.ts'
import type { CaseFrames } from './case-frames.ts'
import { detectOmissions } from './detect.ts'
import { parseKnp, sharedKnp } from '../../text/knp.ts'
import type { Tag } from '../../text/knp.ts'
import { normalize } from '../../text/normalize.ts'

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
  parse: sharedKnp,
  caseFrames: root => openCaseFrames(path.join(root, 'share', 'knp', 'dict', 'ebcf')),
}

interface Target extends Sentence {
  readonly node: TxtParentNode
}

// 報告の文の語句から、両端の括弧と句読点を除く
function trimSymbols(text: string): string {
  return text.replaceAll(/^[\p{P}\s]+|[\p{P}\s]+$/gu, '')
}

const UNPARSED = 'KNP could not parse this sentence. Check its noun-modifying clauses yourself.'

// 格の一覧を「the ヲ-case argument」「the ガ- and ヲ-case arguments」の形にする
export function casesOf(cases: readonly string[]): string {
  const last = cases.at(-1) ?? ''
  return cases.length > 1 ? `the ${cases.slice(0, -1).map(kase => `${kase}-`).join(', ')} and ${last}-case arguments` : `the ${last}-case argument`
}

function surfaceOf(tags: readonly Tag[]): string {
  return tags.map(tag => tag.surface).join('')
}

export function createRule(analyzer: Readonly<Analyzer>): TextlintRuleModule {
  return (context) => {
    const { Syntax, RuleError, report, locator, getSource } = context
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
        const rawOrigins = origins.map(position => target.origins.at(position) ?? target.range[0])
        const tags = parsed.get(index + 1)
        if (!tags) {
          report(target.node, new RuleError(UNPARSED, { padding: locator.range(target.range) }))
          continue
        }
        const isAligned = surfaceOf(tags) === text
        for (const omission of detectOmissions(tags, caseFrames)) {
          const [first, last] = omission.tags
          // 被修飾名詞は、後ろの助詞と記号を除く
          const head = tags.at(last)
          const phrase = surfaceOf(tags.slice(first, last)) + (head ? head.surface.slice(0, head.contentLength) : '')
          const offset = surfaceOf(tags.slice(0, first)).length
          // 語が元の文とそろわないときは、文全体を示し、語句は KNP の表層で示す
          // 終わりは、語句の次の文字の位置とする。インラインコードの中の位置は、raw とずれるため
          const [start, end] = isAligned ? [rawOrigins.at(offset), rawOrigins.at(offset + phrase.length) ?? target.range[1]] : []
          const range: readonly [number, number] = start === undefined || end === undefined ? target.range : [start, end]
          const quoted = start === undefined ? phrase.normalize('NFKC') : getSource(target.node).slice(...range).replaceAll(/\s*\n\s*/gu, '')
          const message = `The noun-modifying clause "${trimSymbols(quoted)}" omits ${casesOf(omission.cases)} of the verb "${trimSymbols(omission.verb.normalize('NFKC'))}".`
          report(target.node, new RuleError(message, { padding: locator.range(range) }))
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
