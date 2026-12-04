// japanese-writing スキルの規則の textlint のプリセット。リポのルートの .textlintrc.json が有効にする。
import noOmittedArgument from './lib/rules/no-omitted-argument/rule.ts'

export const rules = {
  'no-omitted-argument': noOmittedArgument,
}

export const rulesConfig = {
  'no-omitted-argument': true,
}

export default { rules, rulesConfig }
