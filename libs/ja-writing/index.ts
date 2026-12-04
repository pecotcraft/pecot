// japanese-writing スキルの規則の textlint のプリセット。リポのルートの .textlintrc.json が有効にする。
import headingTerms from './lib/rules/heading-terms/rule.ts'
import noOmittedArgument from './lib/rules/no-omitted-argument/rule.ts'

export const rules = {
  'no-omitted-argument': noOmittedArgument,
  'heading-terms': headingTerms,
}

export const rulesConfig = {
  'no-omitted-argument': true,
  'heading-terms': true,
}

export default { rules, rulesConfig }
