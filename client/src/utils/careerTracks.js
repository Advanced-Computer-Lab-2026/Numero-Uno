// Elective Career Explorer: career tracks and the electives that lead to each. The course catalogue has no track
// field, so the tracks live here, by course code: the team edits this one list to change them. A track is offered
// only when the student's major has at least one of its electives.
export const CAREER_TRACKS = [
  {
    id: 'ai',
    name: 'AI & Machine Learning',
    blurb: 'Systems that learn, reason and recognise patterns.',
    codes: ['CSEN 1005', 'CSEN 907', 'CSEN 1004', 'CSEN 1016'],
  },
  {
    id: 'data',
    name: 'Data Science',
    blurb: 'Finding answers in large amounts of data.',
    codes: ['CSEN 911', 'CSEN 1008', 'CSEN 1016', 'DMET 911'],
  },
  {
    id: 'mobile',
    name: 'Mobile & IoT',
    blurb: 'Apps for phones and networks of connected devices.',
    codes: ['CSEN 905', 'CSEN 1006', 'CSEN 910'],
  },
  {
    id: 'logic',
    name: 'Smart Systems & Logic',
    blurb: 'Solving hard problems with constraints, logic and fuzzy rules.',
    codes: ['CSEN 906', 'CSEN 907', 'CSEN 1004'],
  },
  {
    id: 'hci',
    name: 'Human-Computer Interaction',
    blurb: 'Designing software people find easy and pleasant to use.',
    codes: ['CSEN 909', 'CSEN 905', 'CSEN 1006'],
  },
]

// The tracks this student can follow, each with its electives from their curriculum (in the track's order).
export function tracksFor(courses) {
  const electives = new Map(courses.filter((course) => course.type === 'elective').map((course) => [course.code, course]))
  return CAREER_TRACKS.map((track) => ({
    ...track,
    courses: track.codes.map((code) => electives.get(code)).filter(Boolean),
  })).filter((track) => track.courses.length > 0)
}

// Where each of a track's electives stands, for the summary card: 'completed', 'current', 'ready' (can be taken next
// term), 'failed' (to retake) or 'locked', with the codes of the prerequisites still missing for a locked one.
export function trackProgress(track, courses, statuses) {
  const byId = new Map(courses.map((course) => [course.id, course]))
  const cleared = (id) => ['completed', 'current'].includes(statuses.get(id))
  return track.courses.map((course) => {
    const status = statuses.get(course.id)
    const state = ['completed', 'current', 'failed', 'locked'].includes(status) ? status : 'ready'
    const missing = course.prerequisites.filter((id) => !cleared(id)).map((id) => byId.get(id)?.code).filter(Boolean)
    return { course, state, missing }
  })
}
