/**
 * Who runs VITA EYE, for the privacy policy and terms. The address and grievance officer are shown
 * only once they are set in the environment, so the page never shows a made-up detail.
 */
export const BUSINESS = {
  name: process.env.NEXT_PUBLIC_BUSINESS_NAME || 'Vita Systems Pvt Ltd',
  email: process.env.NEXT_PUBLIC_BUSINESS_EMAIL || 'support@vitastay.com',
  address: process.env.NEXT_PUBLIC_BUSINESS_ADDRESS || '',
  phone: process.env.NEXT_PUBLIC_BUSINESS_PHONE || '',
  grievanceOfficer: process.env.NEXT_PUBLIC_GRIEVANCE_OFFICER || '',
};

export const POLICY_UPDATED = '31 December 2026';
