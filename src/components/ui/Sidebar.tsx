import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown, ChevronLeft, ChevronRight,
  Building2,
  ChartNoAxesCombined,
  CalendarDays,
  CalendarCheck,
  ClipboardList,
  DollarSign,
  HardHat,
  LayoutGrid,
  LogOut,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { ModuleKey } from '../../types/pilotis';

export type AppRouteKey = ModuleKey | 'more' | 'login';

export const NAV_ITEMS: Array<{
  key: ModuleKey;
  label: string;
  icon: typeof LayoutGrid;
}> = [
  { key: 'today', label: 'Hoje', icon: CalendarCheck },
  { key: 'dashboard', label: 'Dashboard', icon: LayoutGrid },
  { key: 'ai', label: 'IA Operacional', icon: Sparkles },
  { key: 'financial', label: 'Financeiro', icon: DollarSign },
  { key: 'reports', label: 'Relatórios', icon: ChartNoAxesCombined },
  { key: 'agenda', label: 'Agenda', icon: CalendarDays },
  { key: 'clients', label: 'Clientes e Orçamentos', icon: Users },
  { key: 'planning', label: 'Planejamento de Obras', icon: Building2 },
  { key: 'team', label: 'Equipe', icon: HardHat },
  { key: 'pops', label: 'POPs', icon: ClipboardList },
  { key: 'compliance', label: 'Conformidade', icon: ShieldCheck },
];

