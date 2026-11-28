import React from 'react';
import {
  Activity,
  ChevronDown,
  MessageSquareWarning,
  Server,
  ShieldAlert,
  ShieldCheck,
  Store,
} from 'lucide-react';
import type { DiagnosticsSubTab } from '../../utils/navigationSync';
import { DIAGNOSTICS_NAV_GROUPS, getDiagnosticsNavItem } from './diagnosticsHelpers';

const SECTION_ICONS: Record<DiagnosticsSubTab, React.ComponentType<{ className?: string }>> = {
  overview: Activity,
  retail: Store,
  service: ShieldCheck,
  voc: MessageSquareWarning,
  operations: Server,
  'production-safety': ShieldAlert,
};

export interface DiagnosticsNavigationProps {
  activeSection: DiagnosticsSubTab;
  onSelectSection: (section: DiagnosticsSubTab) => void;
}

export const DiagnosticsNavigation: React.FC<DiagnosticsNavigationProps> = ({
  activeSection,
  onSelectSection,
}) => {
  const activeItem = getDiagnosticsNavItem(activeSection);
  const ActiveIcon = SECTION_ICONS[activeSection];

  return (
    <>
      {/* Tablet & Mobile Compact Accessible Section Selector (< 1280px) */}
      <div className="xl:hidden w-full">
        <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-indigo-500/15 flex items-center justify-center text-indigo-400 shrink-0">
              <ActiveIcon className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <label
                htmlFor="diagnostics-section-selector"
                className="block text-[11px] font-medium text-slate-400"
              >
                Diagnostics Section
              </label>
              <p className="text-xs text-slate-300 truncate">{activeItem.description}</p>
            </div>
          </div>

          <div className="relative sm:w-64 shrink-0">
            <select
              id="diagnostics-section-selector"
              aria-label="Select System Diagnostics section"
              value={activeSection}
              onChange={(e) => onSelectSection(e.target.value as DiagnosticsSubTab)}
              className="w-full min-h-[44px] appearance-none rounded-lg bg-slate-950 border border-slate-700/90 pl-3.5 pr-9 py-2 text-sm font-medium text-slate-100 focus:outline-none focus:border-indigo-500 transition-colors cursor-pointer"
            >
              {DIAGNOSTICS_NAV_GROUPS.map((group) => (
                <optgroup key={group.id} label={group.label}>
                  {group.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <ChevronDown
              className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
          </div>
        </div>
      </div>

      {/* Desktop Vertical Secondary Navigation (>= 1280px, 224px width) */}
      <aside
        aria-label="System Diagnostics Navigation"
        className="hidden xl:block w-[224px] shrink-0 sticky top-20 self-start"
      >
        <nav aria-label="System Diagnostics Sections" className="space-y-5">
          {DIAGNOSTICS_NAV_GROUPS.map((group, groupIndex) => (
            <div
              key={group.id}
              className={groupIndex > 0 ? 'pt-4 border-t border-slate-800/70' : ''}
            >
              <div className="px-3 mb-2 text-[11px] font-semibold tracking-wider uppercase text-slate-500 select-none">
                {group.label}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = SECTION_ICONS[item.id];
                  const isActive = activeSection === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onSelectSection(item.id)}
                        aria-current={isActive ? 'page' : undefined}
                        className={`w-full min-h-[40px] flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/80 ${
                          isActive
                            ? 'bg-indigo-500/12 text-indigo-300 font-medium'
                            : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/80 font-normal'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 transition-colors ${
                            isActive ? 'text-indigo-400' : 'text-slate-500'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
    </>
  );
};
