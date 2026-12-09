import { describe, expect, it } from 'vitest'
import { CAREER_TRACKS, trackProgress, tracksFor } from './careerTracks'

const elective = (id, code, prerequisites = []) => ({ id, code, type: 'elective', prerequisites })

describe('career tracks', () => {
  const courses = [
    { id: 'c301', code: 'CSEN 301', type: 'core', prerequisites: [] },
    { id: 'c901', code: 'CSEN 901', type: 'core', prerequisites: ['c301'] },
    elective('nn', 'CSEN 1005'),
    elective('kr', 'CSEN 907', ['c901']),
    elective('fz', 'CSEN 1004'),
  ]

  it('offers only the tracks with electives in the student’s curriculum, in the track’s order', () => {
    const tracks = tracksFor(courses)
    expect(tracks.map((track) => track.id)).toEqual(['ai', 'logic'])
    expect(tracks[0].courses.map((course) => course.code)).toEqual(['CSEN 1005', 'CSEN 907', 'CSEN 1004'])
    expect(new Set(CAREER_TRACKS.map((track) => track.id)).size).toBe(CAREER_TRACKS.length)
  })

  it('says which electives are ready, taken, or locked and behind what', () => {
    const [ai] = tracksFor(courses)
    const statuses = new Map([
      ['c301', 'completed'],
      ['c901', 'available'],
      ['nn', 'available'],
      ['kr', 'locked'],
      ['fz', 'completed'],
    ])
    expect(trackProgress(ai, courses, statuses).map(({ course, state, missing }) => [course.code, state, missing])).toEqual([
      ['CSEN 1005', 'ready', []],
      ['CSEN 907', 'locked', ['CSEN 901']],
      ['CSEN 1004', 'completed', []],
    ])
  })
})
