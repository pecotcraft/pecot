// 解凍したデプロイパッケージの handler を、スケジュールのメッセージで 1 回実行し、結果を JSON で出力する。
// SSM はローカルの HTTP サーバに、GitHub は fetch のテストダブルに替える。
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { createRequire } from "node:module";

const KEY_NAME = "/pecot/sch/key";
const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs1", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

const ssmTargets = [];
const ssm = createServer((request, response) => {
  ssmTargets.push(request.headers["x-amz-target"]);
  response.writeHead(200, { "content-type": "application/x-amz-json-1.1" });
  response.end(JSON.stringify({ Parameters: [{ Name: KEY_NAME, Value: privateKey }] }));
});
ssm.listen(0, "127.0.0.1");
await once(ssm, "listening");

Object.assign(process.env, {
  AWS_ENDPOINT_URL_SSM: `http://127.0.0.1:${ssm.address().port}`,
  AWS_REGION: "ap-southeast-2",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  GITHUB_REPOSITORY: "pecotcraft/pecot",
  DISPATCH_REF: "main",
  PECOT_SCHEDULER_SSM_PRIVATE_KEY_NAME: KEY_NAME,
  PECOT_SCHEDULER_APP_CLIENT_ID: "client-id",
  PECOT_SCHEDULER_APP_INSTALLATION_ID: "1",
  PECOT_SECURITY_ALERTS_WORKFLOW_FILE: "security-alerts.yml",
  PECOT_DEPENDABOT_PRS_WORKFLOW_FILE: "dependabot-prs.yml",
  PECOT_BOARD_SYNC_WORKFLOW_FILE: "pecot-board-sync.yml",
  PECOT_ISSUE_SURFACE_DRIFT_WORKFLOW_FILE: "issue-surface-drift.yml",
});

const dispatched = [];
globalThis.fetch = async (url) => {
  if (url.endsWith("/access_tokens")) {
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString();
    return Response.json({ token: "token", expires_at: expiresAt }, { status: 201 });
  }
  dispatched.push(url.split("/").at(-2));
  return Response.json({ workflow_run_id: 1 });
};

try {
  const { handler } = createRequire(import.meta.url)(process.argv[2]);
  const { statusCode } = await handler({
    Records: [
      {
        eventSource: "aws:sqs",
        receiptHandle: "receipt-1",
        body: JSON.stringify({ source: "pecot-scheduler" }),
        attributes: { ApproximateReceiveCount: "1" },
      },
    ],
  });
  console.log(JSON.stringify({ statusCode, ssmTargets, dispatched }));
} finally {
  ssm.close();
  ssm.closeAllConnections();
}
