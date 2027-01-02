/**
@module-tag component-integration
*/
import { Server } from 'node:http'

import { afterEach, describe, expect, it, vi } from 'vitest'

import * as queries from '../../../src/infra/github/queries.js'
import { parseOperation } from './identify.js'
import { OPERATION_NAMES, operationNameOf, operationTable } from './operations.js'
import type { FakeGithub, ResponseRule, StartOptions } from './server.js'
import { isAvoidedPort, isSubset, MAX_LISTEN_ATTEMPTS, startFakeGithub } from './server.js'
import { explains } from '../explains.js'
import { testFeature } from '../test-feature.js'
import { givenStep, givenStepSync, outcomeOf, replay, replayAsync, settledOf, thenStep, thenStepSync, whenStep, whenStepSync } from '../step.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const running: FakeGithub[] = []

async function start(rules: readonly ResponseRule[], options?: StartOptions): Promise<FakeGithub> {
  const server = await startFakeGithub(rules, options)
  running.push(server)
  return server
}

afterEach(async () => {
  await Promise.all(running.splice(0).map(server => server.close()))
})

function rule(match: ResponseRule['match'], status: number, body: unknown, times = 1): ResponseRule {
  return { match, respond: { status, body }, times }
}

const ISSUE_QUERY = 'query($owner: String!, $repo: String!, $number: Int!) { repository(owner: $owner, name: $repo) { issue(number: $number) { id title } } }'

async function get(server: FakeGithub, pathname: string): Promise<Response> {
  return await fetch(`${server.url}${pathname}`)
}

