'use client';

import * as React from 'react';
import { useRouter } from '@/i18n/navigation';
import { getJwt } from '@/lib/auth';

/**
 * Client-side auth guard. Wraps protected pages; redirects to /login when no
 * JWT is found in localStorage. Doing this on the client (rather than as a
 * Next middleware) is fine because the browser is the only place the token
 * lives — nothing protected ships from the server.
 */
export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = React.useState(false);

  React.useEffect(() => {
    if (!getJwt()) {
      router.replace('/login');
      return;
    }
    setReady(true);
  }, [router]);

  if (!ready) {
    return (
      <div className="flex h-[60vh] items-center justify-center text-sm text-muted-foreground">
        ...
      </div>
    );
  }
  return <>{children}</>;
}
