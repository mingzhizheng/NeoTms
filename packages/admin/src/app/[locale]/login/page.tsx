'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { setJwt } from '@/lib/auth';
import { tms } from '@/lib/tms';

export default function LoginPage() {
  const t = useTranslations('login');
  const tApp = useTranslations('app');
  const router = useRouter();
  const [token, setToken] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    setPending(true);
    setError(null);
    setJwt(token.trim());
    try {
      // Sanity check: hit a JWT-only endpoint to validate the token before we
      // commit the user into the app.
      await tms.get('/api-keys');
      router.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error'));
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6">
      <form onSubmit={onSubmit} className="w-full max-w-md space-y-6">
        <header>
          <p className="text-xs uppercase tracking-widest text-muted-foreground">
            {tApp('name')}
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t('subtitle')}</p>
        </header>

        <div className="space-y-2">
          <Label htmlFor="token">{t('tokenLabel')}</Label>
          <Input
            id="token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={t('tokenPlaceholder')}
            className="font-mono"
            autoComplete="off"
            spellCheck={false}
          />
        </div>

        {error && (
          <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button type="submit" disabled={pending} className="w-full">
          {pending ? '...' : t('submit')}
        </Button>

        <hr className="swiss" />
        <p className="text-center text-xs text-muted-foreground">{tApp('footer')}</p>
      </form>
    </main>
  );
}
