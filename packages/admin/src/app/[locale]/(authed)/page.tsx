'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { fmtDate, fmtMoney } from '@/lib/utils';
import { tms, Agent, ApiKey } from '@/lib/tms';

export default function DashboardPage() {
  const t = useTranslations('dashboard');
  const tShip = useTranslations('shipments');

  const agents = useQuery({
    queryKey: ['agents'],
    queryFn: async () => (await tms.get<Agent[]>('/agents')).data,
  });
  const apiKeys = useQuery({
    queryKey: ['api-keys'],
    queryFn: async () => (await tms.get<ApiKey[]>('/api-keys')).data,
  });

  const onlineAgents = (agents.data ?? []).filter((a) => a.isActive && !!a.lastConnectedAt).length;

  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('metricsLast24h')}</p>
      </header>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label={t('agentsOnline')} value={onlineAgents} loading={agents.isPending} />
        <MetricCard
          label="API Keys"
          value={(apiKeys.data ?? []).filter((k) => k.isActive).length}
          loading={apiKeys.isPending}
        />
        <MetricCard label={t('shipmentsToday')} value="—" hint="Phase 3" />
        <MetricCard label={t('rateCacheHitRate')} value="—" hint="Phase 3" />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
          {t('recentShipments')}
        </h2>
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{tShip('columns.trackingNo')}</TableHead>
                <TableHead>{tShip('columns.carrier')}</TableHead>
                <TableHead>{tShip('columns.status')}</TableHead>
                <TableHead className="text-right">{tShip('columns.rate')}</TableHead>
                <TableHead className="text-right">{tShip('columns.createdAt')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableEmpty colSpan={5}>{tShip('empty')}</TableEmpty>
            </TableBody>
          </Table>
        </Card>
      </section>
    </div>
  );
}

function MetricCard({
  label,
  value,
  hint,
  loading,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  loading?: boolean;
}) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-semibold tabular-nums">
          {loading ? <span className="text-muted-foreground">…</span> : value}
        </div>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

// Suppress eslint unused complaints for fmt helpers used elsewhere
void fmtDate;
void fmtMoney;
void Badge;
