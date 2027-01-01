/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { REPO_ROOT } from '../../../scenario-runs/features/steps/feature-run.ts'
import type { FeatureRun } from '../../../scenario-runs/features/steps/feature-run.ts'

export const GENERATE = path.join(REPO_ROOT, 'libs/repo/ci/src/test_report/generate.py')

/**
テストレポートを作成する generate-local.py を書く。generate.py の main() を、一時のリポの root と report-lanes.json で呼び出す。結果のディレクトリは world.results
*/
export function writeGenerateWrapper(world: FeatureRun): void {
  mkdirSync(world.fixture, { recursive: true })
  writeFileSync(path.join(world.fixture, 'report-lanes.json'), `${JSON.stringify([{ project: 'sample', target: 'test', results: 'allure-results' }])}\n`)
  writeFileSync(path.join(world.fixture, 'generate-local.py'), [
    'import runpy, sys',
    'from pathlib import Path',
    '',
    'here = Path(__file__).resolve().parent',
    `main = runpy.run_path(${JSON.stringify(GENERATE)})["main"]`,
    'sys.exit(main(["generate.py", "--local", *sys.argv[1:]], root=here.parent, lanes_path=here / "report-lanes.json"))',
    '',
  ].join('\n'))
}
