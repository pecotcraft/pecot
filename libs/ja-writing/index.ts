// japanese-writing スキルの規則の textlint のプリセット。リポのルートの .textlintrc.json が有効にする。
import noOmittedArgument from './lib/rules/no-omitted-argument/rule.ts'
import noPolysemousVerb from './lib/rules/no-polysemous-verb/rule.ts'

export const rules = {
  'no-omitted-argument': noOmittedArgument,
  'no-polysemous-verb': noPolysemousVerb,
}

export const rulesConfig = {
  'no-omitted-argument': true,
  'no-polysemous-verb': true,
}

export default { rules, rulesConfig }
