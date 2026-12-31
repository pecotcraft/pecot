import { accountRegion, RESOURCE_PREFIX } from './aws-profiles.js'

export interface Operation {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
}

const REGION = 'ap-northeast-1'
const PAGE = { max_items: 1, starting_token: 'token-1' }

/**
AWS のすべての操作の、任意の入力もすべて指定した入力
*/
export const OPERATIONS_WITH_ALL_INPUTS: readonly Operation[] = [
  { name: 'aws_sts_get_caller_identity', input: {} },
  { name: 'aws_lambda_list_functions', input: { ...PAGE } },
  { name: 'aws_lambda_get_function_configuration', input: { function_name: 'no-such-function', qualifier: '1' } },
  { name: 'aws_lambda_list_event_source_mappings', input: { event_source_arn: 'arn:aws:sqs:ap-northeast-1:123456789012:no-such-queue', function_name: 'no-such-function', ...PAGE } },
  { name: 'aws_logs_describe_log_groups', input: { log_group_name_prefix: '/aws/lambda/', ...PAGE } },
  { name: 'aws_logs_describe_log_streams', input: { log_group_name: 'no-such-group', log_stream_name_prefix: '2026/09', order_by: 'LastEventTime', descending: true, ...PAGE } },
  { name: 'aws_logs_get_log_events', input: { log_group_name: 'no-such-group', log_stream_name: 'no-such-stream', start_time: 1_756_684_800_000, end_time: 1_756_688_400_000, limit: 1, next_token: 'f/00000000000000000000000000000000000000000000000000000000', start_from_head: true } },
  { name: 'aws_logs_filter_log_events', input: { log_group_name: 'no-such-group', log_stream_names: ['a', 'b'], filter_pattern: 'ERROR', start_time: 1_756_684_800_000, end_time: 1_756_688_400_000, ...PAGE } },
  { name: 'aws_cloudwatch_get_metric_statistics', input: { namespace: 'AWS/SQS', metric_name: 'NumberOfMessagesSent', dimensions: [{ name: 'QueueName', value: 'no-such-queue' }], start_time: '2026-09-01T00:00:00Z', end_time: '2026-09-01T01:00:00Z', period: 300, statistics: ['Sum', 'Average'], unit: 'Count' } },
  { name: 'aws_sqs_list_queues', input: { queue_name_prefix: 'no-such', ...PAGE } },
  { name: 'aws_sqs_get_queue_attributes', input: { queue_url: 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/no-such-queue', attribute_names: ['All'] } },
  { name: 'aws_athena_start_query_execution', input: { query_string: 'SELECT 1', work_group: 'primary', database: 'analytics', catalog: 'awsdatacatalog', output_location: 's3://no-such-bucket/results/' } },
  { name: 'aws_athena_get_query_execution', input: { query_execution_id: 'b1c2d3e4' } },
  { name: 'aws_athena_get_query_results', input: { query_execution_id: 'b1c2d3e4', ...PAGE } },
  { name: 'aws_s3_ls', input: { s3_uri: 's3://no-such-bucket/prefix/' } },
  { name: 'aws_rds_describe_events', input: { source_identifier: 'no-such-instance', source_type: 'db-instance', start_time: '2026-09-01T00:00:00Z', end_time: '2026-09-01T01:00:00Z', event_categories: ['availability'], ...PAGE } },
  { name: 'aws_rds_describe_db_clusters', input: { db_cluster_identifier: 'no-such-cluster', ...PAGE } },
  { name: 'aws_rds_describe_db_instances', input: { db_instance_identifier: 'no-such-instance', ...PAGE } },
  { name: 'aws_scheduler_list_schedules', input: { group_name: 'default', name_prefix: 'no-such', state: 'ENABLED', ...PAGE } },
  { name: 'aws_scheduler_get_schedule', input: { name: 'no-such-schedule', group_name: 'default' } },
  // image_ids と starting_token は同時に指定できない
  { name: 'aws_ecr_describe_images', input: { repository_name: 'no-such-repository', registry_id: '123456789012', image_ids: [{ image_tag: 'latest' }], tag_status: 'TAGGED', max_items: 1 } },
  { name: 'aws_ec2_describe_instances', input: { instance_ids: ['i-0a1b2c3d4e5f60718'], filters: [{ name: 'instance-state-name', values: ['running', 'stopped'] }], ...PAGE } },
].map(({ name, input }) => ({ name, input: { ...input, region: REGION } }))

/**
AWS のすべての操作の、必須の入力だけを指定した入力
*/
export const OPERATIONS_WITH_REQUIRED_INPUTS: readonly Operation[] = [
  { name: 'aws_sts_get_caller_identity', input: {} },
  { name: 'aws_lambda_list_functions', input: {} },
  { name: 'aws_lambda_get_function_configuration', input: { function_name: 'order-notifier' } },
  { name: 'aws_lambda_list_event_source_mappings', input: {} },
  { name: 'aws_logs_describe_log_groups', input: {} },
  { name: 'aws_logs_describe_log_streams', input: { log_group_name: '/aws/lambda/order-notifier' } },
  { name: 'aws_logs_get_log_events', input: { log_group_name: '/aws/lambda/order-notifier', log_stream_name: 'stream-1' } },
  { name: 'aws_logs_filter_log_events', input: { log_group_name: '/aws/lambda/order-notifier' } },
  { name: 'aws_cloudwatch_get_metric_statistics', input: { namespace: 'AWS/SQS', metric_name: 'NumberOfMessagesSent', start_time: '2026-09-01T00:00:00Z', end_time: '2026-09-01T01:00:00Z', period: 300, statistics: ['Sum'] } },
  { name: 'aws_sqs_list_queues', input: {} },
  { name: 'aws_sqs_get_queue_attributes', input: { queue_url: 'https://sqs.ap-northeast-1.amazonaws.com/123456789012/order-queue' } },
  { name: 'aws_athena_start_query_execution', input: { query_string: 'SELECT 1' } },
  { name: 'aws_athena_get_query_execution', input: { query_execution_id: 'b1c2d3e4' } },
  { name: 'aws_athena_get_query_results', input: { query_execution_id: 'b1c2d3e4' } },
  { name: 'aws_s3_ls', input: {} },
  { name: 'aws_rds_describe_events', input: {} },
  { name: 'aws_rds_describe_db_clusters', input: {} },
  { name: 'aws_rds_describe_db_instances', input: {} },
  { name: 'aws_scheduler_list_schedules', input: {} },
  { name: 'aws_scheduler_get_schedule', input: { name: 'daily-report' } },
  { name: 'aws_ecr_describe_images', input: { repository_name: 'order-api' } },
  { name: 'aws_ec2_describe_instances', input: {} },
]

/**
件数を制限できるすべての操作の、1 件に制限した入力
*/
export const OPERATIONS_LIMITED_TO_ONE: readonly Operation[] = [
  { name: 'aws_athena_get_query_results', input: { query_execution_id: 'b1c2d3e4' } },
  { name: 'aws_ec2_describe_instances', input: {} },
  { name: 'aws_ecr_describe_images', input: { repository_name: 'order-api' } },
  { name: 'aws_lambda_list_event_source_mappings', input: {} },
  { name: 'aws_lambda_list_functions', input: {} },
  { name: 'aws_logs_describe_log_groups', input: {} },
  { name: 'aws_logs_describe_log_streams', input: { log_group_name: '/aws/lambda/order-notifier' } },
  { name: 'aws_logs_filter_log_events', input: { log_group_name: '/aws/lambda/order-notifier' } },
  { name: 'aws_rds_describe_db_clusters', input: {} },
  { name: 'aws_rds_describe_db_instances', input: {} },
  { name: 'aws_rds_describe_events', input: {} },
  { name: 'aws_scheduler_list_schedules', input: {} },
  { name: 'aws_sqs_list_queues', input: {} },
].map(({ name, input }) => ({ name, input: { ...input, max_items: 1 } }))

function accountQueueUrl(account: string, queue: string): string {
  return `https://sqs.${accountRegion()}.amazonaws.com/${account}/${queue}`
}

/**
テスト用アカウントの、Athena のクエリの結果のバケット
*/
export function accountBucketUri(account: string): string {
  return `s3://${RESOURCE_PREFIX}athena-${account}-${accountRegion()}/`
}

/**
テスト用アカウントにあるリソースを指定した、AWS のすべての操作の入力。Athena のクエリの状態と結果の ID は、クエリの開始の結果から補う
*/
export function operationsOnAccount(account: string, now: Readonly<Date>): readonly Operation[] {
  const functionName = `${RESOURCE_PREFIX}function`
  const logGroup = `${RESOURCE_PREFIX}logs`
  return [
    { name: 'aws_lambda_list_functions', input: { max_items: 10 } },
    { name: 'aws_lambda_get_function_configuration', input: { function_name: functionName } },
    { name: 'aws_lambda_list_event_source_mappings', input: { function_name: functionName } },
    { name: 'aws_logs_describe_log_groups', input: { log_group_name_prefix: RESOURCE_PREFIX } },
    { name: 'aws_logs_describe_log_streams', input: { log_group_name: logGroup } },
    { name: 'aws_logs_get_log_events', input: { log_group_name: logGroup, log_stream_name: `${RESOURCE_PREFIX}stream` } },
    { name: 'aws_logs_filter_log_events', input: { log_group_name: logGroup } },
    {
      name: 'aws_cloudwatch_get_metric_statistics',
      input: {
        namespace: 'AWS/Lambda',
        metric_name: 'Invocations',
        dimensions: [{ name: 'FunctionName', value: functionName }],
        start_time: new Date(now.getTime() - 60 * 60 * 1000).toISOString(),
        end_time: now.toISOString(),
        period: 300,
        statistics: ['Sum'],
      },
    },
    { name: 'aws_sqs_list_queues', input: { queue_name_prefix: RESOURCE_PREFIX } },
    { name: 'aws_sqs_get_queue_attributes', input: { queue_url: accountQueueUrl(account, `${RESOURCE_PREFIX}queue`) } },
    { name: 'aws_athena_start_query_execution', input: { query_string: 'SELECT 1', work_group: `${RESOURCE_PREFIX}workgroup` } },
    { name: 'aws_athena_get_query_execution', input: {} },
    { name: 'aws_athena_get_query_results', input: {} },
    { name: 'aws_s3_ls', input: { s3_uri: accountBucketUri(account) } },
    { name: 'aws_rds_describe_events', input: { duration: 60 } },
    { name: 'aws_rds_describe_db_clusters', input: {} },
    { name: 'aws_rds_describe_db_instances', input: {} },
    { name: 'aws_scheduler_list_schedules', input: { name_prefix: RESOURCE_PREFIX } },
    { name: 'aws_scheduler_get_schedule', input: { name: `${RESOURCE_PREFIX}schedule` } },
    { name: 'aws_ecr_describe_images', input: { repository_name: `${RESOURCE_PREFIX}repository` } },
    { name: 'aws_ec2_describe_instances', input: { max_items: 10 } },
  ]
}

/**
テスト用アカウントに存在しない名前を指定した、名前でリソースを指定する操作の入力
*/
export function operationsOnMissingNames(account: string): readonly Operation[] {
  const missing = `${RESOURCE_PREFIX}missing`
  return [
    { name: 'aws_lambda_get_function_configuration', input: { function_name: missing } },
    { name: 'aws_logs_describe_log_streams', input: { log_group_name: missing } },
    { name: 'aws_sqs_get_queue_attributes', input: { queue_url: accountQueueUrl(account, missing) } },
    { name: 'aws_scheduler_get_schedule', input: { name: missing } },
    { name: 'aws_ecr_describe_images', input: { repository_name: missing } },
    { name: 'aws_rds_describe_db_instances', input: { db_instance_identifier: missing } },
    { name: 'aws_s3_ls', input: { s3_uri: `s3://${missing}-${account}/` } },
  ]
}
