import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'
import { commentSegments } from './directives.js'
import type { Segment } from './scan.js'

// .feature の文を Gherkin の公式のパーサで読み、名前・説明・step の文・コメントを Segment にする。
// doc string と表のセルは、テストが製品に渡す入力なので含めない。

interface Line {
  readonly start: number
  readonly text: string
}

interface Titled {
  readonly location: { readonly line: number }
  readonly keyword: string
  readonly name: string
  readonly description: string
}

interface StepNode {
  readonly location: { readonly line: number }
  readonly keyword: string
  readonly text: string
}

interface ScenarioNode extends Titled {
  readonly steps: readonly StepNode[]
  readonly examples?: readonly Titled[]
}

interface ChildNode {
  readonly rule?: RuleNode
  readonly background?: ScenarioNode
  readonly scenario?: ScenarioNode
}

interface RuleNode extends Titled {
  readonly children: readonly ChildNode[]
}

function linesOf(text: string): readonly Line[] {
  const lines: Line[] = []
  let start = 0
  for (const raw of text.split('\n')) {
    lines.push({ start, text: raw.replace(/\r$/, '') })
    start += raw.length + 1
  }
  return lines
}

// 行の中で、from より後ろの value の位置。見つからなければ Segment を作らない。
function segmentIn(line: Line | undefined, value: string, from: number): readonly Segment[] {
  const index = line === undefined || value === '' ? -1 : line.text.indexOf(value, from)
  return line === undefined || index === -1 ? [] : [{ start: line.start + index, end: line.start + index + value.length }]
}

function nameOf(lines: readonly Line[], node: Titled): readonly Segment[] {
  const line = lines[node.location.line - 1]
  const keyword = line?.text.indexOf(node.keyword) ?? -1
  const colon = keyword === -1 ? -1 : (line?.text.indexOf(':', keyword + node.keyword.length) ?? -1)
  return colon === -1 ? [] : segmentIn(line, node.name, colon + 1)
}

function isComment(line: Line): boolean {
  return line.text.trimStart().startsWith('#')
}

// パーサは説明の行を、字下げを残したまま改行でつなぎ、間のコメントの行を除く。
// キーワードの行より後ろで同じ行の並びを探し、コメントの行で分けた Segment を返す。
function descriptionOf(lines: readonly Line[], node: Titled): readonly Segment[] {
  if (node.description === '') {
    return []
  }
  const wanted = node.description.split('\n')
  const candidates = lines.slice(node.location.line).filter(line => !isComment(line))
  const first = candidates.findIndex((_, index) => wanted.every((text, offset) => candidates[index + offset]?.text === text))
  const from = candidates.at(first)
  const to = candidates[first + wanted.length - 1]
  if (first === -1 || from === undefined || to === undefined) {
    return []
  }
  const runs: Line[][] = [[]]
  const block = lines.slice(lines.indexOf(from), lines.indexOf(to) + 1)
  for (const line of block) {
    if (isComment(line)) {
      runs.push([])
    }
    else {
      runs.at(-1)?.push(line)
    }
  }
  return runs.flatMap((run) => {
    const last = run.at(-1)
    return last === undefined ? [] : { start: run[0]?.start ?? 0, end: last.start + last.text.length }
  })
}

function stepOf(lines: readonly Line[], step: StepNode): readonly Segment[] {
  const line = lines[step.location.line - 1]
  const keyword = line?.text.indexOf(step.keyword.trimEnd()) ?? -1
  return keyword === -1 ? [] : segmentIn(line, step.text, keyword + step.keyword.trimEnd().length)
}

function titledOf(lines: readonly Line[], node: Titled): readonly Segment[] {
  return [...nameOf(lines, node), ...descriptionOf(lines, node)]
}

function stepsOf(lines: readonly Line[], node: ScenarioNode): readonly Segment[] {
  const examples = (node.examples ?? []).flatMap(example => titledOf(lines, example))
  return [...titledOf(lines, node), ...node.steps.flatMap(step => stepOf(lines, step)), ...examples]
}

function childrenOf(lines: readonly Line[], node: RuleNode): readonly Segment[] {
  return node.children.flatMap((child): readonly Segment[] => {
    if (child.rule !== undefined) {
      return [...titledOf(lines, child.rule), ...childrenOf(lines, child.rule)]
    }
    const body = child.background ?? child.scenario
    return body === undefined ? [] : stepsOf(lines, body)
  })
}

// コメントは行の頭の `#` から始まる行だけ。`#` と直後の空白を除いた本文を 1 行ずつ Segment にする。
function commentOf(text: string, lines: readonly Line[], line: number): readonly Segment[] {
  const target = lines[line - 1]
  const marker = target?.text.indexOf('#') ?? -1
  if (target === undefined || marker === -1) {
    return []
  }
  const body = target.text.slice(marker + 1).trim()
  return segmentIn(target, body, marker + 1).flatMap(segment => commentSegments(text, segment))
}

export function gherkinStrings(text: string): readonly Segment[] {
  const document = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher()).parse(text)
  const lines = linesOf(text)
  const feature = document.feature
  const body = feature === undefined ? [] : [...titledOf(lines, feature), ...childrenOf(lines, feature)]
  return [...body, ...document.comments.flatMap(comment => commentOf(text, lines, comment.location.line))].toSorted((a, b) => a.start - b.start)
}
