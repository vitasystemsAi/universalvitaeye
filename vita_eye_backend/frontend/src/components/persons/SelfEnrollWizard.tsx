'use client';

import { CheckCircle2, ScanFace, ShieldCheck } from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { FaceCapture, type CapturedImage } from '@/components/persons/FaceCapture';
import { Button, Field, Input } from '@/components/ui/primitives';
import { useToast } from '@/components/ui/toast';
import { api, ApiError, errorMessage } from '@/lib/api';

type Step = 'mobile' | 'confirm' | 'faces' | 'done' | 'already';

interface HostelInfo {
  code: string;
  hostelName: string;
  organizationName: string;
  consentFormVersion: string;
}

interface TenantCard {
  name: string;
  roomNumber: string;
  mobile: string;
}

interface EnrollResultRow {
  index: number;
  accepted: boolean;
  message?: string;
  reasons?: string[];
}

const STEPS = ['Mobile', 'Confirm', 'Faces & consent', 'Done'] as const;

function StepRail({ step }: { step: Step }) {
  const index = step === 'mobile' ? 0 : step === 'confirm' ? 1 : step === 'faces' ? 2 : 3;
  return (
    <ol className="mb-5 flex flex-wrap gap-2">
      {STEPS.map((label, i) => (
        <li
          key={label}
          className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${
            i === index
              ? 'bg-brand-600/15 text-brand-300 ring-brand-500/40'
              : i < index
                ? 'text-emerald-300 ring-emerald-500/30'
                : 'text-ink-400 ring-ink-600'
          }`}
        >
          {i + 1}. {label}
        </li>
      ))}
    </ol>
  );
}

function Shell({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-cyan-400/15 bg-[linear-gradient(160deg,#0f1a30_0%,#0a1222_45%,#070c17_100%)] shadow-[0_24px_60px_-20px_rgba(0,0,0,0.75)]">
      <div className="h-1 bg-gradient-to-r from-transparent via-cyan-400/80 to-transparent" />
      <div className="border-b border-white/5 px-5 py-4 sm:px-6">
        <h1 className="text-lg font-semibold text-ink-50">{title}</h1>
        {description ? <p className="mt-1 text-sm text-ink-400">{description}</p> : null}
      </div>
      <div className="px-5 py-5 sm:px-6 sm:py-6">{children}</div>
    </div>
  );
}

export function SelfEnrollWizard({ hostel }: { hostel: HostelInfo }) {
  const notify = useToast();
  const [step, setStep] = useState<Step>('mobile');
  const [mobile, setMobile] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [tenant, setTenant] = useState<TenantCard | null>(null);
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [consent, setConsent] = useState({
    identityConfirmed: false,
    biometricConsent: false,
    purposeConsent: false,
    privacyAcknowledged: false,
  });
  const [results, setResults] = useState<EnrollResultRow[] | null>(null);

  const poseGuidePath = useMemo(
    () => (sessionToken ? `/public/enroll/session/${sessionToken}/pose-guide` : '/persons/pose-guide'),
    [sessionToken],
  );

  const digits = mobile.replace(/\D/g, '').slice(-10);

  async function lookup(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { data } = await api.post<{
        status: 'ready' | 'already_enrolled';
        sessionToken?: string;
        tenant: TenantCard;
        enrolledAt?: string;
      }>(`/public/enroll/${hostel.code}/lookup`, { mobile: digits });
      setTenant(data.tenant);
      if (data.status === 'already_enrolled') {
        setStep('already');
        return;
      }
      setSessionToken(data.sessionToken || null);
      setStep('confirm');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmIdentity() {
    if (!sessionToken) return;
    setError(null);
    setBusy(true);
    try {
      await api.post(`/public/enroll/session/${sessionToken}/confirm`, { confirmedName: true });
      setStep('faces');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitEnrollment(event: FormEvent) {
    event.preventDefault();
    if (!sessionToken || !tenant) return;
    setError(null);
    if (images.length < 5) {
      setError('Capture all five face angles before continuing.');
      return;
    }
    if (images.some((img) => img.quality?.warnings.length)) {
      setError('Replace every photo that has a warning before finishing.');
      return;
    }
    if (!consent.identityConfirmed || !consent.biometricConsent || !consent.purposeConsent || !consent.privacyAcknowledged) {
      setError('Tick every consent checkbox to finish.');
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      images.forEach((img, i) => form.append('images', img.file, img.file.name || `face-${i}.jpg`));
      form.append('identityConfirmed', 'true');
      form.append('biometricConsent', 'true');
      form.append('purposeConsent', 'true');
      form.append('privacyAcknowledged', 'true');
      const { data } = await api.post<{
        status: 'completed';
        results: EnrollResultRow[];
        tenant: TenantCard;
      }>(`/public/enroll/session/${sessionToken}/enroll`, form);
      setResults(data.results);
      images.forEach((img) => URL.revokeObjectURL(img.url));
      setImages([]);
      setStep('done');
      notify('success', 'Enrollment complete', `${tenant.name} is registered for Vita Eye.`);
    } catch (err) {
      if (err instanceof ApiError) {
        const details = err.details as { results?: EnrollResultRow[] } | undefined;
        if (details?.results) setResults(details.results);
        setError(err.message);
      } else setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'already' && tenant) {
    return (
      <Shell title="Already enrolled" description={hostel.hostelName}>
        <StepRail step="done" />
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
          <p className="text-lg font-semibold text-ink-50">{tenant.name}</p>
          <p className="text-sm text-ink-300">
            Room {tenant.roomNumber || '—'} · {tenant.mobile}
          </p>
          <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-100">
            Your face is already enrolled for Vita Eye at this hostel. You can close this page.
          </p>
        </div>
      </Shell>
    );
  }

  if (step === 'done' && tenant) {
    const accepted = results?.filter((r) => r.accepted).length ?? 0;
    return (
      <Shell title="Enrollment complete" description={hostel.hostelName}>
        <StepRail step="done" />
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
          <p className="text-lg font-semibold text-ink-50">{tenant.name}</p>
          <p className="text-sm text-ink-300">
            {accepted} face template{accepted === 1 ? '' : 's'} stored · Room {tenant.roomNumber || '—'}
          </p>
          <p className="text-sm text-ink-400">
            Gate cameras at {hostel.hostelName} will recognise you. You can close this page now.
          </p>
        </div>
      </Shell>
    );
  }

  if (step === 'confirm' && tenant) {
    return (
      <Shell title="Confirm it is you" description={hostel.hostelName}>
        <StepRail step="confirm" />
        <div className="space-y-4">
          <div className="rounded-xl border border-ink-700 bg-ink-850/60 p-4">
            <p className="text-lg font-semibold text-ink-50">{tenant.name}</p>
            <p className="mt-1 text-sm text-ink-300">Room {tenant.roomNumber || '—'} · {tenant.mobile}</p>
          </div>
          {error ? <p className="text-sm text-red-400">{error}</p> : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button className="flex-1" loading={busy} onClick={() => void confirmIdentity()}>
              Yes, enroll my face
            </Button>
            <Button
              className="flex-1"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setStep('mobile');
                setSessionToken(null);
                setTenant(null);
                setError(null);
              }}
            >
              Not me
            </Button>
          </div>
        </div>
      </Shell>
    );
  }

  if (step === 'faces' && tenant && sessionToken) {
    return (
      <Shell title="Capture your face" description={`${tenant.name} · ${hostel.hostelName}`}>
        <StepRail step="faces" />
        <form onSubmit={(e) => void submitEnrollment(e)} className="space-y-5">
          <div className="rounded-lg border border-ink-700 bg-ink-850/50 px-3 py-2 text-sm text-ink-200">
            <p className="flex items-center gap-2 font-medium text-ink-50">
              <ScanFace className="h-4 w-4 text-brand-400" /> All five angles
            </p>
            <p className="mt-1 text-xs text-ink-400">
              Straight, left, right, up, and down. Use even light. Only you should be in the frame.
            </p>
          </div>
          <FaceCapture images={images} onChange={setImages} poseGuidePath={poseGuidePath} />

          <div className="rounded-xl border border-ink-700 bg-ink-850/60 p-4">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink-100">
              <ShieldCheck className="h-4 w-4 text-brand-400" /> Consent
            </div>
            <div className="space-y-3 text-sm text-ink-200">
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={consent.identityConfirmed}
                  onChange={(e) => setConsent((c) => ({ ...c, identityConfirmed: e.target.checked }))}
                />
                <span>I confirm I am {tenant.name}, a resident of room {tenant.roomNumber || '—'} at {hostel.hostelName}.</span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={consent.biometricConsent}
                  onChange={(e) => setConsent((c) => ({ ...c, biometricConsent: e.target.checked }))}
                />
                <span>I consent to capture and store my facial biometrics for Vita Eye recognition at this hostel.</span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={consent.purposeConsent}
                  onChange={(e) => setConsent((c) => ({ ...c, purposeConsent: e.target.checked }))}
                />
                <span>I understand my face templates are used only for premises security recognition at this hostel and are not sold.</span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={consent.privacyAcknowledged}
                  onChange={(e) => setConsent((c) => ({ ...c, privacyAcknowledged: e.target.checked }))}
                />
                <span>I have read and agree to the Vita Eye biometric privacy notice ({hostel.consentFormVersion}).</span>
              </label>
            </div>
          </div>

          {error ? <p className="text-sm text-red-400">{error}</p> : null}
          {results?.some((r) => !r.accepted) ? (
            <ul className="space-y-1 text-xs text-amber-200">
              {results.filter((r) => !r.accepted).map((r) => (
                <li key={r.index}>Photo {r.index + 1}: {r.message || r.reasons?.join(', ') || 'Rejected'}</li>
              ))}
            </ul>
          ) : null}

          <Button type="submit" className="w-full" loading={busy} disabled={images.length < 5}>
            Finish enrollment
          </Button>
        </form>
      </Shell>
    );
  }

  return (
    <Shell title="Enroll for Vita Eye" description={`Scan for ${hostel.hostelName}`}>
      <StepRail step="mobile" />
      <form onSubmit={(e) => void lookup(e)} className="space-y-4">
        <p className="text-sm text-ink-300">
          Enter the mobile number registered for your stay. We will look you up in this hostel only.
        </p>
        <Field label="Mobile number">
          <Input
            inputMode="numeric"
            autoComplete="tel"
            placeholder="10-digit mobile"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            maxLength={15}
          />
        </Field>
        {error ? <p className="text-sm text-red-400">{error}</p> : null}
        <Button type="submit" className="w-full" loading={busy} disabled={digits.length !== 10}>
          Continue
        </Button>
      </form>
    </Shell>
  );
}
