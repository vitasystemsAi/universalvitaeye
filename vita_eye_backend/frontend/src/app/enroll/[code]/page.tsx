'use client';

import { CheckCircle2, ScanFace } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LegalLinks } from '@/components/LegalLinks';
import { Logo } from '@/components/Logo';
import { FaceCapture, angleNames, applyEnrollResults, enrollSession, isUsablePhoto, missingAngles, type CapturedImage } from '@/components/persons/FaceCapture';
import { Button, Field, Input } from '@/components/ui/primitives';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { EnrollImageResult } from '@/lib/types';

type HostelInfo = { hostelName: string; linkCode: string; retention: { evidenceDays: number; eventDays: number } };
type TenantInfo = {
  hostelName: string;
  name: string;
  personType: 'resident' | 'staff';
  role: string | null;
  roomNumber: string;
  mobile: string;
  alreadyEnrolled: boolean;
  /** Null when Vita Stay has no date of birth. */
  isMinor: boolean | null;
  /** Proof that the mobile was verified. Kept only in this page's memory. */
  token: string;
};

type Step = 'mobile' | 'code' | 'confirm' | 'minor' | 'consent' | 'capture' | 'done' | 'already' | 'requested';

export default function PublicEnrollPage() {
  const params = useParams<{ code: string }>();
  const code = String(params.code || '');
  const [hostel, setHostel] = useState<HostelInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('mobile');
  const [mobile, setMobile] = useState('');
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [otp, setOtp] = useState('');
  const [consent, setConsent] = useState(false);
  const [adult, setAdult] = useState(false);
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

  function startOver(message: string | null = null) {
    images.forEach((img) => URL.revokeObjectURL(img.url));
    setImages([]);
    setTenant(null);
    setOtp('');
    setConsent(false);
    setAdult(false);
    setStep('mobile');
    setError(message);
  }

  /** The verification lasts 30 minutes. After that the person starts again from their mobile. */
  function fail(err: unknown) {
    if (err instanceof ApiError && err.code === 'ENROLL_SESSION_EXPIRED') startOver(err.message);
    else setError(errorMessage(err));
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    const digits = mobile.replace(/\D/g, '').slice(-10);
    if (!/^\d{10}$/.test(digits)) {
      setError('Enter the 10-digit mobile registered at the hostel.');
      return;
    }
    setBusy(true);
    try {
      await api.post(`/public/enroll/${code}/otp`, { mobile: digits }, { headers: { 'X-Enroll-Session': enrollSession() } });
      setMobile(digits);
      setOtp('');
      setStep('code');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(otp)) {
      setError('Enter the 6-digit code.');
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post<TenantInfo>(`/public/enroll/${code}/verify`, { mobile, otp }, {
        headers: { 'X-Enroll-Session': enrollSession() },
      });
      setTenant(data);
      setStep(data.alreadyEnrolled ? 'already' : data.isMinor ? 'minor' : 'confirm');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function askDeletion() {
    if (!tenant) return;
    setBusy(true);
    setError(null);
    try {
      await api.post(`/public/enroll/${code}/deletion-request`, { token: tenant.token }, { headers: { 'X-Enroll-Session': enrollSession() } });
      setStep('requested');
    } catch (err) {
      fail(err);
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
    if (!adult) {
      setError('Confirm that you are 18 or older. If you are not, go to the hostel office with a parent or guardian.');
      return;
    }
    setBusy(true);
    setError(null);
    const submitted = usable;
    try {
      const form = new FormData();
      form.append('token', tenant.token);
      form.append('consentConfirmed', 'true');
      form.append('adultConfirmed', 'true');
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
      fail(err);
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
            {hostel ? `${hostel.hostelName}. Verify the mobile registered at the hostel, then add or delete your face.` : 'Open the hostel enrollment link to register your face.'}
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
            <form onSubmit={sendCode} className="space-y-4" noValidate>
              <Field label="Mobile number" hint="Tenants and staff: use the same mobile given at the hostel. We will send it a code." htmlFor="enroll-mobile">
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
                Send code
              </Button>
            </form>
          )}

          {hostel && step === 'code' && (
            <form onSubmit={verifyCode} className="space-y-4" noValidate>
              <p className="text-sm text-ink-300" role="status">
                If {mobile} is registered at {hostel.hostelName}, a 6-digit code is on its way. It works for 10 minutes.
              </p>
              <Field label="6-digit code" htmlFor="enroll-otp">
                <Input
                  id="enroll-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  autoFocus
                  className="text-center font-mono text-lg tracking-[0.4em]"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                />
              </Field>
              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" loading={busy}>
                Verify
              </Button>
              <div className="flex flex-wrap justify-between gap-2">
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => void sendCode()}>Send a new code</Button>
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => startOver()}>Use a different mobile</Button>
              </div>
            </form>
          )}

          {hostel && step === 'minor' && tenant && (
            <div className="space-y-3 text-sm text-ink-200">
              <h2 className="text-lg font-semibold text-ink-100">A parent or guardian must give consent</h2>
              <p>{tenant.name}, the hostel&apos;s records show you are under 18, so you cannot register your face here. Nothing was stored.</p>
              <p>Go to the hostel office with a parent or guardian, or ask the office for another way to enter.</p>
            </div>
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
                <Button className="sm:flex-1" icon={<ScanFace className="h-4 w-4" />} onClick={() => { setError(null); setStep('consent'); }}>
                  Yes, this is me
                </Button>
                <Button
                  variant="secondary"
                  className="sm:flex-1"
                  onClick={() => startOver()}
                >
                  Use a different mobile
                </Button>
              </div>
            </div>
          )}

          {/* The camera sends frames for checking as soon as it starts, so consent comes before it. */}
          {hostel && step === 'consent' && tenant && (
            <div className="space-y-5">
              <section aria-labelledby="face-notice" className="rounded-xl border border-ink-700 bg-ink-850 px-4 py-3 text-sm text-ink-200">
                <h2 id="face-notice" className="font-semibold text-ink-100">Before you agree</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li><strong>What is stored:</strong> up to five face photos and a face template made from them, both encrypted, with your name, mobile and {tenant.personType === 'staff' ? 'role' : 'room'}.</li>
                  <li><strong>Why:</strong> only to recognise you on {hostel.hostelName}&apos;s cameras.</li>
                  <li><strong>How long:</strong> your face is deleted automatically when you {tenant.personType === 'staff' ? 'leave the job' : 'move out'}. If you come back, you register again. Camera pictures are kept for {hostel.retention.evidenceDays} days and detection records for {hostel.retention.eventDays} days.</li>
                  <li><strong>Your choice:</strong> you can refuse and ask the office for another way to enter. To withdraw later, open this same link and ask for deletion.</li>
                </ul>
                <LegalLinks newTab className="mt-3" />
              </section>
              <label className="flex items-start gap-3 text-sm text-ink-200">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-ink-500 bg-ink-800"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>I agree that {hostel.hostelName} may store my face photos and face template and use them to recognise me on its cameras.</span>
              </label>
              <label className="flex items-start gap-3 text-sm text-ink-200">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-ink-500 bg-ink-800"
                  checked={adult}
                  onChange={(e) => setAdult(e.target.checked)}
                />
                <span>I am 18 or older. If you are younger, a parent or guardian must give consent at the hostel office.</span>
              </label>
              <Button className="w-full" icon={<ScanFace className="h-4 w-4" />} disabled={!consent || !adult} onClick={() => setStep('capture')}>
                Agree and open the camera
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => startOver()}>
                I do not agree
              </Button>
            </div>
          )}

          {hostel && step === 'capture' && tenant && (
            <div className="space-y-5">
              <p className="text-sm text-ink-300">
                {tenant.name}, capture five angles: look straight, turn left, turn right, chin up, then chin down. Straight, left and right are required.
              </p>
              <FaceCapture images={images} onChange={setImages} posePath={`/public/enroll/${code}/pose-guide`} />
              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
                  {error}
                </p>
              )}
              <Button className="w-full" loading={busy} disabled={missing.length > 0 || !consent || !adult} onClick={() => void finish()}>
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
              <div className="border-t border-ink-700 pt-4">
                <p className="mb-3 text-sm text-ink-300">
                  You can withdraw your consent. The hostel will delete your face photos and template, and you will need another way to enter.
                </p>
                {error && (
                  <p className="mb-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
                    {error}
                  </p>
                )}
                <Button variant="danger" loading={busy} onClick={() => void askDeletion()}>
                  Ask to delete my face data
                </Button>
              </div>
            </div>
          )}

          {step === 'requested' && tenant && (
            <div className="space-y-3 text-center" role="status">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
              <h2 className="text-lg font-semibold text-ink-100">Deletion requested</h2>
              <p className="text-sm text-ink-300">
                {tenant.hostelName} has been told to delete your face data. Until they do, you can still be recognised. Ask the office for another way to enter.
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
        <LegalLinks newTab className="mt-6 text-center" />
      </div>
    </main>
  );
}
