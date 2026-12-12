const isApple =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)

export const MOD_KEY = isApple ? '⌘' : 'Ctrl+'
export const ALT_KEY = isApple ? '⌥' : 'Alt'
