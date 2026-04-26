import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['zh-CN', 'en'],
  defaultLocale: 'zh-CN',
  // Always include the locale prefix so URLs are stable.
  localePrefix: 'always',
});

export type Locale = (typeof routing.locales)[number];
