interface LegacyDraft {
  markdown: string
  mode?: unknown
  path?: unknown
  customName?: unknown
  dirty?: unknown
}

function isUnsavedDraft(value: unknown): value is LegacyDraft {
  if (!value || typeof value !== 'object' || !('markdown' in value) || typeof value.markdown !== 'string') return false
  return !('dirty' in value) || value.dirty === true
}

function readDraftDatabase(): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('yeran-workspace-v1')
    const timeout = setTimeout(() => reject(new Error('读取旧草稿超时。')), 4000)
    let missing = false
    request.onupgradeneeded = () => {
      missing = true
      request.transaction?.abort()
    }
    request.onerror = () => {
      clearTimeout(timeout)
      if (missing) resolve([])
      else reject(request.error)
    }
    request.onsuccess = () => {
      const db = request.result
      try {
        if (!db.objectStoreNames.contains('drafts')) { clearTimeout(timeout); resolve([]); return }
        const tx = db.transaction('drafts')
        const records = tx.objectStore('drafts').getAll()
        tx.oncomplete = () => { clearTimeout(timeout); resolve(records.result) }
        tx.onabort = () => { clearTimeout(timeout); reject(tx.error) }
      } catch (error) {
        clearTimeout(timeout)
        reject(error)
      } finally { db.close() }
    }
  })
}

export async function readLegacyDrafts() {
  let databaseError: unknown
  try {
    const records = await readDraftDatabase()
    if (records.length) return records.filter(isUnsavedDraft)
  } catch (error) { databaseError = error }

  for (const key of ['yeran.session.v3', 'paperleaf.session.v2', 'paperleaf.draft.v1']) {
    try {
      const stored = JSON.parse(localStorage.getItem(key) || 'null')
      if (Array.isArray(stored?.tabs)) return stored.tabs.filter(isUnsavedDraft) as LegacyDraft[]
      if (isUnsavedDraft(stored)) return [stored]
    } catch { /* Try the next legacy key. */ }
  }
  if (databaseError) throw databaseError
  return []
}
