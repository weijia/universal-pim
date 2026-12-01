import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { db } from '../services/db'

export const useMessageStore = defineStore('messages', () => {
  const messages = ref([])
  const loading = ref(false)
  const searchQuery = ref('')
  const filterContact = ref('')
  const filterChannel = ref('')
  const filterActiveContacts = ref(false) // 新增：只显示活跃联系人（未归档）的消息
  const filterYear = ref('')
  const filterMonth = ref('')
  // 单人过滤（点击消息里的人名后只看这个人）：显示名 + 号码数字串 + 名称
  const filterPersonLabel = ref('')
  const filterPersonDigits = ref('')
  const filterPersonName = ref('')
  // 这个联系人名下的别名（含本名），用于把「名字对得上但还没写 contactId」的消息也收进来
  const filterPersonAliases = ref([])

  // 可用的消息渠道
  const channels = ['短信', '微信', 'WhatsApp', 'Telegram', 'Email', '其他']

  // 提取数字串，用于比对导入短信里的号码
  function digitsOf(str) {
    return (str || '').replace(/\D/g, '')
  }

  // 计算属性：过滤后的消息
  const filteredMessages = computed(() => {
    let result = [...messages.value]

    // 按联系人过滤（单人过滤时同时用 contactId、号码、名字/别名匹配，兼顾导入短信没有 contactId 的情况）
    if (filterContact.value || filterPersonDigits.value || filterPersonName.value || filterPersonAliases.value.length) {
      const contactId = filterContact.value
      const personDigits = filterPersonDigits.value
      const personName = filterPersonName.value
      const aliases = filterPersonAliases.value
      result = result.filter(m => {
        if (contactId && m.contactId === contactId) return true
        const rawName = (m.contactName || '').trim()
        // 号码匹配：≥7 位互相包含
        if (personDigits) {
          const msgDigits = digitsOf(m.contactName) || digitsOf(m.sourceAddress)
          if (msgDigits.length >= 7 && (msgDigits.includes(personDigits) || personDigits.includes(msgDigits))) return true
        }
        // 名字匹配只对“还没写 contactId”的消息生效，避免把另一个联系人名下、恰好同名的消息也拉进来
        if (!m.contactId) {
          if (personName && rawName === personName) return true
          if (aliases.length && aliases.some(a => (a || '').trim() === rawName)) return true
        }
        return false
      })
    }

    // 按渠道过滤
    if (filterChannel.value) {
      result = result.filter(m => m.channel === filterChannel.value)
    }

    // 按年份过滤
    if (filterYear.value) {
      result = result.filter(m => {
        const d = new Date(m.timestamp)
        return d.getFullYear().toString() === filterYear.value
      })
    }

    // 按月份过滤
    if (filterMonth.value) {
      result = result.filter(m => {
        const d = new Date(m.timestamp)
        const month = (d.getMonth() + 1).toString().padStart(2, '0')
        return month === filterMonth.value
      })
    }

    // 搜索过滤
    if (searchQuery.value.trim()) {
      const query = searchQuery.value.toLowerCase()
      result = result.filter(m => 
        m.content?.toLowerCase().includes(query) ||
        m.contactName?.toLowerCase().includes(query)
      )
    }

    // 按时间倒序排序
    result.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))

    return result
  })

  // 按联系人和渠道分组的消息
  const groupedMessages = computed(() => {
    const groups = {}
    
    filteredMessages.value.forEach(msg => {
      const key = `${msg.contactId}-${msg.channel}`
      if (!groups[key]) {
        groups[key] = {
          contactId: msg.contactId,
          contactName: msg.contactName,
          channel: msg.channel,
          messages: []
        }
      }
      groups[key].messages.push(msg)
    })

    return Object.values(groups)
  })

  // 初始化
  async function init() {
    loading.value = true
    try {
      await db.init()
      messages.value = await db.getAllMessages()
    } catch (error) {
      console.error('Failed to load messages:', error)
    } finally {
      loading.value = false
    }
  }

  // 添加消息
  async function addMessage(message) {
    const newMessage = await db.saveMessage({
      ...message,
      timestamp: message.timestamp || new Date().toISOString(),
      direction: message.direction || 'received'
    })
    messages.value.push(newMessage)
    return newMessage
  }

  // 更新消息
  async function updateMessage(message) {
    const updated = await db.saveMessage(message)
    const index = messages.value.findIndex(m => m._id === message._id)
    if (index !== -1) {
      messages.value[index] = updated
    }
    return updated
  }

  // 删除消息
  async function deleteMessage(id) {
    await db.deleteMessage(id)
    messages.value = messages.value.filter(m => m._id !== id)
  }

  // 获取某个联系人的所有消息
  function getMessagesByContact(contactId) {
    // 返回副本并按时间倒序，别依赖 PouchDB 的返回顺序
    return messages.value
      .filter(m => m.contactId === contactId)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
  }

  // 获取某个渠道的所有消息
  function getMessagesByChannel(channel) {
    return messages.value.filter(m => m.channel === channel)
  }

  // 设置过滤器
  function setFilters({ contact, channel, activeContacts, year, month }) {
    if (contact !== undefined) filterContact.value = contact
    if (channel !== undefined) filterChannel.value = channel
    if (activeContacts !== undefined) filterActiveContacts.value = activeContacts
    if (year !== undefined) filterYear.value = year
    if (month !== undefined) filterMonth.value = month
  }

  // 单人过滤：只看某一个人的所有消息
  function setPersonFilter({ contactId = '', label = '', digits = '', name = '', aliases = [] } = {}) {
    filterContact.value = contactId
    filterPersonLabel.value = label
    filterPersonDigits.value = digits
    filterPersonName.value = name
    filterPersonAliases.value = Array.isArray(aliases) ? aliases : []
  }

  // 清除单人过滤
  function clearPersonFilter() {
    filterContact.value = ''
    filterPersonLabel.value = ''
    filterPersonDigits.value = ''
    filterPersonName.value = ''
    filterPersonAliases.value = []
  }

  // 清除过滤器
  function clearFilters() {
    filterContact.value = ''
    filterPersonLabel.value = ''
    filterPersonDigits.value = ''
    filterPersonName.value = ''
    filterPersonAliases.value = []
    filterChannel.value = ''
    searchQuery.value = ''
    filterActiveContacts.value = false
    filterYear.value = ''
    filterMonth.value = ''
  }

  // 切换活跃联系人过滤
  function toggleActiveContactsFilter() {
    filterActiveContacts.value = !filterActiveContacts.value
  }

  return {
    messages,
    loading,
    searchQuery,
    filterContact,
    filterChannel,
    filterActiveContacts,
    filterYear,
    filterMonth,
    filterPersonLabel,
    filterPersonDigits,
    filterPersonName,
    filterPersonAliases,
    channels,
    filteredMessages,
    groupedMessages,
    init,
    addMessage,
    updateMessage,
    deleteMessage,
    getMessagesByContact,
    getMessagesByChannel,
    setFilters,
    setPersonFilter,
    clearPersonFilter,
    clearFilters,
    toggleActiveContactsFilter
  }
})
