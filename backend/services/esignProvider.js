/**
 * BIC-042 — Digio/Aadhaar eSign adapter. Uses mock when DIGIO_API_KEY is unset.
 */
const crypto = require('crypto');
const config = require('../config');

const providerName = () => (process.env.DIGIO_API_KEY ? 'digio' : 'mock');

const createEnvelope = async ({ agreement, signers, documentPath }) => {
  if (providerName() === 'digio') {
    // Live Digio/Leegality wiring lands when DIGIO_API_KEY + DIGIO_BASE_URL are set.
    // Until then the mock path below is used so confirm flows stay testable.
    const err = new Error('Digio live eSign is configured but the HTTP client is not enabled in this build');
    err.statusCode = 501;
    throw err;
  }

  const envelopeId = `mock_env_${crypto.randomBytes(8).toString('hex')}`;
  return {
    provider: 'mock',
    envelope_id: envelopeId,
    status: 'pending_sign',
    sign_url: `${config.appUrl}/account?agreement=${encodeURIComponent(agreement.code)}`,
    signers,
    document_path: documentPath,
  };
};

/** Mock auto-completes after create when MOCK_ESIGN_AUTO=1 (tests). */
const pollEnvelope = async (envelopeId) => {
  if (String(process.env.MOCK_ESIGN_AUTO || '') === '1' || process.env.NODE_ENV === 'test') {
    return { envelope_id: envelopeId, status: 'signed', signed_at: new Date().toISOString() };
  }
  return { envelope_id: envelopeId, status: 'pending_sign' };
};

module.exports = { providerName, createEnvelope, pollEnvelope };
