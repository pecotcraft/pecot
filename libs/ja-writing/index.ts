// japanese-writing スキルの規則の textlint のプリセット。リポのルートの .textlintrc.json が有効にする。
import headingTerms from './src/rules/heading-terms/rule.ts'
import noOmittedArgument from './src/rules/no-omitted-argument/rule.ts'
import noPolysemousVerb from './src/rules/no-polysemous-verb/rule.ts'

export const rules = {
  'no-omitted-argument': noOmittedArgument,
  'heading-terms': headingTerms,
  'no-polysemous-verb': noPolysemousVerb,
}

export const rulesConfig = {
  'no-omitted-argument': true,
  'heading-terms': true,
  'no-polysemous-verb': true,
}

export default { rules, rulesConfig }
