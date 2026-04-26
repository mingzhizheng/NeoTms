'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Calculator } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableEmpty, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { fmtMoney } from '@/lib/utils';
import { RatesRequest, RatesResponse, tms } from '@/lib/tms';

const DEFAULT_FROM = {
  name: 'Warehouse',
  street1: '1 Logistics Way',
  city: 'Memphis',
  state: 'TN',
  postalCode: '38116',
  country: 'US',
};
const DEFAULT_TO = {
  name: 'Customer',
  street1: '350 5th Ave',
  city: 'New York',
  state: 'NY',
  postalCode: '10118',
  country: 'US',
};

export default function RateCalculatorPage() {
  const t = useTranslations('rateCalc');
  const [from, setFrom] = React.useState(DEFAULT_FROM);
  const [to, setTo] = React.useState(DEFAULT_TO);
  const [parcel, setParcel] = React.useState({ weightLb: 5, lengthIn: 10, widthIn: 8, heightIn: 6 });
  const [strategy, setStrategy] = React.useState<RatesRequest['strategy']>('cheapest');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [result, setResult] = React.useState<RatesResponse | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const body: RatesRequest = { fromAddress: from, toAddress: to, parcel, strategy };
      const res = await tms.post<RatesResponse>('/tms/rates', body);
      setResult(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t('subtitle')}</p>
      </header>

      <form onSubmit={onSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>{t('from')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <AddressFields value={from} onChange={setFrom} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('to')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <AddressFields value={to} onChange={setTo} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('parcel')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <NumberField id="w" label={t('weight')} value={parcel.weightLb} onChange={(v) => setParcel({ ...parcel, weightLb: v })} />
              <NumberField id="l" label={t('length')} value={parcel.lengthIn} onChange={(v) => setParcel({ ...parcel, lengthIn: v })} />
              <NumberField id="wi" label={t('width')} value={parcel.widthIn} onChange={(v) => setParcel({ ...parcel, widthIn: v })} />
              <NumberField id="h" label={t('height')} value={parcel.heightIn} onChange={(v) => setParcel({ ...parcel, heightIn: v })} />
            </div>
            <div className="space-y-1.5 pt-2">
              <Label htmlFor="strategy">{t('strategy')}</Label>
              <Select value={strategy} onValueChange={(v) => setStrategy(v as RatesRequest['strategy'])}>
                <SelectTrigger id="strategy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cheapest">{t('strategyOptions.cheapest')}</SelectItem>
                  <SelectItem value="fastest">{t('strategyOptions.fastest')}</SelectItem>
                  <SelectItem value="weighted">{t('strategyOptions.weighted')}</SelectItem>
                  <SelectItem value="preferred_carrier">{t('strategyOptions.preferred_carrier')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <Button type="submit" disabled={pending} className="w-full gap-2">
              <Calculator className="h-4 w-4" />
              {pending ? '...' : t('submit')}
            </Button>
          </CardContent>
        </Card>
      </form>

      {error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      {result && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
              {t('results')}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t('cacheStats', {
                hits: result.cache.hits,
                misses: result.cache.misses,
                total: result.cache.total,
              })}
            </p>
          </div>
          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Carrier</TableHead>
                  <TableHead>Service</TableHead>
                  <TableHead className="text-right">Rate</TableHead>
                  <TableHead className="text-right">Days</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.rates.length === 0 && <TableEmpty colSpan={4}>{t('noResults')}</TableEmpty>}
                {result.rates.map((r, i) => (
                  <TableRow key={`${r.carrier}-${r.serviceCode}-${i}`}>
                    <TableCell className="font-mono text-xs uppercase">{r.carrier}</TableCell>
                    <TableCell className="font-mono text-xs">{r.serviceCode}</TableCell>
                    <TableCell className="text-right font-medium">{fmtMoney(r.rateAmount, r.currency)}</TableCell>
                    <TableCell className="text-right">{r.deliveryDays ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {result.errors.length > 0 && (
            <details className="rounded-md border bg-muted/30 p-3">
              <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                errors[] ({result.errors.length})
              </summary>
              <pre className="mt-2 overflow-x-auto text-xs">{JSON.stringify(result.errors, null, 2)}</pre>
            </details>
          )}
        </section>
      )}
    </div>
  );
}

function AddressFields({
  value,
  onChange,
}: {
  value: typeof DEFAULT_FROM;
  onChange: (v: typeof DEFAULT_FROM) => void;
}) {
  return (
    <div className="space-y-2.5">
      <Input value={value.name} placeholder="Name" onChange={(e) => onChange({ ...value, name: e.target.value })} />
      <Input value={value.street1} placeholder="Street 1" onChange={(e) => onChange({ ...value, street1: e.target.value })} />
      <div className="grid grid-cols-2 gap-2">
        <Input value={value.city} placeholder="City" onChange={(e) => onChange({ ...value, city: e.target.value })} />
        <Input value={value.state} placeholder="State" onChange={(e) => onChange({ ...value, state: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Input value={value.postalCode} placeholder="ZIP" onChange={(e) => onChange({ ...value, postalCode: e.target.value })} />
        <Input value={value.country} placeholder="Country" onChange={(e) => onChange({ ...value, country: e.target.value })} />
      </div>
    </div>
  );
}

function NumberField({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" step="0.01" min="0" value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

void Badge;
