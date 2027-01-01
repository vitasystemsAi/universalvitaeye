'use client';

import { CheckCircle2, ScanFace } from 'lucide-react';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LegalLinks } from '@/components/LegalLinks';
import { Logo } from '@/components/Logo';
import { FaceCapture, angleNames, applyEnrollResults, enrollSession, isUsablePhoto, missingAngles, type CapturedImage } from '@/components/persons/FaceCapture';
import { Button } from '@/components/ui/primitives';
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
  /** Proof that the link was accepted. Kept only in this page's memory. */
  token: string;
};

type Step = 'opening' | 'closed' | 'minor' | 'consent' | 'capture' | 'done' | 'already' | 'requested' | 'declined';

async function openInvite(code: string, invite: string): Promise<TenantInfo> {
  const { data } = await api.post<TenantInfo>(`/public/enroll/${code}/invite`, { invite }, { headers: { 'X-Enroll-Session': enrollSession() } });
  return data;
}

export default function PublicEnrollPage() {
  const params = useParams<{ code: string }>();
  const code = String(params.code || '');
  const [hostel, setHostel] = useState<HostelInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState<Step>('opening');
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [images, setImages] = useState<CapturedImage[]>([]);
  const [consent, setConsent] = useState(false);
  const [adult, setAdult] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [invite, setInvite] = useState('');
  const [saved, setSaved] = useState(0);
  const usable = images.filter(isUsablePhoto);
  const missing = missingAngles(images);

  // A retake answers the last error, so it should not stay on screen.
  useEffect(() => {
    setError(null);
  }, [images.length]);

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

  // Each person has their own link. It sits after the # so it stays out of server logs.
  useEffect(() => {
    if (!hostel) return undefined;
    const given = new URLSearchParams(window.location.hash.slice(1)).get('invite');
    if (!given) {
      setStep('closed');
      return undefined;
    }
    let cancelled = false;
    setInvite(given);
    openInvite(code, given)
      .then((data) => {
        if (cancelled) return;
        setTenant(data);
        setStep(data.alreadyEnrolled ? 'already' : data.isMinor ? 'minor' : 'consent');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setStep('closed');
      });
    return () => {
      cancelled = true;
    };
  }, [hostel, code]);

  /** A session lasts 30 minutes. While the link still works it is renewed here, and the photos are kept. */
  async function fail(err: unknown) {
    if (!(err instanceof ApiError) || err.code !== 'ENROLL_SESSION_EXPIRED') {
      setError(errorMessage(err));
      return;
    }
    try {
      setTenant(await openInvite(code, invite));
      setError('This page was open for a while. Please press the button again.');
    } catch (again) {
      setError(errorMessage(again));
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
      await fail(err);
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
      await fail(err);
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
            {hostel ? `${hostel.hostelName}. Add or delete your face.` : 'Open your enrollment link to register your face.'}
          </p>
        </div>

        <section className="rounded-2xl border border-ink-700 bg-ink-900/90 p-5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8)] sm:p-8">
          {loadError && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200" role="alert">
              {loadError}
            </p>
          )}

          {!loadError && !hostel && <p className="text-sm text-ink-300">Checking this enrollment link…</p>}

          {hostel && step === 'opening' && <p className="text-sm text-ink-300" role="status">Opening your enrollment…</p>}

          {hostel && step === 'closed' && (
            <div className="space-y-2 text-center" role="alert">
              <h2 className="text-lg font-semibold text-ink-100">{error ? 'This link cannot be opened' : 'You need your own QR'}</h2>
              <p className="text-sm text-ink-300">{error || `Ask the ${hostel.hostelName} office to show your personal face enrollment QR, then scan it with your phone.`}</p>
            </div>
          )}

          {hostel && step === 'declined' && (
            <div className="space-y-2 text-center" role="status">
              <h2 className="text-lg font-semibold text-ink-100">Nothing was stored</h2>
              <p className="text-sm text-ink-300">Ask the hostel office for another way to enter. You can open your link again if you change your mind.</p>
            </div>
          )}

          {hostel && step === 'minor' && tenant && (
            <div className="space-y-3 text-sm text-ink-200">
              <h2 className="text-lg font-semibold text-ink-100">A parent or guardian must give consent</h2>
              <p>{tenant.name}, the hostel&apos;s records show you are under 18, so you cannot register your face here. Nothing was stored.</p>
              <p>Go to the hostel office with a parent or guardian, or ask the office for another way to enter.</p>
            </div>
          )}

          {/* The camera sends frames for checking as soon as it starts, so consent comes before it. */}
          {hostel && step === 'consent' && tenant && (
            <div className="space-y-5">
              <p className="text-sm text-ink-300">
                Registering <strong className="text-ink-100">{tenant.name}</strong>, {tenant.personType === 'staff' ? tenant.role || 'Staff' : `room ${tenant.roomNumber}`}, {tenant.mobile}. If this is not you, do not continue.
              </p>
              <section aria-labelledby="face-notice" className="rounded-xl border border-ink-700 bg-ink-850 px-4 py-3 text-sm text-ink-200">
                <h2 id="face-notice" className="font-semibold text-ink-100">Before you agree</h2>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li><strong>What is stored:</strong> up to five face photos and a face template made from them, both encrypted, with your name, mobile and {tenant.personType === 'staff' ? 'role' : 'room'}.</li>
                  <li><strong>Why:</strong> only to recognise you on {hostel.hostelName}&apos;s cameras.</li>
                  <li><strong>How long:</strong> your face is deleted automatically when you {tenant.personType === 'staff' ? 'leave the job' : 'move out'}. If you come back, you register again. Camera pictures are kept for {hostel.retention.evidenceDays} days and detection records for {hostel.retention.eventDays} days.</li>
                  <li><strong>Your choice:</strong> you can refuse and ask the office for another way to enter. To withdraw later, ask the hostel office, or ask them for a new link and choose deletion there.</li>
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
              <Button variant="ghost" className="w-full" onClick={() => setStep('declined')}>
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
