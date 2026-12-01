---
pecot-workflow: patch
workflow-core: patch
pecot-actions: patch
---

本文の検証と `Closes #N` の探索が、インラインコードを GitHub と同じ形（CommonMark と GFM）で見つけるようにした。
改行をまたぐコードスパンの中身を検証にかけず、コードスパンの中の改行を段落の改行に数えない。
インラインコードで始まる行の前の改行は、段落の改行として止める。
