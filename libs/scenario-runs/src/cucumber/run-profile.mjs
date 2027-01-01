// usage: node run-profile.mjs <cucumber.mjs> <profile> <tags> [<feature>:<line>]...
import path from 'node:path'
import process from 'node:process'

import { loadConfiguration, runCucumber } from '@cucumber/cucumber/api'

const [config, profile, tags, ...paths] = process.argv.slice(2)
// loadConfiguration は file を cwd に連結するので、絶対パスも cwd からの相対パスにする
const { runConfiguration } = await loadConfiguration({ file: path.relative(process.cwd(), path.resolve(config)), profiles: [profile], provided: { tags } })
// CLI の paths は profile の paths に足されるので、Scenario を選ぶときは profile の paths を置き換える
const sources = paths.length === 0 ? runConfiguration.sources : { ...runConfiguration.sources, paths }
// eval の profile は default と同じ resultsDir を持つので、default だけが Cucumber Messages を書く
const { resultsDir } = runConfiguration.formats.options
const files = profile === 'default' && resultsDir !== undefined
  ? { ...runConfiguration.formats.files, [path.join(path.dirname(resultsDir), 'cucumber-messages/messages.ndjson')]: 'message' }
  : runConfiguration.formats.files
const { success } = await runCucumber({ ...runConfiguration, sources, formats: { ...runConfiguration.formats, files } })
process.exitCode = success ? 0 : 1
