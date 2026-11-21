import { SEASONS } from './termRules'

// Req 24: choosing what to copy. The server checks all of this too; these explain a problem next to the field
// before a request is sent.

export const idOf = (item) => item?.id ?? item?._id ?? item

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// "12 offerings", "1 offering", "no offerings"
export const offeringsLabel = (count) => (count ? plural(count, 'offering') : 'no offerings')

// termId -> how many offerings it has. An offering whose term no longer exists isn't counted.
export const countByTerm = (offerings) => {
  const counts = new Map()
  for (const offering of offerings) {
    const termId = idOf(offering.academicTerm)
    if (!termId) continue
    counts.set(termId, (counts.get(termId) ?? 0) + 1)
  }
  return counts
}

// Newest academic year first, the order the terms list uses.
export const academicYears = (terms) => [...new Set(terms.map((term) => term.academicYear))].sort().reverse()

// The seasons that have a term in `academicYear`, in calendar order.
export const seasonsIn = (terms, academicYear) =>
  SEASONS.filter((season) => terms.some((term) => term.academicYear === academicYear && term.season === season))

export const findTerm = (terms, academicYear, season) =>
  terms.find((term) => term.academicYear === academicYear && term.season === season)

// { field: message } for each problem with `values` ({ sourceAcademicYear, sourceSeason, targetTerm }); empty
// when they can be sent.
export function validateDuplication(values, terms, counts) {
  const errors = {}
  if (!values.sourceAcademicYear) errors.sourceAcademicYear = 'Choose the source academic year.'
  // The season list stays disabled until a year is chosen, so it only gets an error of its own after that.
  else if (!values.sourceSeason) errors.sourceSeason = 'Choose the source season.'
  if (!values.targetTerm) errors.targetTerm = 'Choose the target term.'

  const source = findTerm(terms, values.sourceAcademicYear, values.sourceSeason)
  const target = terms.find((term) => idOf(term) === values.targetTerm)
  if (source && !counts.get(idOf(source))) errors.sourceSeason = `${source.label} has no course offerings to copy.`
  if (source && target) {
    if (idOf(source) === idOf(target)) errors.targetTerm = 'Choose a target term different from the source term.'
    // Calendar days ("2026-09-20") compare correctly as text.
    else if (source.termStart >= target.termStart) errors.targetTerm = `Choose a term that comes after ${source.label}.`
  }
  return errors
}
