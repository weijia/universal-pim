<template>
  <div v-if="visible" class="update-notice">
    <span class="update-text">
      发现新版本
      <strong v-if="remoteVersion">{{ remoteVersion }}</strong>
    </span>
    <button class="update-btn" @click="refresh">刷新</button>
    <button class="update-close" title="稍后再说" @click="dismiss">×</button>
  </div>
</template>

<script setup>
/**
 * 新版本自动提示
 *
 * 原理见 src/services/updateCheck.js：构建时把 version.json 一并产出到站点根，
 * 页面启动后拉取线上那份，和打进包里的 sha / buildTime 比对，不一致就提示。
 * 手动检查沿用同一份逻辑（设置页「关于」里的检查更新按钮）。
 *
 * 没有 SW、没有 PWA，纯静态比对，部署到任意静态托管都能用。
 */
import { onMounted, onUnmounted, ref } from 'vue'
import { applyUpdate, checkForUpdate } from '../services/updateCheck'

const POLL_MS = 10 * 60 * 1000
const DISMISS_KEY = 'pim_update_dismissed'

const visible = ref(false)
const remoteVersion = ref('')
const remoteKey = ref('')

let timer = null

async function checkOnce() {
  if (!import.meta.env.PROD) return
  const result = await checkForUpdate()
  if (result.status !== 'available') return

  const remote = result.remote || {}
  const key = remote.sha || `${remote.sha || ''}@${remote.buildTime || ''}`

  // 用户手动关掉后，同一个远端版本不再打扰
  try {
    if (sessionStorage.getItem(DISMISS_KEY) === key) return
  } catch {
    /* 隐私模式下忽略 */
  }

  remoteKey.value = key
  remoteVersion.value = remote.version || remote.tag || ''
  visible.value = true
}

function refresh() {
  applyUpdate()
}

function dismiss() {
  if (remoteKey.value) {
    try {
      sessionStorage.setItem(DISMISS_KEY, remoteKey.value)
    } catch {
      /* 隐私模式下忽略 */
    }
  }
  visible.value = false
}

onMounted(() => {
  if (!import.meta.env.PROD) return
  checkOnce()
  timer = setInterval(checkOnce, POLL_MS)
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
})
</script>

<style scoped>
.update-notice {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  z-index: 9999;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 10px;
  background: rgba(24, 24, 27, 0.96);
  color: #fff;
  font-size: 13px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
}

.update-text strong {
  margin-left: 6px;
  font-weight: 600;
}

.update-btn {
  padding: 4px 12px;
  border: none;
  border-radius: 6px;
  background: #fff;
  color: #18181b;
  font-size: 13px;
  cursor: pointer;
}

.update-btn:hover {
  background: #e4e4e7;
}

.update-close {
  border: none;
  background: transparent;
  color: #a1a1aa;
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}

.update-close:hover {
  color: #fff;
}
</style>
