import { sync } from 'universal-sync-v2'
import { db } from './db'
import { DEFAULT_SYNC_DIR, flushGroup, getFsPromises, initStorage } from './storageService'

const DATABASES = [
  { name: 'contacts', instance: () => db.contactsDB },
  { name: 'messages', instance: () => db.messagesDB },
  { name: 'settings', instance: () => db.settingsDB }
]

function asArray(value) {
  if (!value) return []
  if (Array.isArray(value)) return value
  if (value instanceof Map) return [...value.values()]
  if (typeof value === 'object') return Object.values(value)
  return [value]
}

function assertFlushSucceeded(result, stage) {
  const results = Array.isArray(result) ? result : [result]
  const errors = results.flatMap((item) => asArray(item?.errors))
  const conflicts = results.flatMap((item) => asArray(item?.conflicts))
  if (errors.length === 0 && conflicts.length === 0) return

  const details = [...errors, ...conflicts]
    .map((issue) => typeof issue === 'string' ? issue : issue?.message || JSON.stringify(issue))
    .filter(Boolean)
    .join('; ')
  throw new Error(`${stage}失败：${errors.length} 个错误，${conflicts.length} 个冲突${details ? `（${details}）` : ''}`)
}

class SyncService {
  constructor() {
    this.syncTimer = null
    this.isSyncing = false
    this.lastSyncTime = null
    this.listeners = []
    this.lastError = null
    this.syncPromise = null
  }

  getLastError() {
    return this.lastError
  }

  clearError() {
    this.lastError = null
  }

  getSyncStatus() {
    return {
      isSyncing: this.isSyncing,
      lastSyncTime: this.lastSyncTime,
      lastError: this.lastError
    }
  }

  addListener(callback) {
    this.listeners.push(callback)
    return () => {
      this.listeners = this.listeners.filter((listener) => listener !== callback)
    }
  }

  notifyListeners() {
    const status = this.getSyncStatus()
    this.listeners.forEach((listener) => listener(status))
  }

  startAutoSync(intervalMs = 60000) {
    if (this.syncTimer) clearInterval(this.syncTimer)
    this.syncTimer = setInterval(() => this.sync(), intervalMs)
  }

  stopAutoSync() {
    if (this.syncTimer) {
      clearInterval(this.syncTimer)
      this.syncTimer = null
    }
  }

  async sync() {
    if (this.syncPromise) return this.syncPromise

    this.syncPromise = this.performSync()
    try {
      return await this.syncPromise
    } finally {
      this.syncPromise = null
    }
  }

  async performSync() {
    this.clearError()
    this.isSyncing = true
    this.notifyListeners()

    try {
      const { dataGroup } = await initStorage()
      if (!dataGroup) throw new Error('请先在设置页创建或选择数据组')

      const fsPromises = getFsPromises()
      if (!fsPromises) throw new Error('数据组文件系统不可用')

      // 拉取后端最新状态后，才允许 universal-sync-v2 修改本地 PouchDB。
      assertFlushSucceeded(await flushGroup(), '同步前刷新数据组')

      for (const { name, instance } of DATABASES) {
        const database = instance()
        if (!database) throw new Error(`${name} 数据库尚未初始化`)

        try {
          await sync(database, fsPromises, `${DEFAULT_SYNC_DIR}/${name}`)
        } catch (error) {
          throw new Error(`同步 ${name} 失败：${error.message || String(error)}`, { cause: error })
        }
      }

      // 持久化三个库产生的全部远端变更；失败时不得记录成功时间。
      assertFlushSucceeded(await flushGroup(), '同步后写入数据组')
      this.lastSyncTime = new Date().toISOString()
      return true
    } catch (error) {
      this.lastError = error.message || String(error)
      console.error('[Sync]', error)
      return false
    } finally {
      this.isSyncing = false
      this.notifyListeners()
    }
  }
}

export const syncService = new SyncService()
export default syncService
