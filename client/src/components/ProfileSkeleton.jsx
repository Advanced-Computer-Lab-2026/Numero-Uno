import { Fragment } from 'react'
import Skeleton from './ui/Skeleton'

// Placeholder in the shape of ProfileDetails while the profile loads. The role is already known from
// login, so students get the longer layout straight away and nothing jumps when the data arrives.
const ROWS_FOR_EVERYONE = 3
const ROWS_FOR_STUDENTS = 10
const ROW_HEIGHT = 26 // one line of real text (18px x 1.45), so rows don't grow when the data arrives

function ProfileSkeleton({ isStudent }) {
  const rows = isStudent ? ROWS_FOR_STUDENTS : ROWS_FOR_EVERYONE
  const labelWidth = isStudent ? 150 : 85 // about the width of the longest real label in each layout

  return (
    <div role="status">
      <span className="visually-hidden">Loading your profile...</span>
      <div className="details" aria-hidden="true">
        {Array.from({ length: rows }, (_, i) => (
          <Fragment key={i}>
            <Skeleton width={labelWidth} height={ROW_HEIGHT} />
            <Skeleton width={i % 2 ? '45%' : '70%'} height={ROW_HEIGHT} />
          </Fragment>
        ))}
      </div>
    </div>
  )
}

export default ProfileSkeleton
