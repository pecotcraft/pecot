import { createRequire } from 'node:module'
import type { TextlintKernelFilterRule } from '@textlint/kernel'
import { moduleInterop } from '@textlint/module-interop'
import type { TextlintFilterRuleReporter } from '@textlint/types'
import { tagAndCommentRangesOf } from './masked-source.js'

// textlint-disable のコメントを読む公式のフィルター。CJS で型定義を同梱しないので、形を確認してから使う。
const FILTER_NAME = 'textlint-filter-rule-comments'
const load = createRequire(import.meta.url)

function isFilterRule(value: unknown): value is TextlintFilterRuleReporter {
  return typeof value === 'function'
}

export function loadFilterRule(name: string): TextlintFilterRuleReporter {
  const raw: unknown = load(name)
  const rule = moduleInterop(raw)
  if (!isFilterRule(rule)) {
    throw new TypeError(`${name} は filter rule ではありません`)
  }
  return rule
}

const HTML_COMMENT = /<!--([\s\S]*?)-->/g

// 公式のフィルターの Html の処理は、閉じていない `<!--` で正規表現の計算量が指数になる。
// Html からコメントを取り出す処理だけをここで行い、本文は公式の Comment の処理に渡す。
function withLinearHtml(rule: TextlintFilterRuleReporter): TextlintFilterRuleReporter {
  return (context, options) => {
    const { Html: _html, ...handlers } = rule(context, options)
    return {
      ...handlers,
      Html(node) {
        for (const match of context.getSource(node).matchAll(HTML_COMMENT)) {
          const start = node.range[0] + match.index
          void handlers.Comment?.({ ...node, type: 'Comment', value: match[1] ?? '', range: [start, start + match[0].length] })
        }
      },
    }
  }
}

// no-unmatched-pair は getSource を使わず AST の raw を読むので、HTML のタグとコメントの中の違反を位置で除く。
const ignoreUnmatchedPairInTagsAndComments: TextlintFilterRuleReporter = context => ({
  Html(node) {
    const ranges = tagAndCommentRangesOf(context.getSource(node))
    for (const { start, end } of ranges) {
      context.shouldIgnore([node.range[0] + start, node.range[0] + end], { ruleId: 'no-unmatched-pair' })
    }
  },
})

const FILTER_RULES: TextlintKernelFilterRule[] = [
  { ruleId: 'comments', rule: withLinearHtml(loadFilterRule(FILTER_NAME)), options: true },
  { ruleId: 'unmatched-pair-in-tags-and-comments', rule: ignoreUnmatchedPairInTagsAndComments, options: true },
]

export function buildFilterRules(): TextlintKernelFilterRule[] {
  return FILTER_RULES
}
