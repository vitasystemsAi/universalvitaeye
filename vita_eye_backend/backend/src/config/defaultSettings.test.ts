import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, settingsSchema } from './defaultSettings';

describe('person detection setting', () => {
  it('is off until an organization turns it on', () => {
    expect(DEFAULT_SETTINGS.recognition.personDetection).toBe(false);
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
  });
});
