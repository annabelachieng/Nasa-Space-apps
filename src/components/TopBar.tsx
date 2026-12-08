import React from 'react';
import { LogIn, LogOut } from 'lucide-react';
import { AppSection } from '../types/spacecraft';
import { useFirebase } from '../contexts/FirebaseContext';

interface TopBarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
}

const NAV_ITEMS: { id: AppSection; label: string }[] = [
  { id: 'explore', label: 'Explore 3D' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'story', label: 'Story' },
  { id: 'trivia', label: 'Trivia' },
  { id: 'builder', label: 'Build Craft' },
  { id: 'comms', label: 'Mission AI' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeSection,
  onSelectSection,
}) => {
  const { user, signingIn, signIn, signOut } = useFirebase();

  return (
    <header className="fixed top-0 left-0 right-0 z-30 h-14 bg-[#0b1020]/95 border-b border-slate-800/90 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-6">
      {/* Zone 1: Brand Logo & Title (returns to Landing Page) */}
      <button
        type="button"
        onClick={() => onSelectSection('landing')}
        className="inline-flex items-center gap-2 font-display text-base sm:text-xl font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0 cursor-pointer hover:text-amber-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
      >
        <img
          src="/assets/aistudio/SPACE_EXPLORER_076373b2.png"
          alt="Cosmic Frontlines Space Explorer logo"
          referrerPolicy="no-referrer"
          className="w-8 h-8 rounded-lg object-cover border border-slate-700/80 shrink-0"
        />
        <span>Cosmic Frontlines</span>
      </button>

      {/* Zone 2: Clean Single-Line Nav Links */}
      <nav className="flex items-center gap-3.5 sm:gap-6 overflow-x-auto no-scrollbar">
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className={`relative py-2 text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded ${
                active
                  ? 'text-amber-300'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              {item.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-amber-400 rounded-full"
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Space Journeys + Google Sign-In Account */}
      <div className="shrink-0 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onSelectSection('journeys')}
          className={`px-3 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
            activeSection === 'journeys'
              ? 'bg-amber-400 text-slate-950 ring-2 ring-amber-300/60'
              : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
          }`}
        >
          Space Journeys
        </button>

        {user ? (
          <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-700/80 rounded-lg pl-1.5 pr-1.5 py-1">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Explorer'}
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-full object-cover shrink-0"
              />
            ) : (
              <div className="w-6 h-6 rounded-full bg-sky-500/20 text-sky-300 text-xs font-bold flex items-center justify-center shrink-0">
                {(user.displayName?.[0] || 'E').toUpperCase()}
              </div>
            )}
            <span className="hidden md:inline text-xs font-medium text-slate-200 max-w-[96px] truncate">
              {user.displayName?.split(' ')[0] || 'Explorer'}
            </span>
            <button
              type="button"
              onClick={() => void signOut()}
              title="Sign out"
              aria-label="Sign out"
              className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signIn()}
            title="Sign in with Google to save your mission progress"
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 hover:border-sky-400/70 text-xs font-semibold text-slate-200 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <LogIn className="w-3.5 h-3.5 text-sky-400" />
            <span className="hidden sm:inline">{signingIn ? 'Signing In...' : 'Sign In'}</span>
          </button>
        )}
      </div>
    </header>
  );
};
