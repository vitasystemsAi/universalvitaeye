/**
 * BIC-041 — tenant KYC files encrypted at rest; ID numbers ciphered; signed access only.
 */
const fs = require('fs');
const path = require('path');
const { request, app, login, auth } = require('./helpers/http');
const { PASSWORD } = require('./helpers/fixtures');
const {
  encryptFileInPlace,
  readDecrypted,
  encryptIdNumber,
  isEncryptedBlob,
  absoluteFromPublic,
} = require('../services/kycAtRest');
const { signPrivateUrl } = require('../services/uploadAccess');

const fx = () => global.__erp;

describe('BIC-041 tenant KYC at rest', () => {
  let ownerToken;

  beforeAll(async () => {
    const { ensureTenantKycEncryptSchema } = require('../database/migrate-tenant-kyc-encrypt');
    await ensureTenantKycEncryptSchema(require('../models').sequelize, () => {});
    ownerToken = await login(fx().owner.email, PASSWORD);
  });

  test('encryptFileInPlace replaces plaintext with a ciphertext blob', () => {
    const dir = path.join(__dirname, '..', 'uploads', 'tenants');
    fs.mkdirSync(dir, { recursive: true });
    const name = `kyc041-${Date.now()}.jpg`;
    const abs = path.join(dir, name);
    fs.writeFileSync(abs, Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0x01, 0x02]));
    const publicPath = `/uploads/tenants/${name}`;
    const encPath = encryptFileInPlace(publicPath);
    expect(encPath).toMatch(/\.enc$/);
    const blob = fs.readFileSync(absoluteFromPublic(encPath));
    expect(isEncryptedBlob(blob)).toBe(true);
    expect(blob.includes(Buffer.from([0xff, 0xd8]))).toBe(false);
    const plain = readDecrypted(encPath);
    expect(plain[0]).toBe(0xff);
  });

  test('tenant get returns masked id and signed path, never plaintext Aadhaar', async () => {
    const { TenantDocument } = require('../models');
    const dir = path.join(__dirname, '..', 'uploads', 'tenants');
    fs.mkdirSync(dir, { recursive: true });
    const name = `doc041-${Date.now()}.jpg`;
    const abs = path.join(dir, name);
    fs.writeFileSync(abs, Buffer.from('plain-kyc'));
    let publicPath = `/uploads/tenants/${name}`;
    publicPath = encryptFileInPlace(publicPath);
    const AADHAAR = '999988887777';
    const doc = await TenantDocument.create({
      tenant_id: fx().tenant.id,
      document_type: 'aadhar',
      title: 'Aadhaar - ****',
      id_number: null,
      id_number_cipher: encryptIdNumber(AADHAAR),
      file_path: publicPath,
      mime_type: 'image/jpeg',
      file_size: 9,
      uploaded_by: fx().owner.id,
      is_encrypted: true,
      expiry_date: '2099-01-01',
    });

    const res = await request(app)
      .get(`/api/tenants/${fx().tenant.id}`)
      .set(auth(ownerToken));
    expect(res.status).toBe(200);
    const blob = JSON.stringify(res.body);
    expect(blob).not.toContain(AADHAAR);
    const found = (res.body.data.documents || []).find((row) => row.id === doc.id);
    expect(found).toBeTruthy();
    expect(found.id_number || found.id_mask).toMatch(/7777$/);
    expect(found.file_path).toMatch(/[?&]sig=/);
    expect(found.encrypted).toBe(true);

    const guest = await request(app).get(publicPath);
    expect([401, 403, 404]).toContain(guest.status);

    const signed = signPrivateUrl(publicPath);
    const authed = await request(app).get(signed);
    expect(authed.status).toBe(200);
    const body = Buffer.isBuffer(authed.body) ? authed.body.toString('utf8') : String(authed.body);
    expect(body).toContain('plain-kyc');
  });
});
