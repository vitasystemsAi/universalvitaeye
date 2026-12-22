/**
 * Fail closed: guests do not get KYC or unpublished listing files by guessing URLs.
 */
const { error } = require('../utils/response');
const {
  uploadPathname,
  isPrivateUploadPath,
  isListingUploadPath,
  hasValidSignature,
  optionalUser,
  canReadPrivateFile,
  canReadListingFile,
} = require('../services/uploadAccess');

const notFound = (res) => {
  res.set('Cache-Control', 'private, no-store');
  return error(res, 'Not found', 404);
};

const gateUploads = async (req, res, next) => {
  try {
    const publicPath = uploadPathname(req);
    if (!isPrivateUploadPath(publicPath) && !isListingUploadPath(publicPath)) {
      return next();
    }

    if (isPrivateUploadPath(publicPath)) {
      const allowed = hasValidSignature(req, publicPath)
        || await canReadPrivateFile(await optionalUser(req), publicPath);
      if (!allowed) return notFound(res);
      res.set('Cache-Control', 'private, no-store');
      // BIC-041 — decrypt at-rest KYC blobs instead of serving ciphertext.
      if (String(publicPath).includes('/uploads/tenants/') && String(publicPath).endsWith('.enc')) {
        try {
          const { readDecrypted } = require('../services/kycAtRest');
          const buf = readDecrypted(publicPath);
          const mime = req.query?.mime || 'application/octet-stream';
          res.type(mime);
          return res.send(buf);
        } catch {
          return notFound(res);
        }
      }
      return next();
    }

    const user = await optionalUser(req);
    if (await canReadListingFile(user, publicPath)) return next();
    return notFound(res);
  } catch (err) {
    next(err);
  }
};

module.exports = { gateUploads };
