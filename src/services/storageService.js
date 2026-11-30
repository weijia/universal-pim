import { connectV2 } from 'zen-fs-config'

export const APP_ID = 'universal-pim'
export const DEFAULT_SYNC_DIR = '/sync'

let _repo = null
let _group = null
let _initPromise = null

/**
 * 将 DataGroup.fs 适配为 universal-sync-v2 的文件系统接口。
 * 所有路径均相对于数据组逻辑根，而不是某个后端的物理根。
 */
export function wrapSyncFs(fsPromises) {
  const decode = (value) => typeof value === 'string' ? value : new TextDecoder().decode(value)

  const mkdir = async (path, options) => {
    if (!options?.recursive) return fsPromises.mkdir(path, options)

    let current = path.startsWith('/') ? '/' : ''
    for (const segment of path.split('/').filter(Boolean)) {
      current = current === '/' ? `/${segment}` : current ? `${current}/${segment}` : segment
      if (await fsPromises.exists(current)) continue
      try {
        await fsPromises.mkdir(current, options)
      } catch (error) {
        // 另一写入者可能已同时创建该目录。
        if (!await fsPromises.exists(current)) throw error
      }
    }
  }

  const stat = async (path) => {
    const stats = await fsPromises.stat(path)
    if (typeof stats.isFile === 'function' && typeof stats.isDirectory === 'function') return stats

    // DataGroup 返回精简 Stats；按 POSIX mode 补回 universal-sync-v2 使用的方法。
    const fileType = (stats.mode || 0) & 0o170000
    return {
      ...stats,
      isFile: () => fileType === 0o100000,
      isDirectory: () => fileType === 0o040000,
      mtime: stats.mtime ?? new Date(stats.mtimeMs || 0)
    }
  }

  return {
    readFile: async (path, encoding = 'utf8') => decode(await fsPromises.readFile(path, encoding)),
    writeFile: async (path, data) => fsPromises.writeFile(path, typeof data === 'string' ? data : decode(data)),
    readdir: async (path) => fsPromises.readdir(path),
    mkdir,
    stat,
    unlink: async (path) => fsPromises.unlink(path),
    rename: async (from, to) => fsPromises.rename(from, to),
    exists: async (path) => fsPromises.exists(path)
  }
}

/** 连接配置组并恢复默认数据组；应用和 V2 UI 共享返回的 AppRepo。 */
export async function initStorage() {
  if (_repo && _group) return { repo: _repo, dataGroup: _group }
  if (_initPromise) return _initPromise

  _initPromise = (async () => {
    const repo = await connectV2(APP_ID)
    const dataGroup = await repo.getDefaultDataGroup()
    _repo = repo
    _group = dataGroup
    return { repo, dataGroup }
  })()

  try {
    return await _initPromise
  } catch (error) {
    _initPromise = null
    throw error
  }
}

/** 后端或数据组变更后，重新解析持久化描述符对应的默认组。 */
export async function refreshDataGroup() {
  const { repo } = await initStorage()
  const dataGroup = await repo.getDefaultDataGroup()
  _group = dataGroup
  return { repo, dataGroup }
}

export function getAppRepo() {
  return _repo
}

export function getDataGroup() {
  return _group
}

export function getFsPromises() {
  const promises = _group?.fs?.promises
  return promises ? wrapSyncFs(promises) : null
}

export async function flushGroup() {
  if (!_group) throw new Error('数据组尚未初始化')
  return _group.flush()
}
