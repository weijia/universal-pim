<template>
  <div id="app">
    <div v-if="syncError" class="sync-startup-error" role="alert">
      数据同步失败：{{ syncError }}
    </div>
    <router-view />
    <UpdateNotice />
  </div>
</template>

<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { useContactStore } from './stores/contactStore'
import { useMessageStore } from './stores/messageStore'
import { initStorage } from './services/storageService'
import { syncService } from './services/syncService'
import UpdateNotice from './components/UpdateNotice.vue'

const contactStore = useContactStore()
const messageStore = useMessageStore()
const syncError = ref(null)
let removeSyncListener = null

onMounted(async () => {
  removeSyncListener = syncService.addListener((status) => {
    syncError.value = status.lastError
  })

  // 先展示浏览器中的本地数据，远端不可用时不阻塞应用。
  await contactStore.init()
  await messageStore.init()

  try {
    await initStorage()
  } catch (error) {
    console.error('[Storage] Connect V2 初始化失败:', error)
  }

  if (await syncService.sync()) {
    await contactStore.init()
    await messageStore.init()
  }
  syncService.startAutoSync()
})

onUnmounted(() => {
  removeSyncListener?.()
  syncService.stopAutoSync()
})
</script>

<style scoped>
.sync-startup-error {
  margin-bottom: 16px;
  padding: 12px 16px;
  color: #991b1b;
  background: #fef2f2;
  border: 1px solid #fecaca;
  border-radius: 8px;
}
</style>
