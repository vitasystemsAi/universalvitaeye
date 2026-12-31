import { Op } from 'sequelize';
import { expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ findAll: vi.fn(async (_query: any) => []) }));
vi.mock('../config/logger', () => ({ logger: { warn: vi.fn() } }));
vi.mock('../config/redis', () => ({ redis: { get: async () => '1' } }));
vi.mock('../models', () => ({ RegisteredPerson: { findAll: h.findAll }, FaceTemplate: { scope: () => ({}) } }));
vi.mock('../utils/cipher', () => ({ cipher: {}, templateAad: () => '' }));

import { loadGallery } from './gallery.service';

it('never gives the cameras people who are inactive', async () => {
  await loadGallery('org');
  const { where } = h.findAll.mock.calls[0][0];
  expect(where.status[Op.in]).toEqual(['ACTIVE', 'SUSPENDED']);
  expect(where.enrollmentStatus).toBe('ENROLLED');
});