async function post(server: FakeGithub, pathname: string, body: unknown): Promise<Response> {
  return await fetch(`${server.url}${pathname}`, {
    method: 'POST',
    headers: { 'authorization': 'token secret', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('REST', () => {
  it('上から見て、まだ使っていない最初の一致を返し、times を使い切ったら次へ進む', async () => {
    await explains('GitHub サーバのテストダブルのREST の応答の選び方のテストです。同じ条件のルールが複数ある場合に、`times` を使い切るまで上のルールで応じ、使い切ると次のルールで応じることを確認します。')
    const server = await givenStep('同じ条件で 2 回と 1 回のルールを持つサーバのテストダブルがある', async () => await start([
      rule({ method: 'GET', path: '/repos/a/b' }, 200, { n: 1 }, 2),
      rule({ method: 'GET', path: '/repos/a/b' }, 404, { n: 2 }),
    ]))
    const statuses = await whenStep('同じパスへ 3 回要求を送る', async () => {
      const received: number[] = []
      for (let index = 0; index < 3; index += 1) {
        const response = await get(server, '/repos/a/b')
        received.push(response.status)
      }
      return received
    })
    thenStepSync('200、200、404 の順に応じ、未使用のルールと問題は残らない', () => {
      expect(statuses).toEqual([200, 200, 404])
      expect(server.unused()).toEqual([])
      expect(server.problems()).toEqual([])
    })
  })

  it('応答に関数を指定すると、それまでに受けた要求の本文から応答を作る', async () => {
    await explains('GitHub サーバのテストダブルの応答を関数で作るテストです。先に受けた起動の要求の本文の値が、後の要求の応答に入ることを確認します。')
    const server = await givenStep('起動の要求の本文の ID を、実行の一覧の名前に入れて返すサーバのテストダブルがある', async () => await start([
      rule({ method: 'POST', path: '/dispatches' }, 204, {}),
      {
        match: { method: 'GET', path: '/runs' },
        respond: requests => ({ status: 200, body: { names: requests.flatMap(request => request.type === 'rest' && request.method === 'POST' ? [request.body] : []) } }),
        times: 1,
      },
    ]))
    const body = await whenStep('起動の要求を送ってから、実行の一覧を読む', async () => {
      await post(server, '/dispatches', { id: 'abc12345' })
      const response = await get(server, '/runs')
      const received: unknown = await response.json()
      return received
    })
    thenStepSync('起動の要求の本文の ID が、応答に入っている', () => {
      expect(body).toEqual({ names: [{ id: 'abc12345' }] })
    })
  })

  it('要求の Authorization ヘッダのトークンを要求の順に返し、ヘッダの無い要求は空文字列にする', async () => {
    await explains('GitHub サーバのテストダブルが受けたトークンの記録のテストです。`Authorization` ヘッダのある要求と無い要求を受けた場合に、`tokens` が要求の順にトークンと空文字列を返すことを確認します。')
    const server = await givenStep('2 つの要求に応じるサーバのテストダブルがある', async () => await start([
      rule({ method: 'POST', path: '/repos/a/b/issues' }, 201, {}),
      rule({ method: 'GET', path: '/repos/a/b' }, 200, {}),
    ]))
    await whenStep('Authorization ヘッダのある要求と無い要求を順に送る', async () => {
      await post(server, '/repos/a/b/issues', {})
      await get(server, '/repos/a/b')
    })
    thenStepSync('1 件目がトークンの値、2 件目が空文字列になる', () => {
      expect(server.tokens()).toEqual(['secret', ''])
    })
  })

  it('REST の要求を受けると、メソッド・パス・キー順のクエリ・本文・Authorization の種別を記録する', async () => {
    await explains('GitHub サーバのテストダブルの要求の記録のテストです。クエリ付きの POST を受けた場合に、メソッド・パス・クエリ（キー順）・本文と、`Authorization` ヘッダの種別（`token`）だけを記録することを確認します。')
    const server = await givenStep('Issue 作成のルールを持つサーバのテストダブルがある', async () => await start([rule({ method: 'POST', path: '/repos/a/b/issues' }, 201, { number: 3 })]))
    const response = await whenStep('クエリ付きの POST を送る', async () => await post(server, '/repos/a/b/issues?z=1&a=2', { title: 't' }))
    await thenStep('ルールの応答を返し、要求の中身を Authorization の種別だけで記録する', async () => {
      expect(response.status).toBe(201)
      expect(await response.json()).toEqual({ number: 3 })
      expect(server.requests()).toEqual([
        { type: 'rest', method: 'POST', path: '/repos/a/b/issues', query: { a: '2', z: '1' }, body: { title: 't' }, auth: 'token' },
      ])
    })
  })

  it('query と body は、ルールに指定した項目だけが一致すれば、応答を選ぶ', async () => {
    await explains('REST のルールの一致条件のテストです。ルールに指定したクエリや本文の項目が要求に含まれていれば、ほかの項目があっても、そのルールの応答を返すことを確認します。')
    const server = await givenStep('クエリ指定と本文指定のルールを持つサーバのテストダブルがある', async () => await start([
      rule({ method: 'GET', path: '/p', query: { page: '2' } }, 200, { page: 2 }),
      rule({ method: 'POST', path: '/p', body: { title: 't' } }, 200, { ok: true }),
    ]))
    const responses = await whenStep('余分な項目を含むクエリと本文で要求を送る', async () => ({
      paged: await get(server, '/p?page=2&x=1'),
      created: await post(server, '/p', { title: 't', extra: 1 }),
    }))
    await thenStep('クエリ指定のルールは page 2 を返し、本文指定のルールは 200 を返す', async () => {
      expect(await responses.paged.json()).toEqual({ page: 2 })
      expect(responses.created.status).toBe(200)
    })
  })

  it('どの応答にも当たらない要求を受けると、500 を返し、問題として記録する', async () => {
    await explains('GitHub サーバのテストダブルのテストです。ルールに一致しない要求を受けた場合に、ステータス 500 を返し、その要求を問題の記録に残すことを確認します。')
    const server = await givenStep('ルールを持たないサーバのテストダブルがある', async () => await start([]))
    const response = await whenStep('どのルールにも当たらないパスへ要求を送る', async () => await get(server, '/nothing'))
    thenStepSync('ステータス 500 を返し、当たらなかった要求を問題と要求に記録する', () => {
      expect(response.status).toBe(500)
      expect(server.problems()).toEqual(['どの応答にも当たらない要求を受けました: GET /nothing'])
      expect(server.requests()).toHaveLength(1)
    })
  })

  it('使われなかったルールを、unused の一覧に返す', async () => {
    await explains('`unused` のテストです。使われていないルールと、`times` を使い切っていないルールの両方が、番号付きで一覧に含まれることを確認します。')
    const server = await givenStep('使わないルールと 2 回のルールを持つサーバのテストダブルがある', async () => await start([rule({ method: 'GET', path: '/a' }, 200, {}), rule({ method: 'GET', path: '/b' }, 200, {}, 2)]))
    await whenStep('2 回のルールのパスへ 1 回だけ要求を送る', async () => {
      await get(server, '/b')
    })
    thenStepSync('番号 #1 と #2 のルールが未使用の一覧に含まれる', () => {
      expect(server.unused()).toHaveLength(2)
      expect(server.unused()[0]).toContain('#1')
      expect(server.unused()[1]).toContain('#2')
    })
  })

  it('isOptional のルールは、使われなくても unused の一覧に返さない', async () => {
    await explains('`isOptional` のテストです。使われなくてもよいルールが `unused` の一覧に含まれず、要求を受けた場合は応答を返すことを確認します。')
    const server = await givenStep('isOptional のルールを持つサーバのテストダブルがある', async () => await start([{ ...rule({ method: 'GET', path: '/a' }, 200, { a: 1 }), isOptional: true }]))
    const unused = whenStepSync('要求を送る前の unused の一覧を読む', () => server.unused())
    await thenStep('一覧は空で、要求を送ると応答を返す', async () => {
      expect(unused).toEqual([])
      const response = await get(server, '/a')
      expect(await response.json()).toEqual({ a: 1 })
    })
  })

  it('応答の本文とヘッダの {{GITHUB_API}} を、サーバ自身の URL に置き換える。text は本文より優先する', async () => {
    await explains('応答のプレースホルダのテストです。本文とヘッダの `{{GITHUB_API}}` がサーバ自身の URL に置き換わり、`text` を指定した場合は本文より優先して返されることを確認します。')
    const server = await givenStep('プレースホルダを含む本文・ヘッダと text のルールを持つサーバのテストダブルがある', async () => await start([
      { match: { method: 'GET', path: '/a' }, respond: { status: 200, body: { next: '{{GITHUB_API}}/a?page=2' }, headers: { link: '<{{GITHUB_API}}/a?page=2>; rel="next"' } }, times: 1 },
      { match: { method: 'GET', path: '/t' }, respond: { status: 200, body: { ignored: true }, text: 'plain {{GITHUB_API}}' }, times: 1 },
    ]))
    const responses = await whenStep('それぞれのルールのパスへ要求を送る', async () => ({ first: await get(server, '/a'), second: await get(server, '/t') }))
    await thenStep('本文とヘッダがサーバ自身の URL になり、text が本文より優先される', async () => {
      expect(responses.first.headers.get('link')).toBe(`<${server.url}/a?page=2>; rel="next"`)
      expect(await responses.first.json()).toEqual({ next: `${server.url}/a?page=2` })
      expect(await responses.second.text()).toBe(`plain ${server.url}`)
    })
  })
})

describe('GraphQL', () => {
  it('名前のない query は、構造から operation 名を判定し、名前と変数を記録する', async () => {
    await explains('GitHub サーバのテストダブルのGraphQL の判定のテストです。operation 名のない query を受けた場合に、構造から `GetIssueNodeId` と判定し、名前と変数を記録することを確認します。')
    const server = await givenStep('GetIssueNodeId のルールを持つサーバのテストダブルがある', async () => await start([rule({ operation: 'GetIssueNodeId', variables: { number: 1 } }, 200, { data: {} })]))
    const response = await whenStep('名前のない query を送る', async () => await post(server, '/graphql', { query: ISSUE_QUERY, variables: { owner: 'a', repo: 'b', number: 1 } }))
    thenStepSync('ステータス 200 を返し、判定した operation 名と変数を記録し、問題は残らない', () => {
      expect(response.status).toBe(200)
      expect(server.requests()).toEqual([
        { type: 'graphql', operation: 'GetIssueNodeId', variables: { owner: 'a', repo: 'b', number: 1 }, auth: 'token' },
      ])
      expect(server.problems()).toEqual([])
    })
  })

  it('名前のある operation は、query に書かれた名前を使う', async () => {
    await explains('GraphQL の判定のテストです。`mutation CreateLinkedBranch` のように名前のある operation は、その名前で応答のルールに一致することを確認します。')
    const server = await givenStep('CreateLinkedBranch のルールを持つサーバのテストダブルがある', async () => await start([rule({ operation: 'CreateLinkedBranch' }, 200, { data: {} })]))
    const query = givenStepSync('名前のある mutation の query がある', () => 'mutation CreateLinkedBranch($input: CreateLinkedBranchInput!) { createLinkedBranch(input: $input) { linkedBranch { ref { name prefix } } } }')
    const response = await whenStep('名前のある mutation を送る', async () => await post(server, '/graphql', { query, variables: {} }))
    thenStepSync('ステータス 200 を返し、ルールが使われる', () => {
      expect(response.status).toBe(200)
      expect(server.unused()).toEqual([])
    })
  })

  it('対応表に存在しない operation は、問題として記録し、500 を返す', async () => {
    await explains('GraphQL の判定のテストです。対応表に存在しない operation を受けた場合に、ステータス 500 を返し、問題として記録することを確認します。')
    const server = await givenStep('ルールを持たないサーバのテストダブルがある', async () => await start([]))
    const response = await whenStep('対応表に無い query を送る', async () => await post(server, '/graphql', { query: '{ viewer { login } }', variables: {} }))
    thenStepSync('ステータス 500 を返し、対応表に無い operation を問題に記録する', () => {
      expect(response.status).toBe(500)
      expect(server.problems()[0]).toContain('対応表に無い GraphQL の operation')
    })
  })

  it('operation が異なる場合は、ルールに一致しない', async () => {
    await explains('GraphQL の判定のテストです。ルールの operation と受けた operation が異なる場合に、一致しない要求として記録され、ルールが未使用のまま残ることを確認します。')
    const server = await givenStep('GetRepositoryId のルールを持つサーバのテストダブルがある', async () => await start([rule({ operation: 'GetRepositoryId' }, 200, {})]))
    await whenStep('別の operation の query を送る', async () => {
      await post(server, '/graphql', { query: ISSUE_QUERY, variables: {} })
    })
    thenStepSync('当たらなかった要求を問題に記録し、ルールが未使用のまま残る', () => {
      expect(server.problems()).toEqual(['どの応答にも当たらない要求を受けました: GraphQL GetIssueNodeId'])
      expect(server.unused()).toHaveLength(1)
    })
  })
})

describe('ポートの選び方', () => {
  it('401 を含むポートかどうかを判定する', async () => {
    await explains('`isAvoidedPort` のテストです。ポート番号に `401` を含む場合は `true`、含まない場合は `false` を返すことを確認します。')
    const ports = givenStepSync('401 を含む 2 つのポートと含まない 1 つのポートがある', () => ({ including: [40_199, 14_010], excluding: 40_299 }))
    const results = whenStepSync('各ポートを判定する', () => ({ including: ports.including.map(port => isAvoidedPort(port)), excluding: isAvoidedPort(ports.excluding) }))
    thenStepSync('401 を含むポートは true、含まないポートは false になる', () => {
      expect(results.including).toEqual([true, true])
      expect(results.excluding).toBe(false)
    })
  })

  it('401 を含むポートを得た場合は、次の候補のポートを選び直す', async () => {
    await explains('`listen` のテストダブルを指定したテストです。最初に `401` を含むポート 40199 を得た場合に、40299 を選び直してサーバの URL に使うことを確認します。')
    const candidates = givenStepSync('401 を含むポートと含まないポートを順に返す候補がある', () => [40_199, 40_299])
    const server = await whenStep('候補から待ち受けるポートを得てサーバのテストダブルを立てる', async () => await start([], { listen: () => Promise.resolve(candidates.shift() ?? 0) }))
    thenStepSync('401 を含まない 40299 を URL に使い、候補を使い切る', () => {
      expect(server.url).toBe('http://127.0.0.1:40299')
      expect(candidates).toEqual([])
    })
  })

  it('実際の listen で起動でき、選ばれたポートは 401 を含まない', async () => {
    await explains('`startFakeGithub` の起動のテストです。実際に待ち受けを開始した場合に、サーバが要求に応答し、選ばれたポートに `401` が含まれないことを確認します。')
    const server = await givenStep('ルールを持たないサーバのテストダブルがある', async () => await start([]))
    const response = await whenStep('サーバのテストダブルへ要求を送る', async () => await get(server, '/x'))
    thenStepSync('サーバが応答し、選ばれたポートに 401 が含まれない', () => {
      expect(response.status).toBe(500)
      expect(new URL(server.url).port).not.toContain('401')
    })
  })

  it('上限まで 401 を含むポートしか得られない場合は、理由を示して失敗する', async () => {
    await explains('`startFakeGithub` のテストです。`401` を含むポートしか得られない場合に、上限の回数まで試行したうえで、理由を示す例外が発生することを確認します。')
    const counter = givenStepSync('401 を含むポートだけを返し、呼ばれた回数を数える listen がある', () => {
      const state = { calls: 0 }
      const listen = (): Promise<number> => {
        state.calls += 1
        return Promise.resolve(40_100)
      }
      return { state, listen }
    })
    const outcome = await whenStep('サーバのテストダブルを立てる', async () => await settledOf(async () => await startFakeGithub([], { listen: counter.listen })))
    await thenStep('401 を含まないポートが無い旨の例外が発生し、上限の回数まで試行する', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow('401 を含まないポート')
      expect(counter.state.calls).toBe(MAX_LISTEN_ATTEMPTS)
    })
  })
})

describe('異常時', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('応答の組み立てで例外が発生しても、500 を返し、問題として記録する', async () => {
    await explains('GitHub サーバのテストダブルの異常時のテストです。応答の本文に JSON へ変換できない値（`BigInt`）を指定した場合に、ステータス 500 を返し、内部エラーを問題として記録することを確認します。')
    const server = await givenStep('JSON にできない本文を返すルールを持つサーバのテストダブルがある', async () => await start([rule({ path: '/x' }, 200, { value: 1n })]))
    const response = await whenStep('そのルールのパスへ要求を送る', async () => await get(server, '/x'))
    thenStepSync('ステータス 500 を返し、内部エラーを問題に記録する', () => {
      expect(response.status).toBe(500)
      expect(server.problems()[0]).toContain('サーバのテストダブルの内部エラー')
    })
  })

  it('アドレスを取得できない場合は、server を閉じて失敗する', async () => {
    await explains('`startFakeGithub` の異常時のテストです。サーバのアドレスを取得できない場合に、サーバを閉じたうえで、ポートを取得できない旨の例外が発生することを確認します。')
    const close = givenStepSync('アドレスが文字列になるサーバと、close の監視がある', () => {
      vi.spyOn(Server.prototype, 'address').mockReturnValue('pipe')
      return vi.spyOn(Server.prototype, 'close')
    })
    const outcome = await whenStep('サーバのテストダブルを立てる', async () => await settledOf(async () => await startFakeGithub([])))
    await thenStep('ポートを取得できない旨の例外が発生し、server を閉じる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow('ポートを取得できません')
      expect(close).toHaveBeenCalled()
    })
  })
})

describe('isSubset', () => {
  it('オブジェクトは含まれていれば一致とし、配列は長さも含めて比較する', async () => {
    await explains('`isSubset` のテストです。オブジェクトは期待する項目が含まれていれば一致とし、配列は長さも含めて一致を判定することを確認します。')
    const pairs = givenStepSync('期待と実際の組がある', () => [
      [{ a: 1 }, { a: 1, b: 2 }],
      [{ a: { b: 1 } }, { a: { b: 1, c: 2 } }],
      [{ a: 1 }, { a: 2 }],
      [{ a: 1 }, {}],
      [[1, 2], [1, 2]],
      [[1], [1, 2]],
      [{ a: 1 }, [1]],
    ] satisfies [unknown, unknown][])
    const results = whenStepSync('各組を判定する', () => pairs.map(([expected, actual]) => isSubset(expected, actual)))
    thenStepSync('含まれるオブジェクトと同じ配列は true、値の違い・欠け・長さの違い・型の違いは false になる', () => {
      expect(results).toEqual([true, true, false, false, true, false, false])
    })
  })
})

describe('対応表', () => {
  it('識別子と名前のどちらにも重複が存在しない', async () => {
    await explains('operation の対応表のテストです。識別子と名前のどちらも重複がなく、表の件数と一致することを確認します。')
    const table = givenStepSync('operation の対応表がある', () => operationTable())
    const sizes = whenStepSync('識別子と名前の重複を除いた件数を数える', () => ({ ids: new Set(table.map(([id]) => id)).size, names: OPERATION_NAMES.size }))
    thenStepSync('識別子の件数と名前の件数が、表の件数と一致する', () => {
      expect(sizes.ids).toBe(table.length)
      expect(sizes.names).toBe(table.length)
    })
  })

  it('queries.ts の全定数は、対応表の名前に対応する', async () => {
    await explains('`queries.ts` の GraphQL の定数のテストです。すべての定数が対応表と同じ件数で、どの定数からも operation 名を取得できることを確認します。')
    const texts = givenStepSync('queries.ts の全定数がある', () => Object.values(queries))
    const names = whenStepSync('各定数の operation 名を求める', () => texts.map(query => operationNameOf(query)))
    thenStepSync('定数の件数が対応表の件数と同じで、名前を取得できない定数が無い', () => {
      expect(texts).toHaveLength(operationTable().length)
      expect(names.filter(name => name === undefined)).toEqual([])
    })
  })
})

describe('要求の時刻', () => {
  it('応答を遅らせると、並列に送信された 2 件の要求を、最初の応答より前に受ける', async () => {
    await explains('サーバのテストダブルの `timings` のテストです。応答を遅らせる指定で 2 件の要求を並列に送信すると、2 件目を受けた時刻が、最初の応答の時刻より前になることを確認します。')
    const server = await givenStep('応答を 200 ミリ秒遅らせるサーバがある', async () => await start([rule({ path: '/user' }, 200, {}, 2)], { responseDelayMilliseconds: 200 }))
    await whenStep('2 件の要求を並列に送信する', async () => await Promise.all([get(server, '/user'), get(server, '/user')]))
    thenStepSync('2 件目を受けた時刻が、最初の応答の時刻より前になる', () => {
      const [first, second] = server.timings()
      expect(second?.receivedAt).toBeLessThan(first?.respondedAt ?? 0)
    })
  })
})

function idOf(query: string): string {
  return parseOperation(query).id
}

describe('識別子（fragment）', () => {
  it('fragment の参照（...Name）は、定義の選択集合に展開する', async () => {
    await explains('`parseOperation` が作る識別子のテストです。`...A` のような fragment の参照が、定義の選択集合に展開されることを確認します。')
    const query = givenStepSync('fragment を参照する query がある', () => 'query ($n: Int!) { repository { issue(number: $n) { ...A id } } } fragment A on Issue { title body }')
    const id = whenStepSync('識別子を求める', () => idOf(query))
    thenStepSync('fragment A の title と body が展開された識別子になる', () => {
      expect(id).toBe('repository.issue{title,body,id}|n')
    })
  })

  it('inline fragment の中の参照と、fragment の中の fragment も展開する', async () => {
    await explains('識別子のテストです。inline fragment の中の参照と、fragment の中で参照する別の fragment も、順に展開されることを確認します。')
    const query = givenStepSync('inline fragment と入れ子の fragment を含む query がある', () => 'query { node { ... on Issue { ...A } } } fragment A on Issue { ...B state } fragment B on Issue { title }')
    const id = whenStepSync('識別子を求める', () => idOf(query))
    thenStepSync('fragment B の title と fragment A の state が展開された識別子になる', () => {
      expect(id).toBe('node{title,state}|')
    })
  })

  it('子が 1 つだけの間は、fragment の中のフィールドも識別子のパスに含める', async () => {
    await explains('識別子のテストです。子が 1 つだけのフィールドが fragment の中にある場合も、`repository.issue` のようにパスに含まれることを確認します。')
    const query = givenStepSync('子が 1 つだけのフィールドを fragment の中に持つ query がある', () => 'query { repository { ...A } } fragment A on Repository { issue { ...B } } fragment B on Issue { title body }')
    const id = whenStepSync('識別子を求める', () => idOf(query))
    thenStepSync('識別子のパスが repository.issue になる', () => {
      expect(id).toBe('repository.issue{title,body}|')
    })
  })

  it('定義のない fragment を参照すると、理由を示して失敗する', async () => {
    await explains('識別子のテストです。定義が存在しない fragment を参照した場合に、見つからない旨の例外が発生することを確認します。')
    const query = givenStepSync('定義のない fragment を参照する query がある', () => 'query { repository { ...Missing } }')
    const outcome = whenStepSync('識別子を求める', () => outcomeOf(() => idOf(query)))
    thenStepSync('fragment Missing の定義が見つからない旨の例外が発生する', () => {
      expect(() => {
        replay(outcome)
      }).toThrow('GraphQL の fragment Missing の定義が見つかりません')
    })
  })

  it('fragment が自分自身を参照しても、展開が止まる', async () => {
    await explains('識別子のテストです。fragment が自分自身を参照している場合でも、無限に展開せず、結果を返すことを確認します。')
    const query = givenStepSync('自分自身を参照する fragment を含む query がある', () => 'query { node { ...A } } fragment A on Issue { title ...A }')
    const id = whenStepSync('識別子を求める', () => idOf(query))
    thenStepSync('展開が 1 回で止まった識別子になる', () => {
      expect(id).toBe('node{title}|')
    })
  })
})
