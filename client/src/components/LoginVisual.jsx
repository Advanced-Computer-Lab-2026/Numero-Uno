import { useMediaQuery } from '../hooks/useMediaQuery'

const MEDIA = `${import.meta.env.BASE_URL}login-animation/`
const POSTER = `${MEDIA}login-animation-poster.jpg`

// Must match the min-width of the split-layout rules for .login-visual in App.css.
const SPLIT_LAYOUT = '(min-width: 900px)'
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)'

// React sets `muted` only as a DOM property; Safari also wants the attribute before it will autoplay.
const setMutedAttribute = (video) => {
  if (video) video.defaultMuted = true
}

// The decorative left half of the login page (Req 1): a silent looping video on a background that matches the
// video's own, so the frame edges disappear. Below 900px it renders nothing, so phones get the form alone and
// never download the video. With reduced motion on, it shows the still poster instead of playing.
function LoginVisual() {
  const isSplitLayout = useMediaQuery(SPLIT_LAYOUT)
  const prefersReducedMotion = useMediaQuery(REDUCED_MOTION)

  if (!isSplitLayout) return null

  return (
    <div className="login-visual">
      {prefersReducedMotion ? (
        <img className="login-visual-media" src={POSTER} alt="" aria-hidden="true" />
      ) : (
        <video
          ref={setMutedAttribute}
          className="login-visual-media"
          poster={POSTER}
          autoPlay
          muted
          loop
          playsInline
          aria-hidden="true"
        >
          <source src={`${MEDIA}login-animation.webm`} type="video/webm" />
          <source src={`${MEDIA}login-animation.mp4`} type="video/mp4" />
        </video>
      )}
    </div>
  )
}

export default LoginVisual
