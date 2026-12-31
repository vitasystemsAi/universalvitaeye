import type { ReactNode } from 'react';
import { LegalLinks } from '@/components/LegalLinks';
import { Logo } from '@/components/Logo';
import { BUSINESS, POLICY_UPDATED } from '@/lib/business';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      <Logo className="h-auto w-44" />
      <article className="mt-8 space-y-4 text-sm leading-relaxed text-ink-200 [&_a]:text-brand-300 [&_a]:underline [&_h1]:text-2xl [&_h1]:font-semibold [&_h1]:text-ink-100 [&_h2]:pt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-ink-100 [&_li]:mt-1 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
        <section id="contact" className="space-y-2">
          <h2>Contact and complaints</h2>
          <p>
            VITA EYE is provided by {BUSINESS.name}.{BUSINESS.address && ` Address: ${BUSINESS.address}.`}
          </p>
          <p>
            {BUSINESS.grievanceOfficer ? `Grievance officer: ${BUSINESS.grievanceOfficer}. ` : 'For a privacy question or complaint, write to us. '}
            Email <a href={`mailto:${BUSINESS.email}`}>{BUSINESS.email}</a>
            {BUSINESS.phone && <> or call <a href={`tel:${BUSINESS.phone.replace(/[^\d+]/g, '')}`}>{BUSINESS.phone}</a></>}. We reply within 90 days at the latest.
          </p>
          <p>If you are not satisfied with the reply, you can complain to the Data Protection Board of India.</p>
        </section>
      </article>
      <footer className="mt-10 border-t border-ink-700 pt-4">
        <LegalLinks />
        <p className="mt-1 text-xs text-ink-300">Last updated {POLICY_UPDATED}</p>
      </footer>
    </main>
  );
}
