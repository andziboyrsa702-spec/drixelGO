import React, { useState } from 'react';
import { Bell, LogOut, User as UserIcon } from 'lucide-react';
import { formatTimestamp, markNotificationRead } from '@drixgo/shared';
import { ControlProvider, useControl } from './context/ControlContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { AuthModal } from './components/AuthModal.tsx';
import { AdminControl } from './components/AdminControl.tsx';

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
    <div className="h-screen flex flex-col overflow-hidden bg-[#F7F8FA]">

      {/* Clean Operations Header */}
      <header className="h-14 shrink-0 bg-white text-zinc-900 border-b border-zinc-200 px-4 lg:px-6 flex items-center justify-between gap-4 z-30">
        <div className="flex items-center gap-2.5">
          <span className="text-lg font-bold tracking-tight text-zinc-900">DrixGO</span>
          <span className="px-2 py-0.5 rounded bg-zinc-100 border border-zinc-200 text-zinc-700 text-[11px] font-semibold uppercase tracking-wide">
            Control
          </span>
        </div>

        <div className="hidden md:flex items-center gap-3 text-xs">
          <div className="px-3 py-1 rounded-md bg-zinc-100 text-zinc-700 font-medium">
            Active Fleet: <span className="font-mono font-bold text-zinc-900">{onlineFleet}</span>
          </div>
          {openSos > 0 && (
            <div className="px-3 py-1 rounded-md bg-red-50 border border-red-200 text-red-700 font-semibold">
              {openSos} Open Safety Alert{openSos > 1 ? 's' : ''}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 relative">
          {firebaseUser ? (
            <>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative h-9 w-9 flex items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-red-600 text-white font-mono text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="h-9 px-3 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-900 flex items-center gap-2"
              >
                <UserIcon className="w-3.5 h-3.5 text-zinc-600" />
                <span className="hidden sm:inline max-w-[140px] truncate">
                  {userProfile?.displayName || firebaseUser.displayName || 'Operator'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void logout()}
                className="h-9 w-9 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>

              {notifOpen && (
                <div className="absolute right-0 top-full mt-2 w-80 bg-white text-zinc-900 border border-zinc-200 rounded-xl shadow-lg overflow-hidden z-50">
                  <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between">
                    <span className="text-sm font-bold">Notifications</span>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-zinc-500 hover:text-zinc-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-zinc-100">
                    {notifications.length === 0 ? (
                      <div className="p-5 text-xs text-zinc-500 text-center">
                        No notifications yet.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className={`w-full text-left p-3.5 hover:bg-zinc-50 ${
                            n.read ? 'opacity-65' : 'bg-emerald-50/40'
                          }`}
                        >
                          <div className="text-xs font-bold text-zinc-900">{n.title}</div>
                          <div className="text-[11px] text-zinc-600 mt-0.5">{n.body}</div>
                          <div className="text-[10px] font-mono text-zinc-400 mt-1">
                            {formatTimestamp(n.createdAt)}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="h-9 px-4 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
            >
              Sign In
            </button>
          )}
        </div>
      </header>

      <AdminControl />
      <AuthModal />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ControlProvider>
        <ControlShell />
      </ControlProvider>
    </ErrorBoundary>
  );
}
