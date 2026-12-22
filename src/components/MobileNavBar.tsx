import { memo } from 'react';
import { Compass, FlaskConical, Home, Library, Search } from 'lucide-react';
import type { NavRoute } from '../types/music';
import {
  getRouteForMobileNavItem,
  isMobileNavItemActive,
  MOBILE_NAV_DESTINATIONS,
  type MobileNavDestinationId,
} from '../utils/mobileLayout';

interface MobileNavBarProps {
  route: NavRoute;
  onNavigate: (route: NavRoute) => void;
}

const ICONS: Record<MobileNavDestinationId, typeof Home> = {
  home: Home,
  search: Search,
  explore: Compass,
  library: Library,
  labs: FlaskConical,
};

export const MobileNavBar = memo(function MobileNavBar({
  route,
  onNavigate,
}: MobileNavBarProps) {
  return (
    <nav
      aria-label="Mobile navigation"
      data-testid="mobile-bottom-nav"
      className="vesper-mobile-nav vesper-safe-bottom z-30 shrink-0 border-t border-white/[0.07] bg-[#08080d]/96 backdrop-blur-lg md:hidden"
    >
      <div className="grid h-[50px] grid-cols-5 items-stretch px-1">
        {MOBILE_NAV_DESTINATIONS.map((item) => {
          const Icon = ICONS[item.id];
          const active = isMobileNavItemActive(item.id, route);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(getRouteForMobileNavItem(item.id))}
              aria-current={active ? 'page' : undefined}
              aria-label={item.label}
              data-testid={`mobile-nav-${item.id}`}
              className={`relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 transition-colors duration-150 ${
                active
                  ? 'text-[#FCFCFC]'
                  : 'text-[#848492] active:bg-white/[0.05] hover:text-[#d0d0da]'
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 h-[2px] w-6 -translate-x-1/2 rounded-b-full bg-[#F06078]"
                />
              )}
              <Icon
                className={`h-[19px] w-[19px] shrink-0 transition-transform duration-150 ${
                  active ? 'scale-[1.04] text-[#F06078]' : ''
                }`}
                strokeWidth={active ? 2.25 : 1.85}
                aria-hidden="true"
              />
              <span
                className={`text-[10.5px] leading-none tracking-tight ${
                  active ? 'font-semibold text-[#FCFCFC]' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
});
