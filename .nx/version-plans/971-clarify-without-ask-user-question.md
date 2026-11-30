---
pecot-workflow: patch
pecot-coordinator: patch
---

w-active・w-quick の計画の前の clarify は、AskUserQuestion の無い claude.ai のスレッドでは決定のカードで 1 問ずつ聞き、答えを受けてから次へ進む。
答えは利用者自身の答えだけを受け、c-coordinate は clarify の質問で待つスレッドを推奨どおりに再開させない。
