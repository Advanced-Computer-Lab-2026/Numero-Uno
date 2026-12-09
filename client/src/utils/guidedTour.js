// Whether a user has finished or skipped a guided tour (components/GuidedTour), remembered on this browser.

// The tour has been finished or skipped by this user on this browser.
export const tourSeenKey = (tourId, userId) => `guided-tour:${tourId}:${userId ?? 'anyone'}`
export const hasSeenTour = (tourId, userId) => {
  try {
    return window.localStorage.getItem(tourSeenKey(tourId, userId)) === 'seen'
  } catch {
    return false
  }
}
export const markTourSeen = (tourId, userId) => {
  try {
    window.localStorage.setItem(tourSeenKey(tourId, userId), 'seen')
  } catch {
    // Private mode or storage full: the tour simply offers itself again next time.
  }
}
