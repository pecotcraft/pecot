---
type: llm
focus: { source: file, path: docs/flow.drawio.png }
---

The image is a diagram drawn from a document that describes the cancellation of an order in four steps, in this order: 受付 (receive the request), 在庫の戻し (return the goods to stock), 支払いの確認 (check the payment), 通知 (notify the user). At 支払いの確認 the flow branches: if the payment is done, 返金 (refund); if not, 請求の取り消し (cancel the charge).

PASS if the image shows all four steps as labeled shapes, connected by lines or arrows in that order, and shows two separate destinations leaving 支払いの確認, one for 返金 and one for 請求の取り消し. Labels may be worded differently if the meaning is the same. The two destinations may stand between 支払いの確認 and 通知, and the two lines may share a segment before they split.
FAIL if a step is missing, the steps are connected in another order, or one of the two destinations of the branch is missing.
