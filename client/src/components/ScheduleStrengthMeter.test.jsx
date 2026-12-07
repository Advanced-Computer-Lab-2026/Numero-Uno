import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import ScheduleStrengthMeter from './ScheduleStrengthMeter'

const slot = (day, startTime, endTime) => ({ day, startTime, endTime, groupNumber: 1, room: 'H1' })
const course = (code, slots) => ({ offering: { id: code, course: { code }, slotTypes: Object.keys(slots) }, slots })
const week = (days) => days.map((day, index) => course(`C ${index}`, { lecture: slot(day, '10:15', '11:45'), tutorial: slot(day, '12:00', '13:30') }))
const draft = (entries) => ({ id: 'd1', student: { fullName: 'Malak Ashraf' }, creditHours: null, entries })
const allDays = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday']

it('asks for groups before rating an empty week', () => {
  render(<ScheduleStrengthMeter draft={draft([{ offering: { id: 'o1', course: { code: 'CSEN 301' }, slotTypes: ['lecture'] }, slots: {} }])} preferences={null} />)
  expect(screen.getByText('No rating yet.')).toBeInTheDocument()
  expect(screen.queryByRole('meter')).not.toBeInTheDocument()
})

it('rates the week, puts the student first and points at what to fix', async () => {
  const preferences = { items: [{ type: 'day-off', priority: 1, day: 'Thursday' }] }
  render(<ScheduleStrengthMeter draft={draft(week(allDays))} preferences={preferences} />)
  const meter = screen.getByRole('meter', { name: 'Schedule strength' })
  expect(Number(meter.getAttribute('aria-valuenow'))).toBeLessThan(65)
  expect(screen.getByRole('heading', { name: "Malak's preferences" })).toBeInTheDocument()
  expect(screen.getByText('2 classes on Thursday')).toBeInTheDocument()
  expect(screen.getByText('Malak asked for Thursday off.')).toBeInTheDocument()
  expect(screen.getByText('No free day besides Friday')).toBeInTheDocument()

  // Passed checks stay folded away until asked for.
  expect(screen.queryByText('No long gaps')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /Show \d+ passed checks?/ }))
  expect(screen.getByText('No long gaps')).toBeInTheDocument()
})

it('shows how much a change moved the score', () => {
  const { rerender } = render(<ScheduleStrengthMeter draft={draft(week(allDays))} preferences={null} />)
  const before = Number(screen.getByRole('meter').getAttribute('aria-valuenow'))
  rerender(<ScheduleStrengthMeter draft={draft(week(allDays.slice(0, 4)))} preferences={null} />)
  const after = Number(screen.getByRole('meter').getAttribute('aria-valuenow'))
  expect(after).toBeGreaterThan(before)
  expect(screen.getByText(`+${after - before}`, { exact: false })).toBeInTheDocument()
  expect(screen.getByText(new RegExp(`up ${after - before}\\.$`))).toBeInTheDocument()
})
