// 再送と変更の間隔の待機を、すべてのテストで待たずに進める。vitest.config.ts の setupFiles が読み込む。
import { vi } from 'vitest'

import { useFakeDelay } from '../../../../libs/workflow-core/tests/_helpers/fake-delay.js'

vi.mock('node:timers/promises', async () => await import('../../../../libs/workflow-core/tests/_helpers/fake-delay.js'))

useFakeDelay()
