// Avatar letters: the first letters of the first two words of a name, skipping titles such as "Dr.".
export const initials = (fullName = '') =>
  fullName
    .split(/\s+/)
    .filter((word) => word && !word.endsWith('.'))
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('')
