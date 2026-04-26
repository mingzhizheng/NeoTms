'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Copy, Plus, Trash2 } from 'lucide-react';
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
import { ApiKey, CreatedApiKey, tms } from '@/lib/tms';

export default function ApiKeysPage() {
  const t = useTranslations('apiKeys');
  const tCommon = useTranslations('common');
  const qc = useQueryClient();

  const list = useQuery({
    queryKey: ['api-keys'],
    queryFn: async () => (await tms.get<ApiKey[]>('/api-keys')).data,
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => tms.delete(`/api-keys/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['api-keys'] }),
  });

  const [open, setOpen] = React.useState(false);
  const [secret, setSecret] = React.useState<CreatedApiKey | null>(null);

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
              <TableHead>{t('columns.keyPrefix')}</TableHead>
              <TableHead>{t('columns.scopes')}</TableHead>
              <TableHead>{t('columns.active')}</TableHead>
              <TableHead className="text-right">{t('columns.lastUsed')}</TableHead>
              <TableHead className="text-right">{t('columns.createdAt')}</TableHead>
              <TableHead className="text-right">{t('columns.actions')}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isPending && (
              <TableRow>
                <TableCell colSpan={7} className="py-8 text-center text-sm text-muted-foreground">
                  {tCommon('loading')}
                </TableCell>
              </TableRow>
            )}
            {!list.isPending && (list.data ?? []).length === 0 && <TableEmpty colSpan={7}>—</TableEmpty>}
            {(list.data ?? []).map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.name}</TableCell>
                <TableCell className="font-mono text-xs">{row.keyPrefix}…</TableCell>
                <TableCell>
                  {row.scopes.length === 0 ? (
                    <span className="text-muted-foreground">—</span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {row.scopes.map((s) => (
                        <Badge key={s} variant="outline">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={row.isActive ? 'success' : 'secondary'}>
                    {row.isActive ? tCommon('yes') : tCommon('no')}
                  </Badge>
                </TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">{fmtDate(row.lastUsedAt)}</TableCell>
                <TableCell className="text-right text-xs text-muted-foreground">{fmtDate(row.createdAt)}</TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      if (window.confirm(t('revokeConfirm'))) revoke.mutate(row.id);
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

      <NewKeyDialog
        open={open}
        onOpenChange={setOpen}
        onCreated={(created) => {
          qc.invalidateQueries({ queryKey: ['api-keys'] });
          setOpen(false);
          setSecret(created);
        }}
      />

      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
    </div>
  );
}

function NewKeyDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCreated: (created: CreatedApiKey) => void;
}) {
  const t = useTranslations('apiKeys');
  const [name, setName] = React.useState('');
  const [scopes, setScopes] = React.useState('');
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const body = {
        name: name.trim(),
        scopes: scopes
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      };
      const res = await tms.post<CreatedApiKey>('/api-keys', body);
      onCreated(res.data);
      setName('');
      setScopes('');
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
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="name">{t('form.name')}</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="scopes">{t('form.scopes')}</Label>
            <Input id="scopes" value={scopes} onChange={(e) => setScopes(e.target.value)} placeholder="rates:read, shipments:write" />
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
              {pending ? '...' : t('form.create')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SecretDialog({ secret, onClose }: { secret: CreatedApiKey | null; onClose: () => void }) {
  const t = useTranslations('apiKeys.secretModal');
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    setCopied(false);
  }, [secret]);

  if (!secret) return null;

  async function copy() {
    if (!secret) return;
    await navigator.clipboard.writeText(secret.key);
    setCopied(true);
  }

  return (
    <Dialog open={!!secret} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('subtitle')}</DialogDescription>
        </DialogHeader>
        <div className="rounded-md border bg-muted/50 p-3 font-mono text-xs break-all">
          {secret.key}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={copy} className="gap-2">
            <Copy className="h-4 w-4" />
            {copied ? t('copied') : t('copy')}
          </Button>
          <Button onClick={onClose}>{t('done')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
