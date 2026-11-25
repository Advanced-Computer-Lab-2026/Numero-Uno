// How many API requests are in flight right now, for the thin loading bar at the top of the app. The API client
// calls begin()/end() around each request; the bar subscribes.
let active = 0
const listeners = new Set()

const emit = () => listeners.forEach((listener) => listener(active))

export const networkActivity = {
  begin() {
    active += 1
    emit()
  },
  end() {
    active = Math.max(0, active - 1)
    emit()
  },
  subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  },
  get count() {
    return active
  },
}
