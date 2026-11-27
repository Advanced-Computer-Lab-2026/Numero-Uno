import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import ShellExtras from './ShellExtras'
import { toast } from '../utils/toast'

describe('failure notifications', () => {
  it('announces the failure message and provides a dismiss control', () => {
    const view = render(<ShellExtras onNavigate={() => {}} />)
    act(() => toast.show('The database connection is temporarily unavailable. Please try again shortly.', 'error'))
    const popup = screen.getByRole('alert')
    expect(popup).toHaveClass('toast-error')
    expect(popup).toHaveTextContent('Something needs your attention')
    expect(popup).toHaveTextContent('database connection is temporarily unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss notification' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    view.unmount()
  })
})
