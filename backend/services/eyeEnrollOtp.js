/**
 * Delivers the face-registration code that Vita Eye made. It goes only to the mobile and email
 * already on this PG's own records, never to contact details sent in the request.
 */
const logger = require('../config/logger');
const { sendSms } = require('./smsService');
const { sendEmail, esc } = require('./emailService');

const deliverEnrollOtp = async ({ hostelName, mobile, email, otp }) => {
  const text = `Vita Eye code ${otp} to manage your face registration at ${hostelName}. Expires in 10 minutes. Do not share it.`;
  const sms = await sendSms({ to: mobile, text });
  let mail = null;
  if (email) {
    try {
      mail = await sendEmail({
        to: email,
        subject: 'Your Vita Eye face registration code',
        html: `<p>${esc(text)}</p>`,
        text,
      });
    } catch (err) {
      logger.warn(`Vita Eye code email failed: ${err.message}`);
    }
  }
  return Boolean(sms?.success || mail?.success);
};

module.exports = { deliverEnrollOtp };
