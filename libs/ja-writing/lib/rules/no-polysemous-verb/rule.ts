// 規則「多義的な動詞の使用」。日本語 WordNet の語義（synset）が THRESHOLD 以上の動詞を報告する。
// 文脈で語義が 1 つに定まる動詞も報告するため、書き手が報告ごとに判定する（references/polysemous-verbs.md）。
import type { TxtNode, TxtParentNode } from '@textlint/ast-node-types'
import type { TextlintRuleModule } from '@textlint/types'
import { findResource, missingMessage } from '../../resources.ts'
import { parseKnp, sharedKnp } from '../../text/knp.ts'
import type { Parse, Tag } from '../../text/knp.ts'
import { normalize } from '../../text/normalize.ts'
import { sentencesOf } from '../../text/sentences.ts'
import type { Sentence } from '../../text/sentences.ts'
import { verbsOf } from './verbs.ts'
import type { Verb } from './verbs.ts'
import { openWordNet, sensesOfKeys } from './wordnet.ts'
import type { WordNet } from './wordnet.ts'

export const KNP = 'knp'
export const WORDNET = 'wordnet'
export const THRESHOLD = 9
const MAX_SYNONYMS = 6

export interface Analyzer {
  // 導入先。導入されていなければ undefined
  readonly knp: string | undefined
  readonly wordNet: string | undefined
  readonly parse: Parse
  readonly openWordNet: (root: string) => WordNet
}

export const defaultAnalyzer: Analyzer = {
  get knp() {
    return findResource(KNP)
  },
  get wordNet() {
    return findResource(WORDNET)
  },
  parse: sharedKnp,
  openWordNet,
}

interface Target extends Sentence {
  readonly node: TxtParentNode
}

const UNPARSED = 'KNP could not parse this sentence. Check its verbs yourself.'

// 見出しの「確認+する」は「確認する」と示す
function display(head: string): string {
  return head.replaceAll('+', '')
}

function surfaceOf(tags: readonly Tag[]): string {
  return tags.map(tag => tag.surface).join('')
}

// 語義の見つかった最初の見出しの組と、その語義
function sensesOfVerb(wordNet: Readonly<WordNet>, verb: Readonly<Verb>): { readonly keys: readonly string[], readonly senses: readonly string[] } {
  for (const keys of verb.keys) {
    const senses = sensesOfKeys(wordNet, keys.filter(key => wordNet.sensesOf(key).length > 0))
    if (senses.length > 0) return { keys: keys.filter(key => wordNet.sensesOf(key).length > 0), senses }
  }
  return { keys: [], senses: [] }
}

// 動詞の見出しと異なる見出しで語義を得たときは、その見出しを示す（「やめる」は「止める」「病める」「辞める」）
export function headOf(label: string, keys: readonly string[], count: number): string {
  const entries = keys.map(key => display(key))
  const entry = entries.length === 1 && entries[0] === display(label) ? '' : ` (${entries.length === 1 ? 'entry' : 'entries'}: ${entries.join(', ')})`
  return `The verb "${display(label)}" has ${String(count)} senses in Japanese WordNet${entry}`
}

function synonymsOf(wordNet: Readonly<WordNet>, lemmas: readonly string[], exclude: ReadonlySet<string>): string {
  const synonyms = lemmas
    .filter(lemma => !exclude.has(lemma))
    .map(lemma => ({ name: display(lemma), count: wordNet.sensesOf(lemma).length }))
    .toSorted((left, right) => left.count - right.count || left.name.localeCompare(right.name))
    .slice(0, MAX_SYNONYMS)
  return synonyms.length === 0 ? 'none' : synonyms.map(synonym => `${synonym.name} (${String(synonym.count)})`).join(', ')
}

// 語義の一覧。語義ごとに、日本語の定義と、同義語とその語義の数を並べる
export function sensesText(wordNet: Readonly<WordNet>, senses: readonly string[], keys: readonly string[]): string {
  const exclude = new Set(keys)
  return senses.map((id, index) => {
    const synset = wordNet.synsetOf(id)
    const definition = synset?.definition.trim() ?? ''
    return `${String(index + 1)}. ${definition === '' ? '(no definition)' : definition} [synonyms: ${synonymsOf(wordNet, synset?.lemmas ?? [], exclude)}]`
  }).join('; ')
}

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split('\n').length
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
      const { knp, wordNet: wordNetRoot } = analyzer
      if (knp === undefined || wordNetRoot === undefined) {
        if (knp === undefined) report(document, new RuleError(missingMessage('KNP', KNP)))
        if (wordNetRoot === undefined) report(document, new RuleError(missingMessage('Japanese WordNet', WORDNET)))
        return
      }
      const items = targets.map(target => ({ target, ...normalize(target.text) }))
      const output = await analyzer.parse(knp, items.map(item => item.text))
      const parsed = new Map(parseKnp(output).map(sentence => [sentence.id, sentence.tags]))
      const wordNet = analyzer.openWordNet(wordNetRoot)
      const source = getSource(document)
      // 動詞と検索した見出しの組ごとの、最初の報告の行。2 件目からは、語義の一覧をこの行の報告に任せる
      const firstLines = new Map<string, number>()
      for (const [index, { target, text, origins }] of items.entries()) {
        const tags = parsed.get(index + 1)
        if (!tags) {
          report(target.node, new RuleError(UNPARSED, { padding: locator.range(target.range) }))
          continue
        }
        const rawOrigins = origins.map(position => target.origins.at(position) ?? target.range[0])
        const isAligned = surfaceOf(tags) === text
        for (const verb of verbsOf(tags)) {
          const { keys, senses } = sensesOfVerb(wordNet, verb)
          if (senses.length < THRESHOLD) continue
          // 語が元の文とそろわないときは、文全体を示す。終わりは語の最後の文字の次とし、後ろの除いた空白を含めない
          const [start, last] = isAligned ? [rawOrigins.at(verb.offset), rawOrigins.at(verb.offset + verb.length - 1)] : []
          const range: readonly [number, number] = start === undefined || last === undefined ? target.range : [start, last + 1]
          const head = headOf(verb.label, keys, senses.length)
          const first = [verb.label, ...keys].join('\n')
          const firstLine = firstLines.get(first)
          let message: string
          if (firstLine === undefined) {
            firstLines.set(first, lineOf(source, target.node.range[0] + range[0]))
            message = `${head}: ${sensesText(wordNet, senses, keys)}`
          }
          else {
            message = `${head}. Its senses are listed in the report on line ${String(firstLine)}.`
          }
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
