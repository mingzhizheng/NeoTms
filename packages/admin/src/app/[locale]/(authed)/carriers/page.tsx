'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { fmtDate } from '@/lib/utils';
import { CarrierAccount, CarrierCode, tms } from '@/lib/tms';

export default function CarriersPage() {
  const t = useTranslations('carriers');
  const tCommon = useTranslations('common');
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['carriers'],
    queryFn: async () => (await tms.get<CarrierAccount[]>('/accounts')).data,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => tms.delete(`/accounts/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['carriers'] }),
  });

  const [open, setOpen] = React.useState(false);

  return (
    <div className="space-y-6">
      <header className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        <Button onClick={() => setOpen(true)} className="gap-2">
          <Plus className="h-4 w-4" />
          {t('newButton')}
        </Button>
      </header>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('columns.carrier')}</TableHead>
              <TableHead>{t('columns.displayName')}</TableHead>
              <TableHead>{t('columns.providerType')}</TableHead>
              <TableHead>{t('columns.active')}</TableHead>
              <TableHead className="text-right">{t('columns.createdAt')}</TableHead>
              <TableHead className="text-right">{t('columns.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isPending && (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                  {tCommon('loading')}
                </TableCell>
              </TableRow>
            )}
            {!list.isPending && (list.data ?? []).length === 0 && (
              <TableEmpty colSpan={6}>—</TableEmpty>
            )}
            {(list.data ?? []).map((row) => (
              <TableRow key={row.id}>
                <TableCell className="font-mono text-xs uppercase">{row.carrier}</TableCell>
                <TableCell>{row.displayName}</TableCell>
                <TableCell>
                  <Badge variant={row.providerType === 'direct' ? 'default' : 'secondary'}>
                    {row.providerType}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Badge variant={row.isActive ? 'success' : 'secondary'}>
                    {row.isActive ? tCommon('yes') : tCommon('no')}
                  </Badge>
                </TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">
                  {fmtDate(row.createdAt)}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      if (window.confirm(t('deleteConfirm'))) remove.mutate(row.id);
                    }}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <NewCarrierDialog
        open={open}
        onOpenChange={setOpen}
        onCreated={() => {
          qc.invalidateQueries({ queryKey: ['carriers'] });
          setOpen(false);
        }}
      />
    </div>
  );
}

function NewCarrierDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: () => void;
}) {
  const t = useTranslations('carriers');
  const [carrier, setCarrier] = React.useState<CarrierCode>('fedex');
  const [displayName, setDisplayName] = React.useState('');
  const [providerType, setProviderType] = React.useState<'direct' | 'easypost'>('direct');
  const [credentials, setCredentials] = React.useState('{\n  "clientId": "",\n  "clientSecret": "",\n  "accountNumber": ""\n}');
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      // TMS expects credentials JSON encoded as a string in `apiKey`.
      JSON.parse(credentials); // local validate
      await tms.post('/accounts', {
        carrier,
        displayName: displayName.trim(),
        providerType,
        apiKey: credentials,
      });
      onCreated();
      // reset
      setDisplayName('');
      setCredentials('{\n  "clientId": "",\n  "clientSecret": "",\n  "accountNumber": ""\n}');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('newButton')}</DialogTitle>
          <DialogDescription>{t('subtitle')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="carrier">{t('form.carrier')}</Label>
            <Select value={carrier} onValueChange={(v) => setCarrier(v as CarrierCode)}>
              <SelectTrigger id="carrier">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fedex">FedEx</SelectItem>
                <SelectItem value="ups">UPS</SelectItem>
                <SelectItem value="usps">USPS</SelectItem>
                <SelectItem value="easypost">EasyPost</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="name">{t('form.displayName')}</Label>
            <Input
              id="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="provider">{t('form.providerType')}</Label>
            <Select value={providerType} onValueChange={(v) => setProviderType(v as 'direct' | 'easypost')}>
              <SelectTrigger id="provider">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="direct">{t('form.providerDirect')}</SelectItem>
                <SelectItem value="easypost">{t('form.providerEasypost')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="creds">{t('form.credentials')}</Label>
            <textarea
              id="creds"
              value={credentials}
              onChange={(e) => setCredentials(e.target.value)}
              rows={6}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            <p className="text-xs text-muted-foreground">{t('form.credentialsHint')}</p>
          </div>

          {error && (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {t('form.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending ? '...' : t('form.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
