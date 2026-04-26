'use client';

import * as React from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Globe, LogOut, Monitor, Moon, Sun } from 'lucide-react';
import { useRouter, usePathname } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { clearJwt } from '@/lib/auth';

export function Topbar() {
  const t = useTranslations('topbar');
  const tNav = useTranslations('nav');
  const tApp = useTranslations('app');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();

  function switchLocale(next: string) {
    router.replace(pathname, { locale: next as 'zh-CN' | 'en' });
  }

  function logout() {
    clearJwt();
    router.replace('/login');
  }

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/80 px-6 backdrop-blur">
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold tracking-tight">{tApp('name')}</span>
      </div>

      <div className="flex items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="gap-1.5">
              <Globe className="h-4 w-4" />
              <span className="hidden sm:inline">{locale === 'zh-CN' ? '中文' : 'English'}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t('language')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {routing.locales.map((l) => (
              <DropdownMenuItem key={l} onSelect={() => switchLocale(l)}>
                {l === 'zh-CN' ? '中文 (简体)' : 'English'}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label={t('theme')}>
              {theme === 'dark' ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t('theme')}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setTheme('light')}>
              <Sun className="h-4 w-4" /> {t('themeLight')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTheme('dark')}>
              <Moon className="h-4 w-4" /> {t('themeDark')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTheme('system')}>
              <Monitor className="h-4 w-4" /> {t('themeSystem')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <Button variant="ghost" size="sm" onClick={logout} className="gap-1.5">
          <LogOut className="h-4 w-4" />
          <span className="hidden sm:inline">{tNav('logout')}</span>
        </Button>
      </div>
    </header>
  );
}
