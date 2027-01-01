import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import { CreateQueueCommand, DeleteMessageCommand, DeleteQueueCommand, ReceiveMessageCommand, SQSClient } from '@aws-sdk/client-sqs'
import type { Message } from '@aws-sdk/client-sqs'
import { parse } from 'yaml'

import { record, REPOSITORY } from './world.ts'

type Invoke = (event: unknown) => Promise<unknown>
interface ScheduledMessage { readonly body: string, readonly groupId: string | undefined }

/**
Lambda のイベントソースになるキュー。deliver は、イベントソースのマッピングと同じく、メッセージを 1 件ずつ Lambda に渡す
*/
export interface BoardSyncQueue {
  readonly url: string
  /**
  Lambda に渡す SQS の SDK。実物のキューでは undefined で、Lambda が自分で読み込む
  */
  readonly sdk: unknown
  readonly now: () => number
  readonly sleep: (ms: number) => Promise<unknown>
  readonly schedule: (message: ScheduledMessage) => Promise<void>
  readonly deliver: (invoke: Invoke) => Promise<void>
  readonly close: () => Promise<void>
}

const TEMPLATE = path.join(REPOSITORY, 'tools/ci/templates/board-sync/template.yaml')
const DEDUPLICATION_MS = 300_000

function resource(name: string): Record<string, unknown> {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 上の定数のパス
  const template: unknown = parse(readFileSync(TEMPLATE, 'utf8'))
  const resources = record(record(template)['Resources'])
  const found = new Map(Object.entries(resources)).get(name)
  return found === undefined ? {} : record(record(found)['Properties'])
}

/**
スケジュールが送信するメッセージ
*/
export function scheduledMessage(): ScheduledMessage {
  const target = record(resource('Schedule')['Target'])
  const groupId = record(target['SqsParameters'] ?? {})['MessageGroupId']
  return { body: String(target['Input']), groupId: typeof groupId === 'string' ? groupId : undefined }
}

function sqsEvent({ messageId, receiptHandle, body, attributes }: Readonly<Record<'messageId' | 'receiptHandle' | 'body' | 'attributes', unknown>>): unknown {
  return { Records: [{ messageId, receiptHandle, body, attributes, eventSource: 'aws:sqs' }] }
}

interface Stored {
  readonly messageId: string
  readonly body: string
  readonly groupId: string
  visibleAt: number
  receiveCount: number
}

interface Command { readonly input: Readonly<Record<string, unknown>> }

class DoubledCommand implements Command {
  readonly input: Readonly<Record<string, unknown>>

  constructor(input: Readonly<Record<string, unknown>>) {
    this.input = input
  }
}
class SendMessageCommand extends DoubledCommand {}
class ChangeMessageVisibilityCommand extends DoubledCommand {}

/**
SQS の FIFO キューのテストダブル。時刻は、配信できるメッセージが無いときと、Lambda の待機のときに進む
*/
export class QueueDouble implements BoardSyncQueue {
  #clock = Date.parse('2026-11-09T00:00:00Z')
  readonly #messages: Stored[] = []
  readonly #deduplicated = new Map<string, number>()
  #changed = Promise.withResolvers<undefined>()
  readonly url = 'https://sqs.ap-southeast-2.amazonaws.com/111111111111/pecot-board-sync.fifo'
  readonly sdk: unknown
  isFailing = false

  readonly now = (): number => this.#clock

  readonly sleep = (ms: number): Promise<void> => {
    this.#clock += ms
    return Promise.resolve()
  }

  readonly schedule = async ({ body, groupId }: ScheduledMessage): Promise<void> => {
    await this.#send(new SendMessageCommand({ MessageBody: body, MessageGroupId: groupId }))
  }

