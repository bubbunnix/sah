import React from 'react';
import {
  LayoutDashboard,
  Users,
  BookOpen,
  GitBranch,
  MessageSquare,
  Settings,
  Sun,
  Moon,
  LogOut,
  X,
  Network,
} from 'lucide-react';
import type { AppSection } from '../types/archive';
import { ASSET_PATHS } from '../lib/constants';

interface SidebarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSignOut: () => void;
  userEmail: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  counts: {
    characters: number;
    lore: number;
    storylines: number;
    maps: number;
    chats: number;
  };
}

const NAV_ITEMS: Array<{ id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'characters', label: 'Characters', icon: Users },
  { id: 'lore', label: 'Lore', icon: BookOpen },
  { id: 'storyline', label: 'Storyline', icon: GitBranch },
  { id: 'map', label: 'Story Maps', icon: Network },
  { id: 'chats', label: 'AI Chats', icon: MessageSquare },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeSection,
  onSelectSection,
  theme,
  onToggleTheme,
  onSignOut,
  userEmail,
  mobileOpen,
  onCloseMobile,
  counts,
}) => {
  const getCount = (id: AppSection): number | null => {
    if (id === 'characters') return counts.characters;
    if (id === 'lore') return counts.lore;
    if (id === 'storyline') return counts.storylines;
    if (id === 'map') return counts.maps;
    if (id === 'chats') return counts.chats;
    return null;
  };

  const navBody = (
    <div className="flex flex-col h-full justify-between p-5 bg-[#FAF8F4] dark:bg-[#14101A] border-r border-[#DDD6C9] dark:border-[#2C2338]">
      <div className="space-y-7">
        {/* Brand Header */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              onSelectSection('dashboard');
              onCloseMobile();
            }}
            className="flex items-center gap-3 text-left cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-lg overflow-hidden border border-[#C6A15B]/40 shrink-0 bg-[#1B1524]">
              <img
                src={ASSET_PATHS.crest}
                alt="Archive Crest"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="min-w-0">
              <span className="font-display text-lg font-semibold tracking-tight block truncate text-[#1D1924] dark:text-[#F2ECE2] group-hover:text-[#8F6A28] dark:group-hover:text-[#C6A15B] transition-colors">
                The World Archives
              </span>
            </div>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-md text-[#544B61] dark:text-[#ABA1B8] hover:bg-black/5 dark:hover:bg-white/5"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav aria-label="Primary sections" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const count = getCount(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#4D2B63]/12 text-[#4D2B63] dark:bg-[#C6A15B]/15 dark:text-[#E8D5B5]'
                    : 'text-[#544B61] dark:text-[#A99FB6] hover:bg-[#EBE5DA]/60 dark:hover:bg-[#221B2D] hover:text-[#1D1924] dark:hover:text-[#EDE8F0]'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[#8F6A28] dark:text-[#C6A15B]' : ''
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {count !== null && (
                  <span className="font-mono-tabular text-xs text-[#7B7188] dark:text-[#7C728A]">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer Utilities */}
      <div className="pt-5 border-t border-[#DDD6C9] dark:border-[#2C2338] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex-1 flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-xs font-medium text-[#544B61] dark:text-[#C4BBD0] hover:bg-[#EBE5DA]/70 dark:hover:bg-[#221B2D] transition-colors cursor-pointer whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5 text-[#C6A15B]" />
                <span>Light Theme</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-[#4D2B63]" />
                <span>Dark Theme</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 rounded-lg border border-[#DDD6C9] dark:border-[#32283E] text-[#544B61] dark:text-[#C4BBD0] hover:bg-red-500/10 hover:text-red-500 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-[#7B7188] dark:text-[#7C728A] truncate px-1" title={userEmail}>
          Archivist · {userEmail}
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop permanent sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 h-screen sticky top-0">{navBody}</aside>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full z-10">{navBody}</aside>
        </div>
      )}
    </>
  );
};
