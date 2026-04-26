'use client';

import * as React from 'react';
import {
  BarChart3,
  Calculator,
  KeyRound,
  Package,
  Printer,
  Truck,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

interface NavItem {
  href: '/' | '/shipments' | '/carriers' | '/api-keys' | '/agents' | '/rate-calculator';
  i18nKey:
    | 'dashboard'
    | 'shipments'
    | 'carriers'
    | 'apiKeys'
    | 'agents'
    | 'rateCalculator';
  icon: React.ComponentType<{ className?: string }>;
}

const items: NavItem[] = [
  { href: '/', i18nKey: 'dashboard', icon: BarChart3 },
  { href: '/shipments', i18nKey: 'shipments', icon: Package },
  { href: '/carriers', i18nKey: 'carriers', icon: Truck },
  { href: '/api-keys', i18nKey: 'apiKeys', icon: KeyRound },
  { href: '/agents', i18nKey: 'agents', icon: Printer },
  { href: '/rate-calculator', i18nKey: 'rateCalculator', icon: Calculator },
];

export function Sidebar() {
  const pathname = usePathname();
  const t = useTranslations('nav');

  return (
    <aside className="hidden w-56 shrink-0 border-r bg-muted/20 lg:block">
      <nav className="flex flex-col gap-0.5 p-3">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = item.href === '/' ? pathname === '/' : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors',
                isActive
                  ? 'bg-secondary font-medium text-secondary-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              <Icon className="h-4 w-4" />
              {t(item.i18nKey)}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
