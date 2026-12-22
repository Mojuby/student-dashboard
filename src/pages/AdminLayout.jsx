
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth/context';

const links = [
  { to: '/admin', label: 'Overview', icon: '⌂', end: true },
  { to: '/admin/onboarding', label: 'Onboarding', icon: '◈' },
  { to: '/admin/learners', label: 'Learners', icon: '♙' },
  { to: '/admin/facilitators', label: 'Facilitators', icon: '♧' },
  { to: '/admin/assessments', label: 'Assessments', icon: '▤', badge: 'requests' },
  { to: '/admin/schedule', label: 'Schedule', icon: '▦' },
  { to: '/admin/attendance', label: 'Attendance', icon: '✓' },
  { to: '/admin/grading', label: 'Grading', icon: '✎' },
  { to: '/admin/scores', label: 'Scores', icon: '▥' },
  { to: '/admin/surveys', label: 'Surveys', icon: '☷' },
  { to: '/admin/groups', label: 'Capstone Groups', icon: '♧' },
  { to: '/admin/analytics', label: 'Analytics', icon: '▥' },
  { to: '/admin/reports', label: 'Reports', icon: '▧' },
  { to: '/admin/feedback', label: 'Feedback', icon: '✉', badge: 'feedback' },
  { to: '/admin/activity', label: 'Activity Log', icon: '◷' },
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const { pathname } = useLocation();

  const [openFeedback, setOpenFeedback] = useState(0);
  const [openRequests, setOpenRequests] = useState(0);

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const load = () => {
      api('/admin/feedback/summary')
        .then((r) => setOpenFeedback(r.open))
        .catch(() => {});

      api('/admin/change-requests/summary')
        .then((r) => setOpenRequests(r.open))
        .catch(() => {});
    };

    load();

    window.addEventListener('fv:feedback-changed', load);
    window.addEventListener('fv:requests-changed', load);

    return () => {
      window.removeEventListener('fv:feedback-changed', load);
      window.removeEventListener('fv:requests-changed', load);
    };
  }, [pathname]);

  // Close the mobile menu whenever the admin navigates.
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const getBadge = (type) => {
    if (type === 'feedback') return openFeedback;
    if (type === 'requests') return openRequests;
    return 0;
  };

  const sidebarWidth = collapsed ? 'lg:w-[76px]' : 'lg:w-[260px]';

  return (
    <div className="min-h-screen bg-slate-50 font-body text-slate-800">

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-[68px] items-center justify-between border-b border-slate-200 bg-white px-4 shadow-sm lg:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileOpen}
            className="flex h-10 w-10 items-center justify-center rounded-xl text-2xl text-brand-navy transition hover:bg-slate-100"
          >
            ☰
          </button>

          <div>
            <p className="text-base font-extrabold tracking-tight text-brand-navy">
              FUSE <span className="text-brand-blue">VARSITY</span>
            </p>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-400">
              Admin workspace
            </p>
          </div>
        </div>

        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-blue text-sm font-bold text-white">
          {(user?.email || 'A').charAt(0).toUpperCase()}
        </div>
      </header>

      {/* Mobile backdrop */}
      <div
        onClick={() => setMobileOpen(false)}
        className={`fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[2px] transition-opacity duration-300 lg:hidden ${
          mobileOpen
            ? 'visible opacity-100'
            : 'invisible pointer-events-none opacity-0'
        }`}
        aria-hidden="true"
      />

      {/* Sidebar */}
      <aside
        className={`
          fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col
          bg-brand-navy text-white shadow-2xl
          transition-all duration-300 ease-in-out
          ${sidebarWidth}
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
          lg:translate-x-0
        `}
      >

        {/* Sidebar branding */}
        <div className="flex h-[76px] shrink-0 items-center justify-between border-b border-white/10 px-5">
          <div className={`overflow-hidden ${collapsed ? 'lg:hidden' : ''}`}>
            <p className="whitespace-nowrap text-xl font-extrabold tracking-tight">
              FUSE <span className="text-blue-300">VARSITY</span>
            </p>
            <p className="mt-0.5 whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">
              Admin workspace
            </p>
          </div>

          <div className="hidden lg:block">
            <button
              type="button"
              onClick={() => setCollapsed(!collapsed)}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-xl text-white/60 transition hover:bg-white/10 hover:text-white"
            >
              {collapsed ? '»' : '«'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-xl text-white/70 transition hover:bg-white/10 hover:text-white lg:hidden"
          >
            ×
          </button>
        </div>

        {/* Navigation */}
        <nav
          aria-label="Admin navigation"
          className="flex-1 space-y-1 overflow-y-auto px-3 py-5"
        >
          <p className={`mb-3 px-3 text-[10px] font-bold uppercase tracking-[0.18em] text-white/35 ${collapsed ? 'lg:hidden' : ''}`}>
            Workspace
          </p>

          {links.map(({ to, label, icon, end, badge }) => {
            const count = getBadge(badge);

            return (
              <NavLink
                key={to}
                to={to}
                end={end}
                title={collapsed ? label : undefined}
                onClick={() => setMobileOpen(false)}
                className={({ isActive }) => `
                  group relative flex items-center gap-3 rounded-xl px-3 py-3
                  text-sm font-medium transition-all duration-200
                  ${
                    isActive
                      ? 'bg-brand-blue text-white shadow-lg shadow-blue-950/20'
                      : 'text-white/65 hover:bg-white/10 hover:text-white'
                  }
                  ${collapsed ? 'lg:justify-center lg:px-0' : ''}
                `}
              >
                {({ isActive }) => (
                  <>
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center text-lg">
                      {icon}
                    </span>

                    <span className={`flex-1 whitespace-nowrap ${collapsed ? 'lg:hidden' : ''}`}>
                      {label}
                    </span>

                    {count > 0 && (
                      <span
                        aria-label={`${count} ${badge === 'feedback' ? 'open feedback items' : 'change requests'}`}
                        className="flex min-w-[21px] items-center justify-center rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-slate-900"
                      >
                        {count > 99 ? '99+' : count}
                      </span>
                    )}

                    {isActive && (
                      <span className="absolute left-0 top-1/2 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-white" />
                    )}
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* User section */}
        <div className="shrink-0 border-t border-white/10 p-3">
          <div className={`mb-3 flex items-center gap-3 rounded-xl bg-white/5 p-3 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-400/20 text-sm font-bold text-blue-200">
              {(user?.email || 'A').charAt(0).toUpperCase()}
            </div>

            <div className={`min-w-0 flex-1 ${collapsed ? 'lg:hidden' : ''}`}>
              <p className="truncate text-xs font-semibold text-white">
                Administrator
              </p>
              <p className="truncate text-[10px] text-white/45">
                {user?.email}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            title={collapsed ? 'Logout' : undefined}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-white/65 transition hover:bg-red-500/15 hover:text-red-300 ${collapsed ? 'lg:justify-center lg:px-0' : ''}`}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center text-lg">
              ↪
            </span>
            <span className={collapsed ? 'lg:hidden' : ''}>
              Sign out
            </span>
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className={`min-h-screen transition-all duration-300 ease-in-out ${collapsed ? 'lg:ml-[76px]' : 'lg:ml-[260px]'}`}>

        {/* Desktop header */}
        <header className="hidden h-[76px] items-center justify-between border-b border-slate-200 bg-white px-8 lg:flex">
          <div>
            <p className="text-sm font-semibold text-slate-800">
              Administration
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              Manage your FUSE Varsity learning experience
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-sm font-bold text-brand-blue">
              {(user?.email || 'A').charAt(0).toUpperCase()}
            </div>
            <span className="max-w-[220px] truncate text-xs font-medium text-slate-500">
              {user?.email}
            </span>
          </div>
        </header>

        {/* Page content */}
        <main className="min-w-0 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
