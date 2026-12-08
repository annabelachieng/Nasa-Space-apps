import React, { useState } from 'react';
import { ArrowRight, Compass, Loader2, ShieldCheck } from 'lucide-react';
import { TwinklingStarfield } from './TwinklingStarfield';

interface AuthWelcomeViewProps {
  signingIn: boolean;
  authError: string | null;
  onGoogleAuth: () => Promise<void>;
  onContinueAsGuest: () => void;
  onClearError: () => void;
}

export const AuthWelcomeView: React.FC<AuthWelcomeViewProps> = ({
  signingIn,
  authError,
  onGoogleAuth,
  onContinueAsGuest,
  onClearError,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');

  return (
    <main className="fixed inset-0 z-40 bg-[#0b1222] text-slate-100 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
      {/* Atmospheric Background Artwork */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <img
          src="/assets/aistudio/Cosmic_Frontlines__A_Giant_Leap_a506a3f3.png"
          alt=""
          referrerPolicy="no-referrer"
          className="sm:hidden w-full h-full object-cover object-center blur-sm opacity-35 brightness-75"
        />
        <img
          src="/assets/aistudio/Cosmic_Frontlines__Rover_Beyond_Earth_b6952b0c.png"
          alt=""
          referrerPolicy="no-referrer"
          className="hidden sm:block w-full h-full object-cover object-center blur-sm opacity-35 brightness-75"
        />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_70%_at_50%_40%,rgba(15,23,42,0.55)_0%,#070b16_100%)]" />
        <TwinklingStarfield count={95} />
      </div>

      {/* Centered Auth Card */}
      <section
        aria-label="Sign in or sign up"
        className="relative z-10 w-full max-w-md bg-[#0b1020]/94 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6 my-auto"
      >
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-20 h-20 rounded-2xl overflow-hidden border border-slate-700/80 bg-[#0d1629] shadow-lg">
            <img
              src="/assets/aistudio/SPACE_EXPLORER_076373b2.png"
              alt="Cosmic Frontlines Space Explorer logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-amber-300/90">
              Cosmic Frontlines · Explorer Access
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1 tracking-tight">
              {mode === 'signin' ? 'Hi, Space Explorer' : 'Create Explorer Account'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1.5 leading-relaxed">
              {mode === 'signin'
                ? 'Sign in with Google to restore your mission badges, chronological log, custom spacecraft, and Mission AI chats.'
                : 'Sign up with Google to save your mission badges, progress map, custom spacecraft builds, and Mission AI conversations.'}
            </p>
          </div>
        </div>

        {/* Sign In / Sign Up Mode Switcher */}
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-2 gap-1.5 bg-slate-950/90 border border-slate-800 rounded-xl p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signin'}
            onClick={() => {
              setMode('signin');
              onClearError();
            }}
            className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              mode === 'signin'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:text-white hover:bg-slate-900'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'signup'}
            onClick={() => {
              setMode('signup');
              onClearError();
            }}
            className={`min-h-[40px] rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              mode === 'signup'
                ? 'bg-amber-500 text-slate-950'
                : 'text-slate-300 hover:text-white hover:bg-slate-900'
            }`}
          >
            Sign Up
          </button>
        </div>

        {/* Cloud Sync Highlights */}
        <div className="bg-slate-900/70 border border-slate-800/90 rounded-xl p-3.5 space-y-2 text-xs text-slate-300">
          <div className="flex items-center gap-2 text-slate-200 font-semibold">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>
              {mode === 'signin'
                ? 'Instant cloud sync across devices'
                : 'One-click Google Explorer profile setup'}
            </span>
          </div>
          <p className="text-slate-400 leading-relaxed pl-6">
            {mode === 'signup'
              ? 'New explorers are registered automatically when continuing with Google—no extra passwords needed.'
              : 'Your 3D inspections, earned badges, and custom spacecraft configurations stay synced to your Google account.'}
          </p>
        </div>

        {authError && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/15 border border-rose-400/40 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed"
          >
            {authError}
          </div>
        )}

        {/* Primary Google Sign-In / Sign-Up Button + Guest Option */}
        <div className="space-y-3">
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void onGoogleAuth()}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-3 px-4 py-3 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.99] disabled:opacity-60 text-slate-900 font-semibold text-sm transition-all shadow-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            {signingIn ? (
              <Loader2 className="w-5 h-5 animate-spin text-slate-700" />
            ) : (
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
            )}
            <span>
              {signingIn
                ? 'Connecting with Google...'
                : mode === 'signin'
                  ? 'Sign In with Google'
                  : 'Sign Up with Google'}
            </span>
          </button>

          <button
            type="button"
            disabled={signingIn}
            onClick={onContinueAsGuest}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900/90 border border-slate-700/80 hover:border-slate-500 text-xs sm:text-sm font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <Compass className="w-4 h-4 text-amber-300" />
            <span>Continue as Guest</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>
    </main>
  );
};
