'use client';

import { useTranslations } from 'next-intl';
import { Card } from '@/components/ui/card';
import { Table, TableBody, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table';

/**
 * Shipments list view. The list-shipments backend endpoint is scheduled for
 * Phase 3; the page renders the table chrome + i18n now so it's ready to wire.
 */
export default function ShipmentsPage() {
  const t = useTranslations('shipments');

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
      </header>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.trackingNo')}</TableHead>
              <TableHead>{t('columns.carrier')}</TableHead>
              <TableHead>{t('columns.service')}</TableHead>
              <TableHead>{t('columns.status')}</TableHead>
              <TableHead className="text-right">{t('columns.rate')}</TableHead>
              <TableHead className="text-right">{t('columns.createdAt')}</TableHead>
              <TableHead className="text-right">{t('columns.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableEmpty colSpan={7}>{t('empty')}</TableEmpty>
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
