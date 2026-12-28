// logs の get-log-events と filter-log-events が使う入力。

import { z } from 'zod'

/**
期間の絞り込み。epoch ミリ秒で、両ツールとも同じ意味を持つ。
*/
export const TIME_RANGE_SHAPE = {
  start_time: z.number().int().optional().describe('Start time (UNIX epoch milliseconds)'),
  end_time: z.number().int().optional().describe('End time (UNIX epoch milliseconds)'),
}
