import { createRequire } from 'node:module'
import type { TextlintKernelFilterRule } from '@textlint/kernel'
import { moduleInterop } from '@textlint/module-interop'
import type { TextlintFilterRuleReporter } from '@textlint/types'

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

const FILTER_RULES: TextlintKernelFilterRule[] = [{ ruleId: 'comments', rule: loadFilterRule(FILTER_NAME), options: true }]

export function buildFilterRules(): TextlintKernelFilterRule[] {
  return FILTER_RULES
}
