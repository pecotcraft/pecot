import { awsAthenaGetQueryExecution } from './aws_athena_get_query_execution.js'
import { awsAthenaGetQueryResults } from './aws_athena_get_query_results.js'
import { awsAthenaStartQueryExecution } from './aws_athena_start_query_execution.js'
import { awsCloudwatchGetMetricStatistics } from './aws_cloudwatch_get_metric_statistics.js'
import { awsEc2DescribeInstances } from './aws_ec2_describe_instances.js'
import { awsEcrDescribeImages } from './aws_ecr_describe_images.js'
import { awsLambdaGetFunctionConfiguration } from './aws_lambda_get_function_configuration.js'
import { awsLambdaListEventSourceMappings } from './aws_lambda_list_event_source_mappings.js'
import { awsLambdaListFunctions } from './aws_lambda_list_functions.js'
import { awsLogsDescribeLogGroups } from './aws_logs_describe_log_groups.js'
import { awsLogsDescribeLogStreams } from './aws_logs_describe_log_streams.js'
import { awsLogsFilterLogEvents } from './aws_logs_filter_log_events.js'
import { awsLogsGetLogEvents } from './aws_logs_get_log_events.js'
import { awsRdsDescribeDbClusters } from './aws_rds_describe_db_clusters.js'
import { awsRdsDescribeDbInstances } from './aws_rds_describe_db_instances.js'
import { awsRdsDescribeEvents } from './aws_rds_describe_events.js'
import { awsS3Ls } from './aws_s3_ls.js'
import { awsSchedulerGetSchedule } from './aws_scheduler_get_schedule.js'
import { awsSchedulerListSchedules } from './aws_scheduler_list_schedules.js'
import { awsSqsGetQueueAttributes } from './aws_sqs_get_queue_attributes.js'
import { awsSqsListQueues } from './aws_sqs_list_queues.js'
import { awsStsGetCallerIdentity } from './aws_sts_get_caller_identity.js'
import type { ToolCase } from './tool-case.js'

export const TOOL_CASES: readonly ToolCase[] = [
  awsAthenaGetQueryExecution,
  awsAthenaGetQueryResults,
  awsAthenaStartQueryExecution,
  awsCloudwatchGetMetricStatistics,
  awsEc2DescribeInstances,
  awsEcrDescribeImages,
  awsLambdaGetFunctionConfiguration,
  awsLambdaListEventSourceMappings,
  awsLambdaListFunctions,
  awsLogsDescribeLogGroups,
  awsLogsDescribeLogStreams,
  awsLogsFilterLogEvents,
  awsLogsGetLogEvents,
  awsRdsDescribeDbClusters,
  awsRdsDescribeDbInstances,
  awsRdsDescribeEvents,
  awsS3Ls,
  awsSchedulerGetSchedule,
  awsSchedulerListSchedules,
  awsSqsGetQueueAttributes,
  awsSqsListQueues,
  awsStsGetCallerIdentity,
]
