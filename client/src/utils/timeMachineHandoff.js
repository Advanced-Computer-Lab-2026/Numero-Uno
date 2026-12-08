// Opens the Graduation Time Machine on one student from another page (the Policy Sandbox). The student's id waits in
// sessionStorage for the Time Machine page, which reads it when it opens and then clears it.
const KEY = 'time-machine:open-student'

export function openInTimeMachine(studentId) {
  window.sessionStorage.setItem(KEY, studentId)
  window.location.hash = '/graduation-time-machine'
}

export const pendingTimeMachineStudent = () => window.sessionStorage.getItem(KEY)

export const clearTimeMachineStudent = () => window.sessionStorage.removeItem(KEY)
