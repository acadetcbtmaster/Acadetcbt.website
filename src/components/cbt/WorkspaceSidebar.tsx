import {
  BarChart3,
  Bell,
  BookCheck,
  BookOpen,
  ChevronDown,
  CreditCard,
  FileText,
  GraduationCap,
  HelpCircle,
  History,
  Home,
  LogOut,
  MessageCircle,
  PackageCheck,
  Receipt,
  Settings,
  Shield,
  ShieldCheck,
  Trophy,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import type { UserRole } from '../../types/cbt';

export type WorkspaceTab =
  | 'home'
  | 'reward-challenge'
  | 'catalogue'
  | 'my-courses'
  | 'my-registrations'
  | 'tutorial-groups'
  | 'payment-verification'
  | 'payment-history'
  | 'my-receipts'
  | 'notifications'
  | 'results'
  | 'materials'
  | 'material-purchases'
  | 'practice'
  | 'help'
  | 'admin';

type MenuSectionId =
  | 'learning-centre'
  | 'payments-receipts'
  | 'challenges-rewards'
  | 'tutorial-community'
  | 'updates';

interface SubMenuItem {
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
}

interface MenuSection {
  id: MenuSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number;
  items: SubMenuItem[];
}

interface WorkspaceSidebarProps {
  activeTab: WorkspaceTab;
  role: UserRole;
  mobileOpen: boolean;
  mobileOnly?: boolean;
  unreadNotifications?: number;
  onCloseMobile: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  activeTab,
  role,
  mobileOpen,
  mobileOnly = false,
  unreadNotifications = 0,
  onCloseMobile,
  onSelectTab,
  onOpenSettings,
  onLogout,
}) => {
  const isAdmin = role === 'admin' || role === 'super_admin';
  const [expandedSection, setExpandedSection] = useState<MenuSectionId | null>(null);

  const badgeCount = unreadNotifications > 0 ? unreadNotifications : undefined;

  const menuSections: MenuSection[] = [
    {
      id: 'learning-centre',
      label: 'Learning Centre',
      icon: GraduationCap,
      items: [
        { id: 'catalogue', label: 'Course Registration', icon: CreditCard },
        { id: 'practice', label: 'My CBT Courses', icon: FileText },
        { id: 'my-registrations', label: 'My Registrations', icon: PackageCheck },
        { id: 'my-courses', label: 'My Registered Courses', icon: BookCheck },
        { id: 'results', label: 'Course Results', icon: BarChart3 },
        { id: 'materials', label: 'Study Materials', icon: BookOpen },
        { id: 'material-purchases', label: 'Study Material Purchases', icon: Receipt },
      ],
    },
    {
      id: 'payments-receipts',
      label: 'Payments & Receipts',
      icon: Wallet,
      items: [
        { id: 'payment-verification', label: 'Payment Verification', icon: ShieldCheck },
        { id: 'payment-history', label: 'My Payment History', icon: History },
        { id: 'my-receipts', label: 'My Receipts', icon: Receipt },
      ],
    },
    {
      id: 'challenges-rewards',
      label: 'Challenges & Rewards',
      icon: Trophy,
      items: [{ id: 'reward-challenge', label: 'Reward Challenge', icon: Trophy }],
    },
    {
      id: 'tutorial-community',
      label: 'Tutorial Community',
      icon: Users,
      items: [{ id: 'tutorial-groups', label: 'Tutorial Group Access', icon: MessageCircle }],
    },
    {
      id: 'updates',
      label: 'Updates',
      icon: Bell,
      badge: badgeCount,
      items: [
        {
          id: 'notifications',
          label: 'Notifications',
          icon: Bell,
          badge: badgeCount,
        },
      ],
    },
  ];

  const utilityItems: Array<{
    id: 'settings' | 'help' | 'admin';
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'settings', label: 'Settings', icon: Settings },
    { id: 'help', label: 'Help & Support', icon: HelpCircle },
    ...(isAdmin ? [{ id: 'admin' as const, label: 'Admin Console', icon: Shield }] : []),
  ];

  const toggleSection = (sectionId: MenuSectionId) => {
    setExpandedSection((prev) => (prev === sectionId ? null : sectionId));
  };

  const renderLinks = (afterClick?: () => void) => (
    <div className="flex flex-col h-full justify-between py-4 px-3 gap-4">
      <nav className="space-y-1.5" aria-label="Workspace navigation">
        {/* 1. Home (Direct link, no dropdown) */}
        <button
          type="button"
          onClick={() => {
            onSelectTab('home');
            afterClick?.();
          }}
          className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold transition-colors min-h-[44px] ${
            activeTab === 'home'
              ? 'bg-[#0a58ed] text-white shadow-sm'
              : 'text-blue-100/90 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Home className="w-5 h-5 shrink-0" />
          <span className="truncate whitespace-nowrap">Home</span>
        </button>

        {/* 2–6. Collapsible Navigation Sections (closed by default, one open at a time) */}
        {menuSections.map((section) => {
          const SectionIcon = section.icon;
          const isExpanded = expandedSection === section.id;
          const hasActiveChild = section.items.some((item) => item.id === activeTab);

          return (
            <div key={section.id} className="space-y-1">
              <button
                type="button"
                aria-expanded={isExpanded}
                aria-controls={`sidebar-submenu-${section.id}`}
                onClick={() => toggleSection(section.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-sm font-bold transition-colors min-h-[44px] ${
                  isExpanded || hasActiveChild
                    ? 'bg-white/12 text-white'
                    : 'text-blue-100/90 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <SectionIcon className="w-5 h-5 shrink-0" />
                  <span className="truncate whitespace-nowrap">{section.label}</span>
                </span>
                <span className="flex items-center gap-1.5 shrink-0">
                  {section.badge !== undefined && (
                    <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[11px] font-extrabold tabular-nums leading-none">
                      {section.badge > 99 ? '99+' : section.badge}
                    </span>
                  )}
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isExpanded ? 'rotate-180 text-white' : 'text-blue-200/80'
                    }`}
                  />
                </span>
              </button>

              {isExpanded && (
                <div
                  id={`sidebar-submenu-${section.id}`}
                  role="region"
                  aria-label={`${section.label} submenu`}
                  className="bg-[#051d4d]/75 rounded-xl p-1.5 space-y-1 border border-white/10"
                >
                  {section.items.map((item) => {
                    const ItemIcon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectTab(item.id);
                          afterClick?.();
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-semibold transition-colors min-h-[40px] ${
                          isActive
                            ? 'bg-[#0a58ed] text-white shadow-sm'
                            : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <ItemIcon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge !== undefined && (
                          <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[11px] font-extrabold tabular-nums leading-none shrink-0">
                            {item.badge > 99 ? '99+' : item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Utility, Admin & Logout Footer */}
      <div className="pt-3 border-t border-white/15 space-y-1">
        {utilityItems.map((item) => {
          const Icon = item.icon;
          const isActive = item.id !== 'settings' && activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'settings') {
                  onOpenSettings();
                } else {
                  onSelectTab(item.id);
                }
                afterClick?.();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-sm font-bold transition-colors min-h-[42px] ${
                isActive
                  ? 'bg-[#0a58ed] text-white shadow-sm'
                  : 'text-blue-100/90 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon className="w-5 h-5 shrink-0" />
              <span className="truncate whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => {
            afterClick?.();
            onLogout();
          }}
          className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-bold text-blue-100 hover:bg-red-500/20 hover:text-white transition-colors min-h-[44px]"
        >
          <LogOut className="w-5 h-5 shrink-0" />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {!mobileOnly && (
        <aside className="hidden lg:flex w-64 shrink-0 bg-[#072661] text-white flex-col border-r border-white/10">
          {renderLinks()}
        </aside>
      )}

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#072661] text-white flex flex-col h-full shadow-2xl">
            <div className="px-4 py-3.5 border-b border-white/15 flex items-center justify-between">
              <span className="font-extrabold text-base">Acadet Menu</span>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg hover:bg-white/10 min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{renderLinks(onCloseMobile)}</div>
          </aside>
        </div>
      )}
    </>
  );
};
