import { COMMON_FULL, ISO_END, ISO_START, PAGING_FULL, type InputCase } from './_input-case.js'

export const inputCase: InputCase = {
  name: 'aws_rds_describe_events',
  minimal: {},
  full: {
    source_identifier: 'db-1',
    source_type: 'db-instance',
    start_time: ISO_START,
    end_time: ISO_END,
    duration: 60,
    event_categories: ['availability', 'failover'],
    ...PAGING_FULL,
    ...COMMON_FULL,
  },
  required: [],
  invalid: {
    'source_type が enum 外': { source_type: 'db-nothing' },
    'duration が 0': { duration: 0 },
    'event_categories が空': { event_categories: [] },
  },
}
