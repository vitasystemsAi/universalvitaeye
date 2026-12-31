import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = { title: 'Terms of service' };

export default function TermsPage() {
  return (
    <>
      <h1>VITA EYE terms of service</h1>
      <p>These terms apply to hostels and organisations that use VITA EYE, their staff, and people who register their face with them.</p>

      <h2>What VITA EYE does</h2>
      <p>It compares faces seen by the premises&apos; cameras with registered faces and alerts staff. <strong>Recognition can be wrong.</strong> An alert or a match is a prompt for a person to check. It must not be the only reason to refuse entry, accuse or penalise anyone.</p>

      <h2>If your hostel or organisation uses VITA EYE</h2>
      <ul>
        <li>Tell people about the cameras and face recognition, with a clear notice at the premises.</li>
        <li>Register a face only with that person&apos;s consent or another lawful basis, and keep the record.</li>
        <li>For anyone under 18, get a parent or guardian&apos;s consent first.</li>
        <li>Offer another way to enter to anyone who refuses.</li>
        <li>Act on requests to correct or delete data without delay.</li>
        <li>Do not place cameras in bathrooms, bedrooms or other private areas.</li>
        <li>Keep sign-in details private and give staff only the access they need.</li>
      </ul>

      <h2>If you register your face</h2>
      <ul>
        <li>Use your own mobile number and your own face.</li>
        <li>You can withdraw at any time. See <Link href="/privacy#your-rights">your choices and rights</Link>.</li>
      </ul>

      <h2>Not allowed</h2>
      <p>Do not use VITA EYE to follow or harass people, to sort them by religion, caste, health or similar traits, or for anything other than the security of the premises.</p>

      <h2>Availability and suspension</h2>
      <p>The service depends on cameras, power and internet at the premises, so it is not a replacement for guards, locks or emergency services. We may suspend an account that breaks these terms or the law.</p>

      <h2>Changes and law</h2>
      <p>We will update this page when these terms change. The laws of India apply.</p>
    </>
  );
}
