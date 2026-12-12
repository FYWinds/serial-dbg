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
    <div class="input-wrap" :class="{ disabled: !connected }">
      <span class="prompt" aria-hidden="true">TX</span>
      <input
        v-model="text"
        type="text"
        aria-label="Command to transmit"
        :disabled="!connected"
        :placeholder="
          connected
            ? 'Send command and press Enter  (↑ / ↓ for history)'
            : 'Connect a serial port or WebSocket to transmit'
        "
        spellcheck="false"
        autocomplete="off"
        @keydown="onKeydown"
      />
    </div>
    <select
      v-model="ending"
      class="ending"
      aria-label="Line ending"
      :disabled="!connected"
      title="Line ending appended on send"
    >
      <option value="crlf">CR+LF</option>
      <option value="lf">LF</option>
      <option value="cr">CR</option>
      <option value="none">None</option>
    </select>
    <button type="button" class="primary send-btn" :disabled="!connected || !text" @click="send">
      <svg class="ic" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
        <path d="M14 2 7 9M14 2l-4.2 12-2.4-5.2L2 6.4 14 2Z" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      Send
    </button>
  </div>
</template>

<style scoped>
.send-bar {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 7px 12px;
  background: var(--bg-panel);
  border-top: 1px solid var(--border);
}

.input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  height: 30px;
  padding: 0 9px 0 6px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  transition:
    border-color 0.12s ease,
    box-shadow 0.12s ease;
}

.input-wrap:hover:not(.disabled) {
  border-color: var(--border-hover);
}

.input-wrap:focus-within {
  border-color: var(--accent);
  box-shadow: var(--accent-glow);
}

.input-wrap.disabled {
  opacity: 0.72;
  cursor: not-allowed;
}

.input-wrap.disabled input {
  opacity: 1;
}

.prompt {
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--accent);
  background: var(--accent-dim);
  padding: 2px 6px;
  border-radius: 4px;
  flex: none;
  user-select: none;
}

.input-wrap input {
  flex: 1;
  height: 28px;
  border: none;
  background: transparent;
  padding: 0;
  font-family: var(--mono);
  font-size: 12px;
}

.input-wrap input:focus {
  box-shadow: none;
}

.ending {
  font-family: var(--mono);
  font-size: 11px;
  flex: none;
}

.send-btn {
  padding: 0 13px;
}

.send-btn .ic {
  width: 13px;
  height: 13px;
}
</style>
