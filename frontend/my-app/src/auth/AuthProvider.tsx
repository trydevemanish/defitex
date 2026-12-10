import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { authApi } from '../api/services'
import { onAuthenticationExpired } from '../api/client'
import type { AuthResponse } from '../types/api'
import { AuthContext } from './AuthContext'
import type { AuthContextValue } from './AuthContext'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthContextValue['user']>(null)
  const [isLoading, setIsLoading] = useState(() => Boolean(sessionStorage.getItem('accessToken')))

  const logout = useCallback(() => {
    sessionStorage.removeItem('accessToken')
    setUser(null)
  }, [])

  const setAuthenticated = useCallback((auth: AuthResponse) => {
    sessionStorage.setItem('accessToken', auth.accessToken)
    setUser(auth.user)
  }, [])

  useEffect(() => {
    const unsubscribe = onAuthenticationExpired(logout)
    const token = sessionStorage.getItem('accessToken')
    if (!token) {
      return unsubscribe
    }

    authApi.me()
      .then(({ data }) => setUser(data))
      .catch(logout)
      .finally(() => setIsLoading(false))
    return unsubscribe
  }, [logout])

  const value = useMemo(
    () => ({ user, isLoading, setAuthenticated, logout }),
    [user, isLoading, setAuthenticated, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