  readonly deliver = async (invoke: Invoke): Promise<void> => {
    const running = new Set<Promise<void>>()
    while (this.#messages.length > 0) {
      const visible = this.#heads().filter(head => head.visibleAt <= this.#clock)
      for (const message of visible) {
        const process = async (): Promise<void> => {
          await this.#process(message, invoke)
          running.delete(delivery)
        }
        const delivery = process()
        running.add(delivery)
      }
      if (running.size > 0) await Promise.race([...running, this.#changed.promise])
      else this.#clock = Math.min(...this.#heads().map(head => head.visibleAt))
    }
    await Promise.all(running)
  }

  readonly close = (): Promise<void> => Promise.resolve()

  constructor() {
    const send = (command: Command): Promise<unknown> => this.#send(command)
    this.sdk = {
      SendMessageCommand,
      ChangeMessageVisibilityCommand,
      SQSClient: class {
        readonly send = send
      },
    }
  }

  // メッセージグループごとの先頭のメッセージ。先頭が見えない間は、同じグループの後のメッセージも配信しない
  #heads(): Stored[] {
    const groups = new Set(this.#messages.map(message => message.groupId))
    return [...groups].flatMap(groupId => this.#messages.find(message => message.groupId === groupId) ?? [])
  }

  async #process(message: Stored, invoke: Invoke): Promise<void> {
    message.receiveCount += 1
    message.visibleAt = this.#clock + Number(resource('Queue')['VisibilityTimeout']) * 1000
    try {
      await invoke(sqsEvent({
        messageId: message.messageId,
        receiptHandle: message.messageId,
        body: message.body,
        attributes: { ApproximateReceiveCount: String(message.receiveCount), MessageGroupId: message.groupId },
      }))
    }
    catch {
      return
    }
    const index = this.#messages.indexOf(message)
    if (index !== -1) this.#messages.splice(index, 1)
  }

  #send(command: Command): Promise<unknown> {
    if (this.isFailing) return Promise.reject(Object.assign(new Error('ServiceUnavailable'), { $metadata: { httpStatusCode: 503 } }))
    if (command instanceof ChangeMessageVisibilityCommand) {
      const message = this.#messages.find(found => found.messageId === command.input['ReceiptHandle'])
      if (message !== undefined) message.visibleAt = this.#clock + Number(command.input['VisibilityTimeout']) * 1000
    }
    else {
      this.#store(command.input)
    }
    this.#changed.resolve(undefined)
    this.#changed = Promise.withResolvers<undefined>()
    return Promise.resolve({})
  }

  #store({ MessageBody: body, MessageGroupId: groupId, MessageDeduplicationId: id }: Readonly<Record<string, unknown>>): void {
    if (typeof body !== 'string' || typeof groupId !== 'string') throw new TypeError('FIFO キューのメッセージには、本文とメッセージグループ ID が必要')
    const key = typeof id === 'string' ? id : createHash('sha256').update(body).digest('hex')
    if (this.#clock - (this.#deduplicated.get(key) ?? -Infinity) < DEDUPLICATION_MS) return
    this.#deduplicated.set(key, this.#clock)
    this.#messages.push({ messageId: randomUUID(), body, groupId, visibleAt: this.#clock, receiveCount: 0 })
  }
}

// Lambda の同時実行にあたる、受信の並列の数
const RECEIVERS = 2

/**
template.yaml と同じ設定で、テスト用の AWS のアカウントに作成するキュー。close で削除する
*/
export class AwsQueue implements BoardSyncQueue {
  static async create(): Promise<AwsQueue> {
    const client = new SQSClient({})
    const properties = Object.entries(resource('Queue')).filter(([name]) => name !== 'QueueName')
    const attributes = new Map(properties.map(([name, value]) => [name, String(value)]))
    const { QueueUrl: url } = await client.send(new CreateQueueCommand({
      QueueName: `pecot-ci-aws-reader-board-sync-${randomUUID()}.fifo`,
      Attributes: Object.fromEntries(attributes),
    }))
    if (url === undefined) throw new Error('作成したキューの URL が無い')
    // 作成したキューは、1 秒が経過するまで使用できない（CreateQueue の API リファレンス）
    await delay(1000)
    return new AwsQueue(client, url)
  }

  readonly #client: SQSClient
  #isClosed = false
  #delivery: Promise<unknown> = Promise.resolve()
  readonly url: string
  readonly sdk = undefined

  readonly now = (): number => Date.now()

  readonly sleep = (ms: number): Promise<unknown> => delay(ms)

  readonly schedule = (): Promise<void> => Promise.reject(new Error('実物のキューには、スケジュールのメッセージを送信しない'))

  readonly deliver = async (invoke: Invoke): Promise<void> => {
    this.#delivery = Promise.all(Array.from({ length: RECEIVERS }, async () => {
      while (!this.#isClosed) {
        const { Messages: messages = [] } = await this.#client.send(new ReceiveMessageCommand({
          QueueUrl: this.url,
          MaxNumberOfMessages: 1,
          WaitTimeSeconds: 1,
          MessageSystemAttributeNames: ['ApproximateReceiveCount', 'MessageGroupId'],
        }))
        for (const message of messages) await this.#process(message, invoke)
      }
    }))
    await this.#delivery
  }

  readonly close = async (): Promise<void> => {
    this.#isClosed = true
    await Promise.allSettled([this.#delivery])
    await this.#client.send(new DeleteQueueCommand({ QueueUrl: this.url }))
  }

  private constructor(client: SQSClient, url: string) {
    this.#client = client
    this.url = url
  }

  async #process({ MessageId: messageId, ReceiptHandle: receiptHandle, Body: body, Attributes: attributes }: Message, invoke: Invoke): Promise<void> {
    try {
      await invoke(sqsEvent({ messageId, receiptHandle, body, attributes }))
    }
    catch {
      return
    }
    await this.#client.send(new DeleteMessageCommand({ QueueUrl: this.url, ReceiptHandle: receiptHandle }))
  }
}
