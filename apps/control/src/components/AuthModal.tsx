import React, { useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { updateUserPhoneAndName } from '@drixgo/shared';
import { useControl } from '../context/ControlContext.tsx';

export function AuthModal() {
  const {
    authModalOpen,
    setAuthModalOpen,
    authUser,
    userProfile,
    signInGoogle,
    signInEmail,
    sendPasswordReset,
    refreshProfile,
  } = useControl();

  const [tab, setTab] = useState<'email' | 'google' | 'reset'>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [profileName, setProfileName] = useState(userProfile?.displayName || '');
  const [profilePhone, setProfilePhone] = useState(userProfile?.phone || '+27 ');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (userProfile) {
      setProfileName(userProfile.displayName || '');
      setProfilePhone(userProfile.phone || '+27 ');
    }
  }, [userProfile]);

  if (!authModalOpen) return null;

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await signInGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await signInEmail(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await sendPasswordReset(email);
      setInfo('Password reset link sent. Check your inbox.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send reset email.');
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await updateUserPhoneAndName(
        authUser.uid,
        profileName || authUser.displayName || 'Operator',
        profilePhone
      );
      await refreshProfile();
      setInfo('Operator profile saved.');
      setTimeout(() => setAuthModalOpen(false), 700);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update profile.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="DrixGO Control Account Sign In"
    >
      <div className="bg-white w-full max-w-md rounded-xl border border-zinc-200 shadow-xl overflow-hidden">
        <div className="bg-zinc-900 text-white px-6 py-4 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">
              {authUser ? 'Operator Account' : 'Sign in to DrixGO Control'}
            </h2>
            <p className="text-xs text-zinc-400">Fleet & Operations Console</p>
          </div>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          {authUser ? (
            <form onSubmit={handleUpdateProfile} className="space-y-4">
              <div className="text-xs text-zinc-500">
                Signed in as{' '}
                <span className="font-semibold text-zinc-900">
                  {authUser.email || authUser.phone}
                </span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Operator Name
                </label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  placeholder={userProfile?.displayName || 'Your name'}
                  className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-700 mb-1">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  placeholder="+27 82 000 0000"
                  className="w-full h-10 px-3 rounded-lg border border-zinc-300 font-mono text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  required
                />
              </div>
              {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  {error}
                </p>
              )}
              {info && (
                <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
                  {info}
                </p>
              )}
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-lg bg-zinc-900 text-white font-semibold text-sm hover:bg-zinc-800 disabled:opacity-50"
              >
                {busy ? 'Saving...' : 'Save Details'}
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setTab('email');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`h-9 rounded-md text-xs font-semibold ${
                    tab !== 'google' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                  }`}
                >
                  Email & Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('google');
                    setError(null);
                    setInfo(null);
                  }}
                  className={`h-9 rounded-md text-xs font-semibold ${
                    tab === 'google' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600'
                  }`}
                >
                  Google Account
                </button>
              </div>

              {tab === 'email' ? (
                <form onSubmit={handleEmailSignIn} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Admin Email
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@company.co.za"
                      className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm text-zinc-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm text-zinc-900"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-11 rounded-lg bg-zinc-900 text-white font-semibold text-sm hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {busy ? 'Signing in...' : 'Sign In'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('reset');
                      setError(null);
                      setInfo(null);
                    }}
                    className="w-full text-center text-xs font-medium text-zinc-600 hover:text-zinc-900 pt-1"
                  >
                    Forgot password?
                  </button>
                </form>
              ) : tab === 'reset' ? (
                <form onSubmit={handlePasswordReset} className="space-y-3">
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    Enter your administrator email address to receive a password reset link.
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-zinc-700 mb-1">
                      Admin Email
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@company.co.za"
                      className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm text-zinc-900"
                      required
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-11 rounded-lg bg-zinc-900 text-white font-semibold text-sm hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {busy ? 'Sending...' : 'Send Password Reset Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('email');
                      setError(null);
                      setInfo(null);
                    }}
                    className="w-full text-center text-xs font-medium text-zinc-600 hover:text-zinc-900 pt-1"
                  >
                    Back to Sign In
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    Sign in with your authorized Google admin account.
                  </p>
                  <button
                    type="button"
                    onClick={handleGoogle}
                    disabled={busy}
                    className="w-full h-11 rounded-lg bg-zinc-900 text-white font-semibold text-sm flex items-center justify-center gap-2 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {busy ? 'Connecting...' : 'Continue with Google'}
                  </button>
                </div>
              )}

              {error && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3 leading-relaxed">
                  {error}
                </div>
              )}
              {info && (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3 leading-relaxed">
                  {info}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
