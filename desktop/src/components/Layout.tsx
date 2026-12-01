import React from 'react';
import {
  LayoutDashboard,
  Download,
  Film,
  Scissors,
  Layers,
  FileText,
  ListTodo,
  Settings,
  LogOut,
  User as UserIcon,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useApiStatus } from '../context/ApiStatusContext';

export type NavView =
  | 'dashboard'
  | 'downloads'
  | 'media'
  | 'clip'
  | 'merge'
  | 'transcripts'
  | 'jobs'
  | 'settings';

interface LayoutProps {
  currentView: NavView;
  onSelectView: (view: NavView) => void;
  children: React.ReactNode;
}

const primaryNav: { id: NavView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'media', label: 'Media Library', icon: Film },
  { id: 'clip', label: 'Create Clip', icon: Scissors },
  { id: 'merge', label: 'Merge Clips', icon: Layers },
  { id: 'transcripts', label: 'Transcripts', icon: FileText },
];

const systemNav: { id: NavView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'jobs', label: 'Background Jobs', icon: ListTodo },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Layout: React.FC<LayoutProps> = ({ currentView, onSelectView, children }) => {
  const { user, logout } = useAuth();
  const { status, version } = useApiStatus();

  const pageTitle =
    [...primaryNav, ...systemNav].find((n) => n.id === currentView)?.label || 'MediaForge';

  const renderNav = (
    items: { id: NavView; label: string; icon: React.ComponentType<{ className?: string }> }[]
  ) =>
    items.map((item) => {
      const Icon = item.icon;
      const isActive = currentView === item.id;
      return (
        <button
          key={item.id}
          onClick={() => onSelectView(item.id)}
          className={`group w-full flex items-center gap-2.5 h-9 px-2.5 rounded-lg text-[12.5px] font-semibold transition ${
            isActive
              ? 'bg-brand-50 text-brand-800 border border-brand-200'
              : 'text-ink-600 hover:text-ink-900 hover:bg-ink-50 border border-transparent'
          }`}
        >
          <Icon className={`w-[15px] h-[15px] ${isActive ? 'text-brand-700' : 'text-ink-400 group-hover:text-ink-600'}`} />
          <span className="flex-1 text-left">{item.label}</span>
          {isActive && <ChevronRight className="w-3.5 h-3.5 text-brand-500" />}
        </button>
      );
    });

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-ink-900">
      {/* App sidebar — desktop chrome */}
      <aside className="w-sidebar shrink-0 bg-white border-r border-ink-200 flex flex-col select-none">
        <div className="h-topbar px-3.5 flex items-center gap-2.5 border-b border-ink-200">
          <div className="w-8 h-8 rounded-lg bg-kpi flex items-center justify-center font-display font-bold text-white text-[11px]">
            MF
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-[14px] text-ink-900 leading-none truncate">MediaForge</div>
            <div className="text-[10.5px] text-ink-500 mt-0.5 truncate">Desktop · v0.1.0</div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          <div>
            <div className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-ink-400">Workspace</div>
            <div className="space-y-0.5">{renderNav(primaryNav)}</div>
          </div>
          <div>
            <div className="px-2 mb-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-ink-400">System</div>
            <div className="space-y-0.5">{renderNav(systemNav)}</div>
          </div>
        </div>

        <div className="p-2.5 border-t border-ink-200">
          <div className="flex items-center justify-between h-9 px-2.5 rounded-lg bg-ink-50 border border-ink-100">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`h-2 w-2 rounded-full shrink-0 ${
                  status === 'connected' ? 'bg-emerald-500' : status === 'checking' ? 'bg-amber-500' : 'bg-rose-500'
                }`}
              />
              <span className="text-[11.5px] font-semibold text-ink-700 truncate">
                {status === 'connected' ? 'API Online' : status === 'checking' ? 'Checking…' : 'API Offline'}
              </span>
            </div>
            {version && <span className="text-[10px] text-ink-400 shrink-0">v{version}</span>}
          </div>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-topbar shrink-0 bg-white border-b border-ink-200 px-5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-400">Workspace</div>
            <h1 className="text-[15px] font-semibold text-ink-900 leading-tight truncate">{pageTitle}</h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user && (
              <div className="hidden sm:flex items-center gap-2 h-9 pl-1 pr-3 rounded-lg border border-ink-200 bg-white">
                <div className="w-7 h-7 rounded-md bg-brand-50 text-brand-700 border border-brand-100 flex items-center justify-center">
                  <UserIcon className="w-3.5 h-3.5" />
                </div>
                <div className="leading-tight max-w-[200px]">
                  <div className="text-[12px] font-semibold text-ink-800 truncate">
                    {user.email || user.display_name || 'User'}
                  </div>
                  <div className="text-[10px] text-ink-500">
                    <span className="uppercase font-bold text-brand-700">{user.role}</span>
                    <span className="mx-1">·</span>
                    <span className="capitalize">{user.tier}</span>
                  </div>
                </div>
              </div>
            )}
            <button
              onClick={() => logout()}
              title="Sign out"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg border border-ink-200 text-ink-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto">
          <div className="p-5 md:p-6 max-w-[1280px] mx-auto w-full">{children}</div>
        </main>
      </div>
    </div>
  );
};
