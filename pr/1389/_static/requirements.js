// 要件のページが、閲覧のときに test-report/requirements.json を読み、結果の無い要件にその旨を表示する。
// ファイルを読めないとき（無い・形が違う）は何も書かない。要件にはテストレポートへのリンクだけを表示する。
const NO_RESULT = 'テストの結果がありません'

export async function showMissingResults(document, fetchFunction, url) {
  let counts
  try {
    const response = await fetchFunction(url)
    if (!response.ok) return
    counts = await response.json()
  }
  catch {
    return
  }
  if (typeof counts !== 'object' || counts === null || Array.isArray(counts)) return
  for (const element of document.querySelectorAll('[data-requirement-id]')) {
    const count = counts[element.dataset.requirementId]
    const slot = element.querySelector('[data-requirement-result]')
    if (slot !== null && slot !== undefined && !(typeof count === 'number' && count > 0)) slot.textContent = NO_RESULT
  }
}

// ブラウザでは、リンクを出した側のページだけが data-requirements-url を持つ。無ければ何も読まない。
if (typeof document !== 'undefined') {
  const url = document.querySelector('[data-requirements-url]')?.dataset.requirementsUrl
  if (url !== undefined) await showMissingResults(document, fetch, url)
}
