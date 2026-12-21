/**
 * Transactional SMS delivery via Brevo (POST https://api.brevo.com/v3/transactionalSMS/sms).
 * Uses Node's built-in fetch (no extra SDK required) and never throws into HTTP handlers.
 */
const logger = require('../config/logger');

const BREVO_SMS_URL = 'https://api.brevo.com/v3/transactionalSMS/sms';

const getApiKey = () => String(process.env.BREVO_API_KEY || '').trim();
const getSender = () => String(process.env.BREVO_SMS_SENDER || 'VitaStay').replace(/[^A-Za-z0-9]/g, '').slice(0, 11) || 'VitaStay';

const formatRecipient = (raw) => {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  // Default 10-digit numbers to India (+91)
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return `+${digits}`;
};

const isConfigured = () => Boolean(getApiKey());

const sendSms = async ({ to, text }) => {
  const recipient = formatRecipient(to);
  const content = String(text || '').trim();
  const apiKey = getApiKey();

  if (!recipient || !content) {
    logger.warn('SMS skipped: missing recipient or message content');
    return { success: false, skipped: true, reason: 'missing_fields' };
  }

  if (!apiKey) {
    logger.info(`SMS skipped (BREVO_API_KEY not set): ${content.slice(0, 80)}`);
    return { success: false, skipped: true, reason: 'not_configured' };
  }

  try {
    const response = await fetch(BREVO_SMS_URL, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: getSender(),
        recipient,
        content,
        type: 'transactional',
      }),
      signal: AbortSignal.timeout(8000),
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      logger.warn(`Brevo SMS failed (${response.status}) to ${recipient}: ${body.message || response.statusText}`);
      return { success: false, status: response.status, reason: body.message || response.statusText };
    }

    return { success: true, messageId: body.messageId || body.reference || null };
  } catch (err) {
    logger.error(`Brevo SMS error to ${recipient}: ${err.message}`);
    return { success: false, reason: err.message };
  }
};

module.exports = { sendSms, isConfigured, formatRecipient };
