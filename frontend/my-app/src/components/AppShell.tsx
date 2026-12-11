import {
  Bot,
  BriefcaseBusiness,
  ChevronDown,
  FileUp,
  LayoutDashboard,
  LogOut,
  Menu,
  Users,
  Workflow,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'

const navigation = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/jobs', label: 'Jobs', icon: BriefcaseBusiness },
  { to: '/candidates', label: 'Candidates', icon: Users, end: true },
  { to: '/applications', label: 'Applications', icon: Workflow, end: true },
  { to: '/candidates/import', label: 'CSV import', icon: FileUp },
  { to: '/assistant', label: 'AI assistant', icon: Bot },
]

const titles: Array<[string, string]> = [
  ['/jobs', 'Jobs'],
  ['/candidates/import', 'Candidate import'],
  ['/candidates', 'Candidates'],
  ['/applications', 'Applications'],
  ['/assistant', 'AI assistant'],
]

export function AppShell() {
  const { user, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const pageTitle =
    titles.find(([path]) => location.pathname.startsWith(path))?.[1] ??
    (location.pathname === '/' ? 'Overview' : 'Recruitment workspace')

  function signOut() {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-[#f7f8fc] text-slate-900">
      {sidebarOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-0 z-30 bg-slate-950/35 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-[260px] flex-col border-r border-slate-200 bg-white transition-transform lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-[76px] items-center justify-between border-b border-slate-100 px-6">
          <NavLink to="/" className="flex items-center gap-3" onClick={() => setSidebarOpen(false)}>
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-indigo-600 text-white">
              <BriefcaseBusiness className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-bold tracking-tight text-slate-950">TalentDesk</span>
              <span className="block text-[11px] text-slate-400">Recruitment workspace</span>
            </span>
          </NavLink>
          <button className="icon-button lg:hidden" aria-label="Close menu" onClick={() => setSidebarOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4 pt-7">
          <p className="px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Workspace</p>
          <nav className="mt-3 space-y-1">
            {navigation.filter(({ to }) => user?.role !== 'VIEWER' || (to !== '/candidates/import' && to !== '/assistant')).map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                    isActive
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-[17px] w-[17px]" />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="mt-auto border-t border-slate-100 p-4">
          <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-indigo-100 text-xs font-bold text-indigo-700">
              {user?.name.slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-slate-800">{user?.name}</p>
              <p className="truncate text-[11px] text-slate-500">{user?.role.toLowerCase()}</p>
            </div>
            <button className="icon-button" aria-label="Log out" title="Log out" onClick={signOut}>
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="min-h-screen lg:pl-[260px]">
        <header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-slate-200 bg-white/90 px-5 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <button className="icon-button lg:hidden" aria-label="Open navigation" onClick={() => setSidebarOpen(true)}>
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <p className="text-[11px] text-slate-400">Workspace / <span className="text-slate-600">{pageTitle}</span></p>
              <h2 className="mt-0.5 text-sm font-semibold text-slate-900">{pageTitle}</h2>
            </div>
          </div>
          <div className="hidden items-center gap-2 text-xs text-slate-500 sm:flex">
            <span className={`h-2 w-2 rounded-full ${user?.role === 'VIEWER' ? 'bg-amber-400' : 'bg-emerald-500'}`} />
            <span>{user?.role === 'VIEWER' ? 'Read-only access' : 'Workspace active'}</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1440px] px-5 py-7 sm:px-8 lg:px-10 lg:py-9">
          {user?.role === 'VIEWER' && (
            <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              Your account has read-only access. Ask an administrator to assign a recruiter role to manage records.
            </div>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
