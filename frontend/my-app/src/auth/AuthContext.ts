import { createContext } from 'react'
import type { AuthResponse, User } from '../types/api'

export interface AuthContextValue {
  user: User | null
  isLoading: boolean
  setAuthenticated: (auth: AuthResponse) => void
  logout: () => void
}

export const AuthContext = createContext<AuthContextValue | null>(null)
