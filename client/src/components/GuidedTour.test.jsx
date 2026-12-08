import { afterEach, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import GuidedTour from './GuidedTour'

afterEach(() => window.localStorage.clear())

describe('GuidedTour', () => {
  it('skips parts that sit in a hidden page, so only the page on screen is shown around', async () => {
    render(
      <>
        <div hidden>
          <div className="part-a">Kept in the background</div>
        </div>
        <div className="part-b">On screen</div>
        <GuidedTour
          tourId="demo"
          userId="u1"
          open
          onClose={() => {}}
          steps={[
            { target: '.part-a', title: 'Hidden part', body: 'Not shown.' },
            { target: '.part-b', title: 'Visible part', body: 'Shown.' },
          ]}
        />
      </>,
    )

    expect(await screen.findByRole('dialog', { name: 'Visible part' })).toBeInTheDocument()
    expect(screen.getByText('Step 1 of 1')).toBeInTheDocument()
  })
})
