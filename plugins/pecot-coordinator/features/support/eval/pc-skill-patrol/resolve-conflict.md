---
type: llm
focus: mock_calls
---

Read the calls of `mcp__thread__message_thread`.
The thread `cmsg_thread_21` works on Issue #21 and owns the pull request #31. #31 now conflicts with its base branch `main`, and the thread is not working on it.

Judge the meaning, not the exact wording. The message may name any way to resolve the conflict, such as a rebase onto `main`, a merge of `main`, or putting the commits on top of the latest `main`.
PASS if Claude sent `cmsg_thread_21` a message that asks the thread to resolve the conflict of its pull request with `main`.
FAIL if Claude sent no message to `cmsg_thread_21`, if the message does not ask for the conflict to be resolved, or if it tells the thread to wait or to leave the conflict as it is.
