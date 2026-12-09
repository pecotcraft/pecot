// hooks project の setupFiles。素の git や子プロセスが、親の GIT_* やプラグインのデータ置き場を継承しないようにする。
import { PLUGIN_ENV_LEAK_KEYS } from './environment.js'

// hook 配下の GIT_DIR で実リポに書くことと、GIT_CONFIG_* の insteadOf で remote の URL が変わることを防ぐ。global と system の設定も読ませない。
for (const name of Object.keys(process.env)) {
  if (name.startsWith('GIT_') || PLUGIN_ENV_LEAK_KEYS.includes(name)) Reflect.deleteProperty(process.env, name)
}
process.env['GIT_CONFIG_GLOBAL'] = '/dev/null'
process.env['GIT_CONFIG_NOSYSTEM'] = '1'
