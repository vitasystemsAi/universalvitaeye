import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy policy' };

export default function PrivacyPage() {
  return (
    <>
      <h1>VITA EYE privacy policy</h1>
      <p>
        VITA EYE recognises registered faces on a hostel&apos;s or organisation&apos;s own cameras, to help keep the premises secure. The hostel or organisation decides to use it and who is registered. We run the software for them.
      </p>

      <h2>What is collected</h2>
      <ul>
        <li><strong>Registered people:</strong> name, mobile number or ID, room or role, <strong>up to five face photos</strong>, and a face template (a set of numbers made from those photos).</li>
        <li><strong>Anyone in view of a camera:</strong> pictures and the time and place of a detection. This can include visitors who are not registered.</li>
        <li><strong>Staff who sign in:</strong> name, email, sign-in records and the actions they take.</li>
        <li><strong>Consent:</strong> when it was given, and which notice was shown.</li>
      </ul>

      <h2>Why it is used</h2>
      <p>Only for the security of that premises: to recognise registered people, alert staff to unrecognised people and review incidents. It is not sold, not used for advertising, and one hostel&apos;s faces are not matched against another&apos;s.</p>

      <h2>How long it is kept</h2>
      <ul>
        <li><strong>Camera pictures and detection records:</strong> for the periods the hostel sets. The standard is 30 days for pictures and 365 days for records. The enrollment page shows your hostel&apos;s own periods. Something under investigation can be kept longer.</li>
        <li><strong>Face photos and template:</strong> while you are registered. At a hostel that uses Vita Stay they are deleted automatically when you move out or leave the job, and if you come back you agree and register again. Elsewhere they are deleted when the organisation deletes your registration, which you can ask for.</li>
        <li><strong>Security audit log:</strong> two years as standard.</li>
      </ul>

      <h2>How it is protected</h2>
      <p>Face photos and templates are encrypted. Only authorised staff can open them, and access is limited by role.</p>

      <h2>Who else receives it</h2>
      <ul>
        <li><strong>Vita Stay:</strong> if your hostel uses it, your registration details and face template are shared with it so gate access matches your stay. It keeps the template encrypted.</li>
        <li><strong>Google Firebase Cloud Messaging:</strong> delivers alerts to staff phones. It receives a device token, the camera name and place, the time, a detection number and a link that needs sign-in. It does not receive names of residents, face photos or templates.</li>
        <li><strong>SMS and email providers:</strong> deliver your verification code and staff alerts.</li>
        <li><strong>Authorities:</strong> when the law requires it.</li>
      </ul>

      <h2 id="your-rights">Your choices and rights</h2>
      <ul>
        <li><strong>Refuse:</strong> giving your face is your choice. Ask the hostel office for another way to enter.</li>
        <li><strong>Withdraw consent or delete:</strong> open the enrollment link your hostel gave you, verify your mobile, and choose &quot;Ask to delete my face data&quot;. You can also ask the hostel office or email us.</li>
        <li><strong>See or correct:</strong> ask the hostel office or email us for a copy of your data or to correct it.</li>
      </ul>

      <h2>People under 18</h2>
      <p>Someone under 18 cannot register their own face. A parent or guardian must give consent at the hostel office first.</p>

      <h2>Cookies and storage</h2>
      <p>VITA EYE uses only what it needs: sign-in and security cookies, and settings such as alert sound kept in your browser. There are no advertising or tracking cookies.</p>
    </>
  );
}
