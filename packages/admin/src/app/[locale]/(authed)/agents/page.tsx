'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Copy, Plus } from 'lucide-react';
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
import { fmtDate } from '@/lib/utils';
import { Agent, CreatedAgent, tms } from '@/lib/tms';

export default function AgentsPage() {
  const t = useTranslations('agents');
  const tApi = useTranslations('apiKeys.secretModal');
  const tCommon = useTranslations('common');
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['agents'],
    queryFn: async () => (await tms.get<Agent[]>('/agents')).data,
  });

  const [open, setOpen] = React.useState(false);
  const [secret, setSecret] = React.useState<CreatedAgent | null>(null);
  const [warehouseId, setWarehouseId] = React.useState('');
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const res = await tms.post<CreatedAgent>('/agents', {
        warehouseId: warehouseId.trim(),
        name: name.trim(),
      });
      qc.invalidateQueries({ queryKey: ['agents'] });
      setOpen(false);
      setSecret(res.data);
      setWarehouseId('');
      setName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  }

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
              <TableHead>{t('columns.name')}</TableHead>
              <TableHead>{t('columns.warehouseId')}</TableHead>
              <TableHead>{t('columns.active')}</TableHead>
              <TableHead className="text-right">{t('columns.lastConnected')}</TableHead>
              <TableHead className="text-right">{t('columns.lastHeartbeat')}</TableHead>
              <TableHead className="text-right">{t('columns.connectionCount')}</TableHead>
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
            {!list.isPending && (list.data ?? []).length === 0 && <TableEmpty colSpan={6}>{t('empty')}</TableEmpty>}
            {(list.data ?? []).map((a) => (
              <TableRow key={a.id}>
                <TableCell>{a.name}</TableCell>
                <TableCell className="font-mono text-xs">{a.warehouseId}</TableCell>
                <TableCell>
                  <Badge variant={a.isActive ? 'success' : 'secondary'}>
                    {a.isActive ? tCommon('yes') : tCommon('no')}
                  </Badge>
                </TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">{fmtDate(a.lastConnectedAt)}</TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">{fmtDate(a.lastHeartbeatAt)}</TableCell>
                <TableCell className="text-right">{a.connectionCount}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('newButton')}</DialogTitle>
            <DialogDescription>{t('subtitle')}</DialogDescription>
          </DialogHeader>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="warehouseId">{t('columns.warehouseId')}</Label>
              <Input id="warehouseId" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="name">{t('columns.name')}</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            {error && (
              <p className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  {tCommon('cancel')}
                </Button>
              </DialogClose>
              <Button type="submit" disabled={pending}>
                {pending ? '...' : tCommon('save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {secret && (
        <Dialog open={true} onOpenChange={(v) => !v && setSecret(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{tApi('title')}</DialogTitle>
              <DialogDescription>{tApi('subtitle')}</DialogDescription>
            </DialogHeader>
            <div className="rounded-md border bg-muted/50 p-3 font-mono text-xs break-all">{secret.key}</div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => navigator.clipboard.writeText(secret.key)}
                className="gap-2"
              >
                <Copy className="h-4 w-4" />
                {tApi('copy')}
              </Button>
              <Button onClick={() => setSecret(null)}>{tApi('done')}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
