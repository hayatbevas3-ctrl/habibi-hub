import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowLeft, ChevronUp, Compass, Home, BookOpen, Layers } from 'lucide-react';

export default function GlobalNavigationControls({ isInQuran = false }: { isInQuran?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [isScrolled, setIsScrolled] = useState(false);

  // Monitor window scroll using rAF and only update state when crossing the 180px threshold
  useEffect(() => {
    let rafId = 0;
    const updateScrollState = () => {
      rafId = 0;
      const currentScroll = window.scrollY || document.documentElement.scrollTop || 0;
      const next = currentScroll > 180;
      setIsScrolled((prev) => (prev === next ? prev : next));
    };

    const handleScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateScrollState);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    updateScrollState();
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Keyboard shortcut listener: Press Escape or Alt+ArrowLeft to go back
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input/textarea
      const activeElement = document.activeElement;
      const isInput = activeElement && (activeElement.tagName === 'INPUT' || activeElement.tagName === 'TEXTAREA' || activeElement.getAttribute('contenteditable') === 'true');
      if (isInput) return;

      if (e.key === 'Escape' && location.pathname !== '/home' && location.pathname !== '/') {
        handleGoBack();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [location.pathname]);

  const isHome = location.pathname === '/home' || location.pathname === '/';
  const inQuran = Boolean(isInQuran) || location.pathname.startsWith('/quran');
  const hideFloatingDock =
    location.pathname.startsWith('/chat') ||
    location.pathname === '/seller-onboarding' ||
    location.pathname === '/become-seller' ||
    location.pathname.startsWith('/firdaus-manage') ||
    location.pathname.startsWith('/firdaus-portal') ||
    location.pathname.startsWith('/firdawus-manage');

  const handleGoBack = () => {
    // If we have history, go back; otherwise fallback to /home or /resources
    if (window.history.length > 2) {
      navigate(-1);
    } else {
      navigate('/home');
    }
  };

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      left: 0,
      behavior: 'auto'
    });
  };

  // Get readable page name from path
  const getPageTitle = (path: string) => {
    const clean = path.replace('/', '').split('/')[0];
    if (!clean || clean === 'home') return 'Home Sanctuary';
    if (clean === 'khatam') return 'Khatam Journey';
    if (clean === 'memorise') return 'Aliyah Memorise';
    if (clean === 'admin') return 'Admin Central Command';
    if (clean === 'market') return 'Halal Market';
    if (clean === 'ummah') return 'Ummah Social Hub';
    if (clean === 'chat') return 'Companion AI & Chat';
    if (clean === 'quran') return 'The Noble Qur\'an';
    if (clean === 'resources') return 'The Conservatory';
    if (clean === 'bookmarks') return 'Sacred Bookmarks';
    if (clean === 'leaderboard' || clean === 'hall-of-fame') return 'Hall of Fame';
    if (clean === 'seller-onboarding' || clean === 'become-seller') return 'Seller Onboarding';
    if (clean === 'profile') return 'Pilgrim Profile';
    if (clean === 'settings') return 'Sanctuary Settings';
    if (clean === 'babynames' || clean === 'baby-names') return 'Islamic Baby Names';
    if (clean === 'qibla') return 'Qibla Direction';
    if (clean === 'premium') return 'Habibi Sanctuary Pass';
    if (clean === 'coin-shop' || clean === 'coin_shop' || clean === 'coinshop') return 'Sanctuary Coin Shop';
    if (clean === 'firdaus-charity') return 'Firdaus Charity Organisation';
    if (clean === 'about-creators' || clean === 'creators' || clean === 'about') return 'About App Creators';
    return clean.charAt(0).toUpperCase() + clean.slice(1);
  };

  return (
    <>
      {/* 1. FLOATING QUICK RETURN DOCK (Bottom-Left on desktop & mobile, elevated above tab bar) */}
      <AnimatePresence>
        {!hideFloatingDock && (inQuran ? isScrolled : (!isHome || isScrolled)) && (
          <motion.aside
            aria-label="Quick Page Navigation"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="fixed bottom-[86px] md:bottom-24 left-3 sm:left-6 md:left-20 z-40 flex items-center gap-2 pointer-events-auto"
          >
            {/* Primary Back Button (Hidden in Quran so only the Scroll-to-Top button appears) */}
            {!isHome && !inQuran && (
              <button
                onClick={handleGoBack}
                className="group flex items-center gap-2 min-h-[44px] px-3.5 sm:px-4 py-2 rounded-2xl bg-white/95 hover:bg-white dark:bg-slate-950/92 dark:hover:bg-slate-950 text-[#0f172a] dark:text-sky-300 border border-[#0f172a]/20 dark:border-amber-500/30 shadow-xl transition-transform duration-150 cursor-pointer active:scale-95 text-xs sm:text-sm font-bold"
                title="Go back to previous screen (Esc)"
              >
                <div className="w-6 h-6 rounded-xl bg-[#047857]/12 dark:bg-amber-400/20 text-[#047857] dark:text-amber-300 flex items-center justify-center group-hover:-translate-x-0.5 transition-transform">
                  <ArrowLeft size={14} />
                </div>
                <span className="font-black tracking-wide">Back</span>
              </button>
            )}

            {/* Quick Return to Home (if on deeper sub-pages, hidden in Quran) */}
            {!isHome && !inQuran && location.pathname !== '/home' && (
              <button
                onClick={() => navigate('/home')}
                className="p-2.5 rounded-2xl bg-white/95 hover:bg-white dark:bg-slate-950/90 text-[#0f172a] dark:text-sky-300 border border-[#0f172a]/20 dark:border-white/15 shadow-xl transition-transform cursor-pointer active:scale-95 hidden md:flex items-center justify-center"
                title="Return to Home Sanctuary"
              >
                <Home size={16} />
              </button>
            )}

            {/* Scroll To Top Button (Appears when scrolled down > 180px) */}
            {isScrolled && (
              <button
                onClick={scrollToTop}
                className="min-h-[44px] min-w-[44px] p-2.5 rounded-2xl bg-[#047857] hover:bg-[#065f46] dark:bg-amber-500 dark:hover:bg-amber-400 text-[#f8fafc] dark:text-[#073763] shadow-xl transition-transform cursor-pointer active:scale-95 flex items-center justify-center font-black"
                title="Scroll smoothly back to top"
              >
                <ChevronUp size={18} />
              </button>
            )}
          </motion.aside>
        )}
      </AnimatePresence>

      {/* 2. STICKY TOP MINI-BREADCRUMB BAR (When scrolled deeply into articles or long admin lists; hidden in Quran) */}
      <AnimatePresence>
        {!hideFloatingDock && isScrolled && !isHome && !inQuran && (
          <motion.nav
            aria-label="Scrolled Navigation Bar"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.18 }}
            className="fixed top-3 left-1/2 -translate-x-1/2 z-40 hidden md:flex items-center gap-3 px-4 py-2 rounded-full bg-white/95 dark:bg-slate-950/92 border border-[#0f172a]/20 dark:border-white/15 shadow-xl text-xs font-bold text-[#0f172a] dark:text-sky-300 pointer-events-auto"
          >
            <button
              onClick={handleGoBack}
              className="flex items-center gap-1.5 text-[#047857] dark:text-amber-400 hover:opacity-80 transition-opacity cursor-pointer"
            >
              <ArrowLeft size={13} />
              <span>Back</span>
            </button>

            <span className="text-[#0f172a]/35 dark:text-sky-400/40">•</span>

            <span className="text-[#0f172a] dark:text-sky-200 font-semibold truncate max-w-[200px]">
              {getPageTitle(location.pathname)}
            </span>

            <span className="text-[#0f172a]/35 dark:text-sky-400/40">•</span>

            <button
              onClick={scrollToTop}
              className="text-[#047857] dark:text-sky-300 hover:opacity-80 transition-opacity cursor-pointer flex items-center gap-1 text-[11px]"
            >
              <ChevronUp size={13} />
              <span>Top</span>
            </button>
          </motion.nav>
        )}
      </AnimatePresence>
    </>
  );
}
