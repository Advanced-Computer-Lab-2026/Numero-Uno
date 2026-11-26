// Brief visual confirmations ("Saved") shown at the bottom right after a successful change. Pages still show and
// announce their own messages; toasts are a glanceable extra with an accessible dismiss control.
let nextId = 0
let toasts = []
const listeners = new Set()
const emit = () => listeners.forEach((listener) => listener(toasts))

export const toast = {
  show(message, tone = 'success', ms = 2600) {
    if (toasts.some(item => item.message === message && item.tone === tone)) return
    nextId += 1
    const id = nextId
    toasts = [...toasts.slice(-2), { id, message, tone }]
    emit()
    setTimeout(() => toast.dismiss(id), ms)
  },
  dismiss(id) {
    toasts = toasts.filter((item) => item.id !== id)
    emit()
  },
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
}