function logoTextColor(background: string) {
  const [red, green, blue] = background.slice(1).match(/.{2}/g)!.map((channel) => {
    const value = Number.parseInt(channel, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return (0.2126 * red + 0.7152 * green + 0.0722 * blue) > 0.179 ? '#000000' : '#FFFFFF';
}

export function Sidebar({
  active,
  onSelect,
  companyName,
  logoDataUrl,
  accentColor,
  onLogout,
  mobileOpen = false,
  onMobileClose,
}: {
  active: AppRouteKey;
  onSelect: (key: AppRouteKey) => void;
  companyName?: string;
  logoDataUrl?: string;
  accentColor?: string;
  onLogout: () => void;
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}) {
  const [desktopCollapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('pilotis.sidebar.collapsed') === 'true'; } catch { return false; }
  });
  const collapsed = !mobileOpen && desktopCollapsed;
  const menuRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!mobileOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const buttons = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
      .filter((button) => button.getClientRects().length > 0 && !button.disabled);
    buttons()[0]?.focus();
    const close = () => onMobileClose?.();
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key !== 'Tab') return;
      const targets = buttons();
      const first = targets[0], last = targets[targets.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    const desktop = window.matchMedia('(min-width: 768px)');
    const resize = () => { if (desktop.matches) close(); };
    document.addEventListener('keydown', keyboard);
    desktop.addEventListener('change', resize);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', keyboard);
      desktop.removeEventListener('change', resize);
      previousFocus?.focus();
    };
  }, [mobileOpen, onMobileClose]);
  const toggle = () => {
    setCollapsed(!collapsed);
    try { localStorage.setItem('pilotis.sidebar.collapsed', String(!collapsed)); } catch { /* Optional device preference */ }
  };
  const [closedGroups, setClosedGroups] = useState<string[]>([]);
  const groups = [
    { title: 'Visão geral', keys: ['today', 'dashboard', 'agenda', 'ai'] },
    { title: 'Gestão', keys: ['clients', 'financial', 'reports', 'team'] },
    { title: 'Operacional', keys: ['planning', 'pops', 'compliance'] },
  ];
  const brandColor = accentColor && /^#[0-9a-fA-F]{6}$/.test(accentColor) ? accentColor : '#9A6212';
  const hasLogo = Boolean(logoDataUrl && logoDataUrl.startsWith('data:image/'));

  return (
    <>
    {mobileOpen && <div className="fixed inset-0 z-40 bg-black/40 md:hidden no-print" aria-hidden="true" onClick={onMobileClose} />}
    <aside
      ref={menuRef}
      role={mobileOpen ? 'dialog' : undefined}
      aria-modal={mobileOpen || undefined}
      className={`${mobileOpen ? 'flex' : 'hidden'} md:flex fixed md:sticky left-0 top-0 z-50 md:z-auto self-start h-dvh flex-col pilotis-dark-focus shrink-0 bg-[#101828] py-4 pb-[max(1rem,env(safe-area-inset-bottom))] no-print ${collapsed ? 'w-[68px] px-2' : 'w-[min(300px,85vw)] md:w-[248px] px-4'}`}
      aria-label="Navegação principal"
    >
      <div className="min-h-0 flex flex-1 flex-col">
        <button title="Ir para Hoje"
          type="button"
          onClick={() => { onSelect('today'); onMobileClose?.(); }}
          className="flex items-center gap-3 px-2 mb-6 w-full text-left rounded-[8px] cursor-pointer"
        >
          {hasLogo ? (
            <img
              src={logoDataUrl}
              alt={companyName || 'Logo da empresa'}
              className="w-9 h-9 rounded-[8px] object-contain bg-white p-0.5 shrink-0"
            />
          ) : (
            <div
              className="w-9 h-9 rounded-[8px] text-white font-bold text-lg grid place-items-center shrink-0"
              style={{ backgroundColor: brandColor, color: logoTextColor(brandColor) }}
            >
              {(companyName?.trim().charAt(0) || 'P').toUpperCase()}
            </div>
          )}
          <div className={collapsed ? 'sr-only' : 'min-w-0'}>
            <strong className="block text-white text-base font-bold leading-tight truncate">
              {companyName || 'Pilotis'}
            </strong>
            <span className="block text-[#A8B0BF] text-[11px] truncate">
              Soluções Construtivas
            </span>
          </div>
        </button>

        <nav className="pilotis-sidebar-scroll min-h-0 min-w-0 overflow-x-hidden overflow-y-auto pb-8" aria-label="Módulos do sistema">
          {groups.map((group, index) => <div key={group.title} className="mb-3 grid min-w-0 gap-1">
            {!collapsed && <h2>
              <button type="button" aria-expanded={!closedGroups.includes(group.title)}
                aria-controls={`sidebar-group-${index}`}
                onClick={() => setClosedGroups((previous) => previous.includes(group.title)
                  ? previous.filter((title) => title !== group.title) : [...previous, group.title])}
                className="flex w-full items-center gap-1.5 rounded px-3 py-2 text-left text-xs font-semibold text-[#A8B0BF] hover:text-white cursor-pointer">
                {group.title}
                <ChevronDown aria-hidden="true" size={13} className={`shrink-0 transition-transform ${closedGroups.includes(group.title) ? '-rotate-90' : ''}`} />
              </button>
            </h2>}
            <div id={`sidebar-group-${index}`} hidden={!collapsed && closedGroups.includes(group.title)} className="min-w-0">
            <div className="grid min-w-0 gap-1">
            {group.keys.map((key) => NAV_ITEMS.find((item) => item.key === key)!).map((item) => {
            const Icon = item.icon;
            const isActive = active === item.key;
            return (
              <button
                title={item.label} aria-label={item.label} key={item.key}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => { onSelect(item.key); onMobileClose?.(); }}
                className={`relative flex min-w-0 w-full items-center gap-3 px-3 py-2.5 min-h-[42px] rounded-[8px] text-sm font-medium text-left transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#1D2A44] text-white font-semibold'
                    : 'text-[#A8B0BF] hover:text-white hover:bg-[#1D2A44]/50'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r"
                    style={{ backgroundColor: brandColor }}
                    aria-hidden="true"
                  />
                )}
                <Icon className="w-5 h-5 shrink-0" strokeWidth={1.85} />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}</div></div></div>)}
        </nav>
      </div>

      <div className="shrink-0 flex flex-col gap-1 pt-2">
        <button type="button" aria-expanded={!collapsed} aria-label={collapsed ? 'Abrir navegação' : 'Fechar navegação'} title={collapsed ? 'Abrir navegação' : 'Fechar navegação'} onClick={mobileOpen ? onMobileClose : toggle} className="absolute right-0 bottom-[112px] flex h-11 w-9 items-center justify-center rounded-l-md bg-[#101828] text-[#A8B0BF] hover:text-white hover:bg-[#1D2A44] cursor-pointer">
          {collapsed ? <ChevronRight size={17} aria-hidden="true" /> : <ChevronLeft size={17} aria-hidden="true" />}
        </button>
        <button
          type="button"
          aria-label="Configurações" title="Configurações"
          aria-current={active === 'settings' ? 'page' : undefined}
          onClick={() => { onSelect('settings'); onMobileClose?.(); }}
          className={`relative flex items-center gap-3 px-3 py-2.5 min-h-[42px] rounded-[8px] text-sm font-medium text-left transition-colors cursor-pointer ${
            active === 'settings'
              ? 'bg-[#1D2A44] text-white font-semibold'
              : 'text-[#A8B0BF] hover:text-white hover:bg-[#1D2A44]/50'
          }`}
        >
          {active === 'settings' && (
            <span
              className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-[#9A6212] rounded-r"
              aria-hidden="true"
            />
          )}
          <Settings className="w-5 h-5 shrink-0" strokeWidth={1.85} />
          {!collapsed && <span>Configurações</span>}
        </button>

        <button
          type="button"
          aria-label="Sair" title="Sair" onClick={onLogout}
          className="flex items-center gap-3 px-3 py-2.5 min-h-[42px] rounded-[8px] text-sm font-medium text-[#A8B0BF] hover:text-white hover:bg-[#1D2A44]/50 text-left transition-colors cursor-pointer"
        >
          <LogOut className="w-5 h-5 shrink-0" strokeWidth={1.85} />
          {!collapsed && <span>Sair</span>}
        </button>
      </div>
    </aside>
    </>
  );
}
