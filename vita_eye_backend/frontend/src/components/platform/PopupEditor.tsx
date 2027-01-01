'use client';

import { ImagePlus, Play, Send, Trash2 } from 'lucide-react';
import { useEffect, useState, type ChangeEvent, type CSSProperties } from 'react';
import { PopupArt } from '@/components/popups/PopupArt';
import { PopupDialog, PopupPoster } from '@/components/popups/PopupPoster';
import { daysShown, endAfterDays, fromPreset, fromRow, MAX_DAYS, MAX_TIMES, readTimes, toPayload, type PopupForm, type PopupRow } from '@/components/popups/popupForm';
import { preparePopupImage } from '@/components/popups/popupImage';
import { contrast, EFFECTS, ENTRANCES, IMAGE_EFFECTS, LAYOUTS, PRESETS, TEXT_EFFECTS, readableOn, type PopupDesign } from '@/components/popups/popupPresets';
import { cn } from '@/components/ui/cn';
import { Button, Card, Field, Input, Select, Switch, Textarea } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api';

export interface PlatformPopup extends PopupRow {
  /** null = every organization. */
  organizationIds: string[] | null;
}

interface Client {
  id: string;
  name: string;
}

const COLOURS: Array<[keyof PopupDesign, string]> = [
  ['from', 'Background, top'],
  ['to', 'Background, bottom'],
  ['accent', 'Button and art'],
];

