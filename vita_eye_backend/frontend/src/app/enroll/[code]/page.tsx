'use client';

import { CheckCircle2, ScanFace } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Logo } from '@/components/Logo';
import { FaceCapture, angleNames, applyEnrollResults, enrollSession, isUsablePhoto, missingAngles, type CapturedImage } from '@/components/persons/FaceCapture';
import { Button, Field, Input } from '@/components/ui/primitives';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { EnrollImageResult } from '@/lib/types';

type HostelInfo = { hostelName: string; linkCode: string };
type TenantInfo = {
  hostelName: string;
  name: string;
  personType: 'resident' | 'staff';
  role: string | null;
  roomNumber: string;
  mobile: string;
  alreadyEnrolled: boolean;
};

type Step = 'mobile' | 'confirm' | 'capture' | 'done' | 'already';

export default function PublicEnrollPage() {
  const params = useParams<{ code: string }>();
  const code = String(params.code || '');
  const [hostel, setHostel] = useState<HostelInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('mobile');
  const [mobile, setMobile] = useState('');
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [saved, setSaved] = useState(0);
  const usable = images.filter(isUsablePhoto);
  const missing = missingAngles(images);

  // A retake answers the last error, so it should not stay on screen.
  useEffect(() => {
    setError(null);
  }, [images.length]);

  // The Staff page in Vita Stay opens this link with the person's mobile. It sits after the # so it stays out of server logs.
  useEffect(() => {
    const given = new URLSearchParams(window.location.hash.slice(1)).get('mobile')?.replace(/\D/g, '').slice(-10);
    if (given && /^\d{10}$/.test(given)) setMobile(given);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!/^\d{12}$/.test(code)) {
      setLoadError('This enrollment link is not active.');
      return;
    }
    api
      .get<HostelInfo>(`/public/enroll/${code}`)
      .then(({ data }) => {
        if (!cancelled) setHostel(data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(errorMessage(err) || 'This enrollment link is not active.');
      });
    return () => {
      cancelled = true;
    };
  }, [code]);

  async function lookupMobile(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const digits = mobile.replace(/\D/g, '').slice(-10);
    if (!/^\d{10}$/.test(digits)) {
      setError('Enter the 10-digit mobile registered at the hostel.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post<TenantInfo>(`/public/enroll/${code}/lookup`, { mobile: digits }, {
        headers: { 'X-Enroll-Session': enrollSession() },
      });
      setTenant(data);
      setMobile(digits);
      setStep(data.alreadyEnrolled ? 'already' : 'confirm');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    if (!tenant) return;
    if (missing.length) {
      setError(`Still required: ${angleNames(missing)}.`);
      return;
    }
    if (!consent) {
      setError('Tick the consent box to store your face for hostel access.');
      return;
    }
    setBusy(true);
    setError(null);
    const submitted = usable;
    try {
      const form = new FormData();
      form.append('mobile', tenant.mobile);
      form.append('consentConfirmed', 'true');
      form.append('poses', submitted.map((img) => img.pose ?? '').join(','));
      for (const img of submitted) form.append('images', img.file, img.file.name);
      const { data } = await api.post<{ accepted: number }>(`/public/enroll/${code}`, form, {
        headers: { 'X-Enroll-Session': enrollSession() },
      });
      setSaved(data.accepted);
      setStep('done');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_ENROLLED') {
        setStep('already');
        return;
      }
      if (err instanceof ApiError && (err.code === 'FACE_QUALITY_REJECTED' || err.code === 'INCONSISTENT_IDENTITY')) {
        const results = (err.details as { results?: EnrollImageResult[] } | undefined)?.results;
        if (results?.length) setImages((current) => applyEnrollResults(current, submitted.map((img) => img.id), results));
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden px-4 py-8 sm:py-12">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.18),transparent_60%)]" />
      <div className="relative mx-auto w-full max-w-3xl">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo className="h-auto w-48" />
          <h1 className="mt-5 text-xl font-semibold text-ink-100">Face enrollment</h1>
          <p className="mt-1 max-w-xl text-sm text-ink-300">
            {hostel ? `${hostel.hostelName}. Enter the mobile registered at the hostel, confirm your name, then capture your face from five angles.` : 'Open the hostel enrollment link to register your face.'}
          </p>
        </div>

        <section className="rounded-2xl border border-ink-700 bg-ink-900/90 p-5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)] sm:p-8">
          {loadError && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
              {loadError}
            </p>
          )}

          {!loadError && !hostel && <p className="text-sm text-ink-300">Checking this enrollment link…</p>}

          {hostel && step === 'mobile' && (
            <form onSubmit={lookupMobile} className="space-y-4" noValidate>
              <Field label="Mobile number" hint="Tenants and staff: use the same mobile given at the hostel." htmlFor="enroll-mobile">
                <Input
                  id="enroll-mobile"
                  inputMode="numeric"
                  autoComplete="tel"
                  placeholder="10-digit mobile"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                />
              </Field>
              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" loading={busy}>
                Continue
              </Button>
            </form>
          )}

          {hostel && step === 'confirm' && tenant && (
            <div className="space-y-4">
              <p className="text-sm text-ink-300">Confirm this is you before the camera opens.</p>
              <dl className="grid gap-3 rounded-xl border border-ink-700 bg-ink-850 px-4 py-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-ink-400">Name</dt>
                  <dd className="mt-0.5 font-medium text-ink-100">{tenant.name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-400">{tenant.personType === 'staff' ? 'Works as' : 'Room'}</dt>
                  <dd className="mt-0.5 font-medium text-ink-100">{tenant.personType === 'staff' ? tenant.role || 'Staff' : tenant.roomNumber}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-400">Mobile</dt>
                  <dd className="mt-0.5 font-medium text-ink-100">{tenant.mobile}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-400">Hostel</dt>
                  <dd className="mt-0.5 font-medium text-ink-100">{tenant.hostelName}</dd>
                </div>
              </dl>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Button className="sm:flex-1" icon={<ScanFace className="h-4 w-4" />} onClick={() => setStep('capture')}>
                  Yes, this is me
                </Button>
                <Button
                  variant="secondary"
                  className="sm:flex-1"
                  onClick={() => {
                    setTenant(null);
                    setStep('mobile');
                    setError(null);
                  }}
                >
                  Use a different mobile
                </Button>
              </div>
            </div>
          )}

          {hostel && step === 'capture' && tenant && (
            <div className="space-y-5">
              <p className="text-sm text-ink-300">
                {tenant.name}, capture five angles: look straight, turn left, turn right, chin up, then chin down. Straight, left and right are required.
              </p>
              <FaceCapture images={images} onChange={setImages} posePath={`/public/enroll/${code}/pose-guide`} />
              <label className="flex items-start gap-3 text-sm text-ink-200">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-ink-500 bg-ink-800"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>I consent to store my face templates so this hostel can recognise me at the gate.</span>
              </label>
              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
                  {error}
                </p>
              )}
              <Button className="w-full" loading={busy} disabled={missing.length > 0 || !consent} onClick={() => void finish()}>
                Finish enrollment
              </Button>
            </div>
          )}

          {step === 'already' && tenant && (
            <div className="space-y-3 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
              <h2 className="text-lg font-semibold text-ink-100">You are already enrolled</h2>
              <p className="text-sm text-ink-300">
                {tenant.name}, your face is already registered for {tenant.hostelName}. You do not need to capture again.
              </p>
            </div>
          )}

          {step === 'done' && tenant && (
            <div className="space-y-3 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
              <h2 className="text-lg font-semibold text-ink-100">Enrollment complete</h2>
              <p className="text-sm text-ink-300">
                {tenant.name}, {saved} face photos passed and are saved for {tenant.hostelName}. You can close this page.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
