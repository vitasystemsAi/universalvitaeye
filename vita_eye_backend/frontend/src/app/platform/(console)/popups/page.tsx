'use client';

import { Copy, PartyPopper, Pencil, Play, PlusCircle, Square, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { PopupEditor, type PlatformPopup } from '@/components/platform/PopupEditor';
import { daysShown, frequencyLabel, popupState, type PopupState } from '@/components/popups/popupForm';
import { PRESETS } from '@/components/popups/popupPresets';
import { Badge, Button, Card, ConfirmDialog, EmptyState, ErrorBanner, LoadingBlock, PageHeader } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useApi } from '@/lib/hooks';
import type { ClientRow } from '@/lib/platform';

const STATES: Record<PopupState, ['green' | 'blue' | 'neutral', string]> = {
  showing: ['green', 'Showing now'],
  scheduled: ['blue', 'Scheduled'],
  ended: ['neutral', 'Ended'],
  draft: ['neutral', 'Off'],
};

/** Every client, page by page. */
async function loadClients(): Promise<ClientRow[]> {
  const rows: ClientRow[] = [];
  for (let page = 1; ; page += 1) {
    const { data, meta } = await api.get<ClientRow[]>('/platform/organizations', { page, pageSize: 100 });
    rows.push(...data);
    if (!meta || page >= meta.totalPages) return rows;
  }
}

export default function PopupMessagesPage() {
  const notify = useToast();
  const { data, loading, error, reload } = useApi<PlatformPopup[]>('/platform/login-popups');
  const [clients, setClients] = useState<ClientRow[]>([]);
  const [editor, setEditor] = useState<{ start: PlatformPopup | null; copy?: boolean } | null>(null);
  const [deleting, setDeleting] = useState<PlatformPopup | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    loadClients().then(setClients, (err) => notify('error', 'Could not load the client list', errorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function change(row: PlatformPopup, work: () => Promise<unknown>, done: string) {
    setBusy(row.id);
    try {
      await work();
      notify('success', done);
      await reload();
    } catch (err) {
      notify('error', 'That did not work', errorMessage(err));
    } finally {
      setBusy(null);
      setDeleting(null);
    }
  }

  if (editor) {
    const title = editor.start && !editor.copy ? 'Edit popup message' : 'New popup message';
    return (
      <>
        <PageHeader title={title} icon={<PartyPopper className="h-5 w-5" />} description="Clients see this in the middle of the screen after they sign in." />
        <PopupEditor
          start={editor.start}
          copy={editor.copy}
          clients={clients}
          onCancel={() => setEditor(null)}
          onDone={() => {
            setEditor(null);
            void reload();
          }}
        />
      </>
    );
  }

  const audience = (row: PlatformPopup) => {
    if (!row.organizationIds) return 'All clients';
    const names = row.organizationIds.map((id) => clients.find((c) => c.id === id)?.name).filter(Boolean);
    return names.length === 1 ? names[0] : `${row.organizationIds.length} clients`;
  };

  return (
    <>
      <PageHeader
        title="Popup messages"
        icon={<PartyPopper className="h-5 w-5" />}
        description="Festival wishes, offers and news that clients see after they sign in."
        actions={
          <Button icon={<PlusCircle className="h-4 w-4" />} onClick={() => setEditor({ start: null })}>
            New message
          </Button>
        }
      />
      {error && <ErrorBanner error={error} onRetry={reload} />}
      {loading && !data ? (
        <LoadingBlock />
      ) : data && !data.length ? (
        <Card>
          <EmptyState icon={<PartyPopper className="h-6 w-6" />} title="No popup messages yet" description="Start from a festival or announcement template." action={<Button onClick={() => setEditor({ start: null })}>New message</Button>} />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {data?.map((row) => {
            const state = popupState(row);
            const [tone, label] = STATES[state];
            const days = daysShown(state === 'showing' ? null : row.startsAt, row.endsAt);
            return (
              <Card key={row.id} className="flex overflow-hidden">
                <div className="w-3 shrink-0" style={{ background: `linear-gradient(${row.design.from}, ${row.design.accent})` }} />
                <div className="min-w-0 flex-1 p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 truncate text-base font-semibold text-ink-100">{row.title}</h2>
                    <Badge tone={tone} dot>
                      {label}
                    </Badge>
                  </div>
                  <p className="mt-1 line-clamp-2 text-sm text-ink-300">{row.message}</p>
                  <p className="mt-3 text-xs text-ink-400">
                    {PRESETS.find((p) => p.template === row.template)?.name ?? row.template} · {audience(row)} · {frequencyLabel(row)}
                  </p>
                  <p className="mt-1 text-xs text-ink-400">
                    {row.startsAt ? `From ${fmtDateTime(row.startsAt)}` : 'Starts straight away'}
                    {row.endsAt ? `, until ${fmtDateTime(row.endsAt)}` : ', no end date'}
                    {state !== 'ended' && days && ` (${days} ${days === 1 ? 'day' : 'days'}${state === 'showing' ? ' left' : ''})`}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {state !== 'ended' && (
                      <Button
                        size="sm"
                        variant={row.isActive ? 'secondary' : 'primary'}
                        loading={busy === row.id}
                        icon={row.isActive ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                        onClick={() => void change(row, () => api.post(`/platform/login-popups/${row.id}/active`, { isActive: !row.isActive }), row.isActive ? 'Message stopped' : 'Message is on')}
                      >
                        {row.isActive ? 'Stop' : 'Send to clients'}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setEditor({ start: row })}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Copy className="h-3.5 w-3.5" />} onClick={() => setEditor({ start: row, copy: true })}>
                      Use again
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleting(row)}>
                      Delete
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this message?"
        message={<p>“{deleting?.title}” is removed and clients stop seeing it.</p>}
        confirmLabel="Delete"
        loading={busy !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && void change(deleting, () => api.delete(`/platform/login-popups/${deleting.id}`), 'Message deleted')}
      />
    </>
  );
}
