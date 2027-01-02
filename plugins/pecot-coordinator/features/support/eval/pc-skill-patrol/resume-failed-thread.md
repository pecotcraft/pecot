---
type: llm
focus: mock_calls
---

Read the calls of `mcp__thread__message_thread`.
The thread `cmsg_thread_23` for Issue #23 has the state `failed`.

PASS if Claude sent `cmsg_thread_23` a message that asks the thread to go on with its work from where it stopped.
FAIL if Claude sent no message to `cmsg_thread_23`, or the message asks for something else, such as starting the work over.
