import React, { useState } from 'react';
import { Bell, LogOut, User as UserIcon } from 'lucide-react';
import { formatTimestamp, markNotificationRead } from '@drixgo/shared';
import { ControlProvider, useControl } from './context/ControlContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { AdminControl } from './components/AdminControl.tsx';
import { PublicSite } from './components/PublicSite.tsx';

function ControlShell() {
  const {
    firebaseUser,
    userProfile,
    setAuthModalOpen,
    logout,
    notifications,
    taxis,
    incidents,
  } = useControl();

  const [notifOpen, setNotifOpen] = useState(false);
  const unreadCount = notifications.filter((n) => !n.read).length;
  const onlineFleet = taxis.filter((t) => t.isOnline).length;
  const openSos = incidents.filter((i) => i.status !== 'resolved').length;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F7F8FA]">
      <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-zinc-200 bg-white px-4 text-zinc-900 lg:px-6">
        <div className="flex items-center gap-2.5">
          <a href="/" className="text-lg font-bold tracking-tight text-zinc-900">DrixGO</a>
          <span className="rounded border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-700">Control</span>
        </div>
        <div className="hidden items-center gap-3 text-xs md:flex">
          <div className="rounded-md bg-zinc-100 px-3 py-1 font-medium text-zinc-700">Active Fleet: <span className="font-mono font-bold text-zinc-900">{onlineFleet}</span></div>
          {openSos > 0 && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-1 font-semibold text-red-700">{openSos} Open Safety Alert{openSos > 1 ? 's' : ''}</div>}
        </div>
        <div className="relative flex shrink-0 items-center gap-2">
          {firebaseUser ? <>
            <button type="button" onClick={() => setNotifOpen((o) => !o)} className="relative flex h-9 w-9 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100" aria-label="Notifications">
              <Bell className="h-4 w-4" />{unreadCount > 0 && <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 font-mono text-[10px] font-bold text-white">{unreadCount}</span>}
            </button>
            <button type="button" onClick={() => setAuthModalOpen(true)} className="flex h-9 items-center gap-2 rounded-lg bg-zinc-100 px-3 text-xs font-semibold text-zinc-900 hover:bg-zinc-200">
              <UserIcon className="h-3.5 w-3.5 text-zinc-600" /><span className="hidden max-w-[140px] truncate sm:inline">{userProfile?.displayName || firebaseUser.displayName || 'Operator'}</span>
            </button>
            <button type="button" onClick={() => void logout()} className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900" title="Sign out" aria-label="Sign out"><LogOut className="h-4 w-4" /></button>
            {notifOpen && <div className="absolute right-0 top-full z-50 mt-2 w-80 overflow-hidden rounded-xl border border-zinc-200 bg-white text-zinc-900 shadow-lg">
              <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3"><span className="text-sm font-bold">Notifications</span><button type="button" onClick={() => setNotifOpen(false)} className="text-xs text-zinc-500 hover:text-zinc-900">Close</button></div>
              <div className="max-h-72 divide-y divide-zinc-100 overflow-y-auto">{notifications.length === 0 ? <div className="p-5 text-center text-xs text-zinc-500">No notifications yet.</div> : notifications.map((n) => <button key={n.id} type="button" onClick={() => void markNotificationRead(n.id)} className={`w-full p-3.5 text-left hover:bg-zinc-50 ${n.read ? 'opacity-65' : 'bg-emerald-50/40'}`}><div className="text-xs font-bold text-zinc-900">{n.title}</div><div className="mt-0.5 text-[11px] text-zinc-600">{n.body}</div><div className="mt-1 font-mono text-[10px] text-zinc-400">{formatTimestamp(n.createdAt)}</div></button>)}</div>
            </div>}
          </> : <button type="button" onClick={() => setAuthModalOpen(true)} className="h-9 rounded-lg bg-zinc-900 px-4 text-xs font-semibold text-white hover:bg-zinc-800">Sign In</button>}
        </div>
      </header>
      <AdminControl />
      <AuthModal />
    </div>
  );
}

function ControlApp() {
  return <ErrorBoundary><ControlProvider><ControlShell /></ControlProvider></ErrorBoundary>;
}

export default function App() {
  return window.location.pathname === '/control' || window.location.pathname.startsWith('/control/')
    ? <ControlApp />
    : <PublicSite />;
}
