import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AuthProvider } from './AuthProvider'
import { ProtectedRoute } from './ProtectedRoute'

describe('ProtectedRoute', () => {
  it('redirects an unauthenticated visitor to sign in', async () => {
    vi.stubGlobal('fetch', vi.fn())
    render(
      <MemoryRouter initialEntries={['/private']}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<p>Sign-in page</p>} />
            <Route element={<ProtectedRoute />}>
              <Route path="/private" element={<p>Private recruitment data</p>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByText('Sign-in page')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Private recruitment data')).not.toBeInTheDocument())
  })
})
