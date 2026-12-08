import React from 'react';
import { ArrowRight, LogIn, LogOut, Rocket } from 'lucide-react';
import { SPACECRAFT_CATEGORIES, SPACECRAFT_LIST } from '../data/spacecraftData';
import { TwinklingStarfield } from './TwinklingStarfield';
import { useFirebase } from '../contexts/FirebaseContext';

interface LandingViewProps {
  onStartJourney: () => void;
  onOpenAuth?: () => void;
}

const CHAPTER_LIST = SPACECRAFT_CATEGORIES.map((c) => c.title);

export const LandingView: React.FC<LandingViewProps> = ({
  onStartJourney,
  onOpenAuth,
}) => {
  const { user, signOut } = useFirebase();

  return (
    <main className="fixed inset-0 z-30 bg-[#0b1222] text-slate-100 flex flex-col justify-between overflow-hidden select-none">
      {/* 1. Deep-Space Nebula Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_85%_65%_at_50%_40%,rgba(38,64,112,0.34)_0%,rgba(14,23,44,0.78)_58%,#0b1222_100%)]"
      />

      {/* 2. Background Cover Art: Full-page mobile composition + desktop cover with softened contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {/* Mobile (< sm): Full-bleed vertical cover art */}
        <div className="sm:hidden absolute inset-0">
          <img
            src="/assets/aistudio/Cosmic_Frontlines__A_Giant_Leap_a506a3f3.png"
            alt=""
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center scale-105 blur-md opacity-85 brightness-[0.94] contrast-[0.9]"
          />
          <img
            src="/assets/aistudio/Cosmic_Frontlines__A_Giant_Leap_a506a3f3.png"
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-contain object-center brightness-[0.95] contrast-[0.9] opacity-95 [mask-image:linear-gradient(to_bottom,transparent_0%,black_8%,black_92%,transparent_100%)] [-webkit-mask-image:linear-gradient(to_bottom,transparent_0%,black_8%,black_92%,transparent_100%)]"
          />
        </div>

        {/* Tablet & Desktop (sm+): Full-bleed cover with balanced contrast */}
        <img
          src="/assets/aistudio/Cosmic_Frontlines__Rover_Beyond_Earth_b6952b0c.png"
          alt=""
          referrerPolicy="no-referrer"
          className="hidden sm:block w-full h-full object-cover object-center brightness-[0.96] contrast-[0.92] opacity-95"
        />

        {/* Soft slate atmospheric veil to lift crushed blacks and tame harsh highlights */}
        <div className="absolute inset-0 bg-[#0d172c]/15" />
        <div className="absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#0b1222]/60 via-[#0b1222]/15 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#0b1222]/85 via-[#0b1222]/35 to-transparent" />
      </div>

      {/* 3. Subtle Full-Screen Twinkling Starfield Sky */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-65">
        <TwinklingStarfield count={120} />
      </div>

      <h1 className="sr-only">Cosmic Frontlines</h1>

      {/* 4. Top Section: Header Credit Row + Explorer Auth Status */}
      <div className="relative z-10 w-full max-w-6xl mx-auto px-5 sm:px-8 pt-4 sm:pt-6">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden border border-slate-700/70 bg-[#0d1629]/85 shrink-0 shadow-md">
              <img
                src="/assets/aistudio/SPACE_EXPLORER_076373b2.png"
                alt="Cosmic Frontlines Space Explorer logo"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm text-amber-200/90 font-medium truncate">
                Made by Spacetroopers
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 sm:gap-4">
            <div className="hidden md:flex items-center gap-2 text-xs text-slate-300 font-medium">
              <span>{SPACECRAFT_LIST.length} Spacecraft</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{SPACECRAFT_CATEGORIES.length} Frontier Chapters</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Interactive 3D</span>
            </div>

            {user ? (
              <div className="flex items-center gap-2 bg-[#0b1020]/85 border border-slate-700/80 rounded-xl px-2.5 py-1.5">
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
                <span className="text-xs font-medium text-slate-200 max-w-[110px] truncate">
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
              onOpenAuth && (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0b1020]/85 border border-slate-700/80 hover:border-amber-400/70 text-xs font-semibold text-slate-200 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
                >
                  <LogIn className="w-3.5 h-3.5 text-amber-300" />
                  <span>Sign In / Sign Up</span>
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* 5. Open Center Window so Background Artwork & Quote Stay Clearly Visible */}
      <div className="flex-1 min-h-[140px]" aria-hidden="true" />

      {/* 6. Bottom Primary CTA + Quiet Unboxed Chapter Strip */}
      <footer className="relative z-10 w-full max-w-5xl mx-auto px-5 pb-5 sm:pb-7 text-center space-y-4">
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={onStartJourney}
            className="group inline-flex items-center gap-3 px-7 py-3.5 sm:px-9 sm:py-4 rounded-xl bg-amber-500/95 hover:bg-amber-400 active:scale-[0.99] text-slate-950 font-display text-base sm:text-lg font-bold tracking-tight shadow-[0_0_20px_rgba(245,158,11,0.24)] transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            <Rocket className="w-5 h-5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            <span>Choose Your Space Journey</span>
            <ArrowRight className="w-5 h-5 transition-transform duration-200 group-hover:translate-x-1" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-slate-200/85 drop-shadow">
          {CHAPTER_LIST.map((title, idx) => (
            <React.Fragment key={title}>
              <span>{title}</span>
              {idx < CHAPTER_LIST.length - 1 && (
                <span aria-hidden="true" className="text-amber-300/60">
                  ·
                </span>
              )}
            </React.Fragment>
          ))}
        </div>
      </footer>
    </main>
  );
};
