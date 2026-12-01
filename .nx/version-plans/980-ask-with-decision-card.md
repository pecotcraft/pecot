---
pecot-workflow: patch
pecot-coordinator: patch
---

スキルが利用者に聞く・承認を頼む手を、決定のカードだけにした。

w-breakdown・w-onboarding・w-ready・w-backlog・w-issueize は AskUserQuestion をやめた。w-active・w-quick・w-pr の地の文の聞き方も、カードにそろえた。

カードの出し方は、w-help の参照「利用者に聞く」にまとめた。候補が 4 つを超えるときと、名前や文を答えてもらうときの出し方も、ここで決める。

端末の Claude Code と GitHub Copilot CLI には決定のカードが無く、スキルが利用者に聞く手順は流れない。pecot はクラウドのスレッドで使う方針なので、聞き方を合わせる直しとして patch にした。

c-coordinate は、開いたままの決定のカードで待つスレッドを、推奨どおりに再開させない。