function Choice({ label, value, options, onChange }: { label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** `start` is the message being edited, or a copy of one when `copy` is set. */
export function PopupEditor({ start, copy, clients, onDone, onCancel }: { start: PlatformPopup | null; copy?: boolean; clients: Client[]; onDone: () => void; onCancel: () => void }) {
  const notify = useToast();
  const editing = start && !copy ? start : null;
  const [form, setForm] = useState<PopupForm>(() => (start ? fromRow(start, copy) : fromPreset()));
  const [audience, setAudience] = useState<string[] | null>(start?.organizationIds ?? null);
  const [storedImage, setStoredImage] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<'draft' | 'send' | null>(null);
  const [playing, setPlaying] = useState(false);

  const set = (change: Partial<PopupForm>) => setForm((f) => ({ ...f, ...change }));
  const setDesign = (change: Partial<PopupDesign>) => setForm((f) => ({ ...f, design: { ...f.design, ...change } }));

  const days = daysShown(form.startsAt, form.endsAt);
  const setDays = (value: string) => set({ endsAt: Number(value) >= 1 ? endAfterDays(form.startsAt, Math.min(MAX_DAYS, Math.floor(Number(value)))) : '' });
  // Moving the start keeps the number of days.
  const setStart = (startsAt: string) => set({ startsAt, endsAt: days ? endAfterDays(startsAt, days) : form.endsAt });

  const needsImage = Boolean(start?.hasImage);
  useEffect(() => {
    if (!start || !needsImage) return;
    let cancelled = false;
    api
      .get<{ image: string | null }>(`/platform/login-popups/${start.id}`)
      .then(({ data }) => !cancelled && setStoredImage(data.image))
      .catch((err) => !cancelled && notify('error', 'Could not load the picture', errorMessage(err)));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start?.id, needsImage]);

  const image = form.image === undefined ? storedImage : form.image;
  const textContrast = contrast(readableOn(form.design.from, form.design.to), form.design.from);
  const hardToRead = Math.min(textContrast, contrast(readableOn(form.design.from, form.design.to), form.design.to)) < 4.5;

  async function chooseImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      set({ image: await preparePopupImage(file) });
    } catch (err) {
      notify('error', 'Picture not added', errorMessage(err));
    }
  }

  async function save(isActive: boolean) {
    setErrors({});
    setSaving(isActive ? 'send' : 'draft');
    const body = { ...toPayload(form, isActive), organizationIds: audience, ...(copy && form.image === undefined ? { image: storedImage } : {}) };
    try {
      if (editing) await api.patch(`/platform/login-popups/${editing.id}`, body);
      else await api.post('/platform/login-popups', body);
      notify('success', isActive ? 'Popup message is on' : 'Draft saved', isActive ? 'Clients see it after their next sign-in, or within a few minutes if they are signed in.' : undefined);
      onDone();
    } catch (err) {
      setErrors(err instanceof ApiError ? err.fieldErrors() : {});
      notify('error', 'Message not saved', err instanceof ApiError && Object.values(err.fieldErrors())[0] ? Object.values(err.fieldErrors())[0] : errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  const waitingForImage = needsImage && form.image === undefined && !storedImage;
  const toggleClient = (id: string) => setAudience((ids) => (ids?.includes(id) ? ids.filter((x) => x !== id) : [...(ids ?? []), id]));

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_440px]">
      <div className="space-y-6">
        <Card title="Template" description="Picking one fills in the words, colours and effects. Change anything after that.">
          <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 2xl:grid-cols-5">
            {PRESETS.map((p) => (
              <button
                key={p.template}
                type="button"
                aria-pressed={form.template === p.template}
                onClick={() => set({ template: p.template, title: p.title, message: p.message, buttonLabel: p.buttonLabel, design: { ...p.design, layout: form.design.layout } })}
                className={cn('flex flex-col items-center gap-2 rounded-xl p-3 text-center text-xs font-semibold ring-offset-2 ring-offset-ink-900 transition hover:brightness-110', form.template === p.template && 'ring-2 ring-brand-400')}
                style={{ background: `linear-gradient(165deg, ${p.design.from}, ${p.design.to})`, color: readableOn(p.design.from, p.design.to), '--lp-accent': p.design.accent, '--lp-text': readableOn(p.design.from, p.design.to) } as CSSProperties}
              >
                <span className="block h-14 w-14">
                  <PopupArt name={p.design.art} />
                </span>
                {p.name}
              </button>
            ))}
          </div>
        </Card>

        <Card title="Words">
          <div className="space-y-4 p-5">
            <Field label="Title" error={errors.title}>
              <Input value={form.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} />
            </Field>
            <Field label="Message" error={errors.message} hint={`${form.message.length} of 1000`}>
              <Textarea value={form.message} maxLength={1000} onChange={(e) => set({ message: e.target.value })} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Button text" error={errors.buttonLabel}>
                <Input value={form.buttonLabel} maxLength={40} onChange={(e) => set({ buttonLabel: e.target.value })} />
              </Field>
              <Field label="Button opens (optional)" error={errors.buttonUrl} hint="Leave empty to only close the message.">
                <Input value={form.buttonUrl} maxLength={500} placeholder="https://… or /alerts" onChange={(e) => set({ buttonUrl: e.target.value })} />
              </Field>
            </div>
          </div>
        </Card>

        <Card title="Picture and colours">
          <div className="space-y-5 p-5">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-ink-600 bg-ink-800 px-4 text-sm font-medium text-ink-100 focus-within:ring-2 focus-within:ring-brand-400 hover:bg-ink-700">
                <ImagePlus className="h-4 w-4" />
                {image ? 'Change picture' : 'Add your own picture'}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => void chooseImage(e)} />
              </label>
              {image && (
                <Button variant="ghost" icon={<Trash2 className="h-4 w-4" />} onClick={() => set({ image: null })}>
                  Remove picture
                </Button>
              )}
              <p className="text-xs text-ink-300">Without a picture, the template&apos;s own drawing is shown.</p>
            </div>
            {image && <Choice label="Picture layout" value={form.design.layout} options={LAYOUTS} onChange={(layout) => setDesign({ layout })} />}
            <div className="grid gap-4 sm:grid-cols-3">
              {COLOURS.map(([key, label]) => (
                <Field key={key} label={label} error={errors[`design.${key}`]}>
                  <input type="color" value={form.design[key]} onChange={(e) => setDesign({ [key]: e.target.value })} className="h-10 w-full cursor-pointer rounded-lg border border-ink-600 bg-ink-850 p-1" />
                </Field>
              ))}
            </div>
            {hardToRead && <p className="text-xs text-amber-300">The words may be hard to read. Use two background colours that are both dark or both light.</p>}
          </div>
        </Card>

        <Card title="Effects">
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Choice label="Screen effect" value={form.design.effect} options={EFFECTS} onChange={(effect) => setDesign({ effect })} />
            <Choice label="How it opens" value={form.design.entrance} options={ENTRANCES} onChange={(entrance) => setDesign({ entrance })} />
            <Choice label="Title effect" value={form.design.textEffect} options={TEXT_EFFECTS} onChange={(textEffect) => setDesign({ textEffect })} />
            <Choice label="Picture effect" value={form.design.imageEffect} options={IMAGE_EFFECTS} onChange={(imageEffect) => setDesign({ imageEffect })} />
          </div>
        </Card>

        <Card title="Who sees it, and when">
          <div className="space-y-5 p-5">
            <Choice
              label="Clients"
              value={audience ? 'some' : 'all'}
              options={[{ value: 'all', label: 'All clients' }, { value: 'some', label: 'Only the clients I choose' }]}
              onChange={(v) => setAudience(v === 'all' ? null : [])}
            />
            {audience && (
              <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-ink-700 p-2 sm:grid-cols-2">
                {clients.map((c) => (
                  <label key={c.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm text-ink-100 hover:bg-ink-800">
                    <input type="checkbox" checked={audience.includes(c.id)} onChange={() => toggleClient(c.id)} className="h-4 w-4 accent-brand-500" />
                    <span className="truncate">{c.name}</span>
                  </label>
                ))}
              </div>
            )}
            {errors.organizationIds && <p className="text-xs text-red-400">{errors.organizationIds}</p>}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Start" error={errors.startsAt} hint="Empty = straight away">
                <Input type="datetime-local" value={form.startsAt} onChange={(e) => setStart(e.target.value)} />
              </Field>
              <Field label="Number of days" hint="1 = the start day only">
                <Input type="number" min={1} max={MAX_DAYS} value={days ?? ''} placeholder="No limit" onChange={(e) => setDays(e.target.value)} />
              </Field>
              <Field label="End" error={errors.endsAt} hint="Empty = until you stop it">
                <Input type="datetime-local" value={form.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Choice
                label="How often"
                value={form.frequency}
                options={[{ value: 'once', label: 'Once for each person' }, { value: 'every_login', label: 'Every day, after sign-in' }]}
                onChange={(v) => set({ frequency: v as PopupForm['frequency'] })}
              />
              {form.frequency === 'every_login' && (
                <Field label="Times per day" error={errors.timesPerDay} hint="The most one person sees it in a day. Empty = every sign-in.">
                  <Input type="number" min={1} max={MAX_TIMES} value={form.timesPerDay ?? ''} placeholder="No limit" onChange={(e) => set({ timesPerDay: readTimes(e.target.value) })} />
                </Field>
              )}
            </div>
            {editing && <Switch checked={form.showAgain} onChange={(showAgain) => set({ showAgain })} label="Show it again to everyone" description="Also to people who already closed it." />}
          </div>
        </Card>

        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="secondary" onClick={() => void save(false)} loading={saving === 'draft'} disabled={Boolean(saving) || waitingForImage}>
            {editing?.isActive ? 'Save and stop showing' : 'Save as draft'}
          </Button>
          <Button icon={<Send className="h-4 w-4" />} onClick={() => void save(true)} loading={saving === 'send'} disabled={Boolean(saving) || waitingForImage}>
            {editing?.isActive ? 'Save changes' : 'Send to clients'}
          </Button>
        </div>
      </div>

      <Card
        title="Preview"
        className="overflow-hidden xl:sticky xl:top-20"
        actions={
          <Button size="sm" variant="secondary" icon={<Play className="h-3.5 w-3.5" />} onClick={() => setPlaying(true)}>
            Play full screen
          </Button>
        }
      >
        <PopupPoster popup={form} image={image} preview />
      </Card>
      {playing && <PopupDialog popup={form} image={image} onClose={() => setPlaying(false)} />}
    </div>
  );
}
