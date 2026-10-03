import './ui.css'

// Bordered, padded container for a grouped block of content. `wide` is for data pages (profile,
// tables); the default narrow width suits forms.
function Card({ wide = false, className = '', children, ...rest }) {
  const classes = ['card', wide ? 'card-wide' : '', className].filter(Boolean).join(' ')
  return (
    <section className={classes} {...rest}>
      {children}
    </section>
  )
}

export default Card
