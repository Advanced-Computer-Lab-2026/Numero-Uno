import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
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

// Stage 2: the exact change, Apply, Undo.
const thu = { id: 't2', type: 'tutorial', groupNumber: 2, day: 'Thursday', startTime: '08:30', endTime: '10:00', room: 'C4' }
const tue = { id: 't1', type: 'tutorial', groupNumber: 1, day: 'Tuesday', startTime: '10:15', endTime: '11:45', room: 'C4' }
const lecture = { id: 'l1', type: 'lecture', groupNumber: 1, day: 'Monday', startTime: '08:30', endTime: '10:30', room: 'H1' }
const editableDraft = (tutorial) => ({ id: 'd1', updatedAt: tutorial.id, student: { fullName: 'Malak Ashraf' }, creditHours: null,
  entries: [{ offering: { id: 'elct', course: { code: 'ELCT 301' }, slotTypes: ['lecture', 'tutorial'] }, slots: { lecture, tutorial } }] })
const groupsFor = (chosen) => ({ success: true, data: { types: [
  { type: 'lecture', slots: [{ ...lecture, assigned: true, remainingCapacity: 20 }] },
  { type: 'tutorial', slots: [{ ...thu, assigned: chosen === 't2', remainingCapacity: 9 }, { ...tue, assigned: chosen === 't1', remainingCapacity: 23 }] },
] } })

it('offers the exact group change, applies it and can undo it', async () => {
  const preferences = { items: [{ type: 'day-off', priority: 1, day: 'Thursday' }] }
  let chosen = 't2'
  const calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, options = {}) => {
    if (options.method === 'PUT') {
      chosen = JSON.parse(options.body).slotId
      calls.push(chosen)
      return { ok: true, status: 200, json: async () => ({ success: true, data: { draft: editableDraft(chosen === 't1' ? tue : thu) } }) }
    }
    return { ok: true, status: 200, json: async () => groupsFor(chosen) }
  }))
  function Harness() {
    const [draft, setDraft] = useState(editableDraft(thu))
    return <ScheduleStrengthMeter draft={draft} preferences={preferences} token="t" editable onChanged={setDraft} onSessionExpired={vi.fn()} />
  }
  render(<Harness />)
  expect(await screen.findByText('Best next change')).toBeInTheDocument()
  const before = Number(screen.getByRole('meter').getAttribute('aria-valuenow'))

  const [apply] = screen.getAllByRole('button', { name: 'Apply: move ELCT 301 Tutorial to group 1 (Tue 10:15)' })
  await userEvent.click(apply)
  expect(await screen.findByText('ELCT 301 Tutorial moved to group 1 (Tue 10:15).')).toBeInTheDocument()
  expect(calls).toEqual(['t1'])
  expect(Number(screen.getByRole('meter').getAttribute('aria-valuenow'))).toBeGreaterThan(before)

  await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
  expect(await screen.findByText('Undone: ELCT 301 Tutorial is back in group 2 (Thu 08:30).')).toBeInTheDocument()
  expect(calls).toEqual(['t1', 't2'])
  vi.unstubAllGlobals()
})

it('shows no suggestions on a schedule that is not a draft', () => {
  render(<ScheduleStrengthMeter draft={editableDraft(thu)} preferences={null} token="t" editable={false} />)
  expect(screen.queryByText('Best next change')).not.toBeInTheDocument()
  expect(screen.queryByText('Looking for better groups…')).not.toBeInTheDocument()
})
