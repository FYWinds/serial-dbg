<script setup lang="ts">
import { ref } from 'vue'
import type { LineEnding } from '../types'

defineProps<{ connected: boolean }>()

const emit = defineEmits<{ send: [text: string, ending: LineEnding] }>()

const text = ref('')
const ending = ref<LineEnding>('crlf')

/** Shell-style history, newest last. ↑/↓ walk it. */
const history = ref<string[]>([])
const cursor = ref(-1)

function send(): void {
  const value = text.value
  if (!value) return
  emit('send', value, ending.value)
  if (history.value[history.value.length - 1] !== value) {
    history.value.push(value)
    if (history.value.length > 100) history.value.shift()
  }
  cursor.value = -1
  text.value = ''
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    send()
    return
  }
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
  if (!history.value.length) return
  e.preventDefault()

  if (e.key === 'ArrowUp') {
    cursor.value = cursor.value < 0 ? history.value.length - 1 : Math.max(0, cursor.value - 1)
    text.value = history.value[cursor.value]
  } else {
    if (cursor.value < 0) return
    cursor.value++
    if (cursor.value >= history.value.length) {
      cursor.value = -1
      text.value = ''
    } else {
      text.value = history.value[cursor.value]
    }
  }
}
</script>

<template>
  <div class="send-bar">
    <span class="prompt">›</span>
    <input
      v-model="text"
      type="text"
      :disabled="!connected"
      :placeholder="
        connected ? 'Type a command and press Enter  (↑/↓ for history)' : 'Not connected'
      "
      spellcheck="false"
      autocomplete="off"
      @keydown="onKeydown"
    />
    <select v-model="ending" :disabled="!connected" title="Line ending appended on send">
      <option value="crlf">CR+LF</option>
      <option value="lf">LF</option>
      <option value="cr">CR</option>
      <option value="none">None</option>
    </select>
    <button class="primary" :disabled="!connected || !text" @click="send">Send</button>
  </div>
</template>

<style scoped>
.send-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  background: var(--bg-panel);
  border-top: 1px solid var(--border);
}

.prompt {
  font-family: var(--mono);
  font-size: 15px;
  color: var(--accent);
  flex: none;
}

.send-bar input {
  flex: 1;
  font-family: var(--mono);
  font-size: 12px;
}

.send-bar select {
  font-size: 11px;
  padding: 4px 6px;
  flex: none;
}
</style>
