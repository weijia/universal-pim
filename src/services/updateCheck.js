/**
 * 更新检查（版本清单通道）
 *
 * 参考 my-skills/pwa-update-toast 的「手动强制检查」一节：本应用没有 Service Worker，
 * 所以只有一条通道 —— 构建时一起产出到站点根的 version.json。
 *
 * 约定：
 *   - 任何异常都不 throw，只写进返回结构，按钮上给出可诊断原因；
 *   - 状态只有三种：available / latest / unknown，拿不准就说 unknown，不猜。
 */
import { BUILD_TIME, COMMIT_SHA, VERSION } from '../version'

const DEFAULT_TIMEOUT = 8000

/**
 * 打包后 version.json 发在站点根，URL 由当前文档的 base 推导。
 *
 * 不加 ?t= 之类的防缓存参数：有些部署平台（带签名的静态托管、按路径分发的
 * 网关）会把它不认识的查询串当成非法请求，直接回 404 JSON
 * （例如 {"code":"not_found","message":"File with such name does not exist."}）。
 * 绕过缓存靠 fetch 的 cache: 'no-store' 就够了。
 */
export function resolveVersionUrl(base) {
  const docBase = base || (typeof document !== 'undefined' ? document.baseURI : undefined)
  const root = docBase || (typeof location !== 'undefined' ? location.href : './')
  return new URL('version.json', root).toString()
}

export function localVersion() {
  return { version: VERSION, sha: COMMIT_SHA, buildTime: BUILD_TIME }
}

async function fetchManifest(url, timeout) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), timeout) : null
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller ? controller.signal : undefined
    })
    if (!res.ok) {
      // 部署平台 404 时经常回一段自家格式的 JSON（如 {"code":"not_found",...}），
      // 把里面的 message 提出来，比只显示 "HTTP 404" 好排查。
      const body = await res.text().catch(() => '')
      let detail = ''
      try {
        const parsed = JSON.parse(body)
        detail = parsed?.message || parsed?.error || ''
      } catch {
        detail = body.slice(0, 120)
      }
      throw new Error(`HTTP ${res.status}${detail ? `：${detail}` : ''}`)
    }
    const text = await res.text()
    try {
      return JSON.parse(text)
    } catch {
      throw new Error('返回内容不是 JSON（可能被部署平台改写成了 404 页面）')
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * 检查是否有更新
 * @returns {Promise<{status:'available'|'latest'|'unknown', message:string, local:object, remote:object|null, checkedAt:number}>}
 */
export async function checkForUpdate({ timeout = DEFAULT_TIMEOUT, base } = {}) {
  const local = localVersion()
  const checkedAt = Date.now()

  if (!import.meta.env.PROD) {
    return {
      status: 'unknown',
      message: '当前是开发模式（Vite dev 不在站点根产出 version.json），只能在部署后的页面检查线上版本',
      local,
      remote: null,
      checkedAt
    }
  }

  const url = resolveVersionUrl(base)
  let remote = null
  try {
    remote = await fetchManifest(url, timeout)
  } catch (e) {
    const reason = e?.name === 'AbortError' ? `请求超时（${timeout}ms）` : e?.message || String(e)
    return {
      status: 'unknown',
      message: `拿不到线上 version.json：${reason}`,
      local,
      remote: null,
      checkedAt
    }
  }

  const remoteSha = typeof remote?.sha === 'string' ? remote.sha : ''
  const shaKnown = remoteSha && remoteSha !== 'unknown'
  const localShaKnown = local.sha && local.sha !== 'unknown'

  if (shaKnown && localShaKnown) {
    if (remoteSha === local.sha) {
      return { status: 'latest', message: '已是最新版本（远端与本机的提交一致）', local, remote, checkedAt }
    }
    return {
      status: 'available',
      message: `发现新版本 ${remote.version || remoteSha}（${local.sha} → ${remoteSha}）`,
      local,
      remote,
      checkedAt
    }
  }

  // sha 不可用（仓库没提交信息等）时退化为 buildTime 比对
  if (remote?.buildTime && local.buildTime) {
    if (remote.buildTime === local.buildTime) {
      return { status: 'latest', message: '已是最新版本（远端与本机构建时间一致）', local, remote, checkedAt }
    }
    return {
      status: 'available',
      message: `发现新版本 ${remote.version || ''}（构建时间 ${local.buildTime} → ${remote.buildTime}）`,
      local,
      remote,
      checkedAt
    }
  }

  return {
    status: 'unknown',
    message: '线上清单缺少可比对的 sha / buildTime，无法判断',
    local,
    remote,
    checkedAt
  }
}

/**
 * 重载页面。
 *
 * 不要往当前 URL 上追加 `_u=...` 之类的参数：带签名的静态托管、按路径分发的
 * 网关会把不认识的查询串变成非法请求，直接返回 404 JSON
 * （{"code":"not_found","message":"File with such name does not exist."}），
 * 用户看到的就是一页错误而不是应用。原样 location.reload() 会按
 * Cache-Control 重新校验 HTML，本身就是最安全的“刷新”。
 */
export function reloadWithBuster() {
  try {
    location.reload()
  } catch {
    location.href = location.href
  }
}

/**
 * 应用更新：本应用没有 SW，能做的就是把缓存里的旧资源绕开。
 * 有 Cache Storage（曾经装过 SW / 被 Workbox 预缓存过）时顺手清掉。
 */
export async function applyUpdate() {
  try {
    if (typeof caches !== 'undefined' && caches?.keys) {
      const keys = await caches.keys()
      await Promise.all(keys.map(k => caches.delete(k)))
    }
  } catch {
    // 清缓存失败不影响重载
  }
  reloadWithBuster()
}
