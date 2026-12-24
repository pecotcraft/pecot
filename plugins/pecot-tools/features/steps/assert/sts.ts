/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスはテストダブルの fixture */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { FAKE_AWS_FIXTURE_DIR } from '../../../cli/tests/_helpers/fake-aws.js'
import { installFakeAws, sessionOf } from './session.js'

Given(/^既定のプロファイルに、アカウント `(\d+)` の IAM ユーザー `([\w-]+)`（ユーザー ID は `(\w+)`）の認証情報がある$/, function (this: AssertWorld, account: number, user: string, userId: string) {
  // fixture を固定せず、awscli が受け取ったサブコマンドの名前の fixture を出力させる
  installFakeAws(sessionOf(this))
  const output: unknown = JSON.parse(readFileSync(path.join(FAKE_AWS_FIXTURE_DIR, 'sts-get-caller-identity.stdout'), 'utf8'))
  assert.deepEqual(output, { UserId: userId, Account: String(account), Arn: `arn:aws:iam::${String(account)}:user/${user}` })
})
