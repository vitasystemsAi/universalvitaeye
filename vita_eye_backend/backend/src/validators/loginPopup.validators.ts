import { z } from 'zod';

const color = z.string().regex(/^#[0-9a-f]{6}$/i, 'Choose a colour');
const emptyToNull = (v: string | null | undefined) => v || null;

const designSchema = z.object({
  from: color,
  to: color,
  accent: color,
  art: z.string().regex(/^[a-z_]{1,24}$/),
  effect: z.enum(['confetti', 'fireworks', 'lanterns', 'petals', 'colours', 'balloons', 'snow', 'sparkle', 'none']),
  entrance: z.enum(['pop', 'zoom', 'drop', 'rise', 'flip']),
  textEffect: z.enum(['bounce', 'reveal', 'shimmer', 'glow', 'none']),
  imageEffect: z.enum(['float', 'zoom', 'shine', 'none']),
  layout: z.enum(['card', 'poster']),
});
export type PopupDesign = z.infer<typeof designSchema>;

const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  jpeg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b.subarray(0, 4).toString('hex') === '89504e47',
  gif: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8',
  webp: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

/** Only real pictures, and never SVG, because these are shown to every client. */
export function isPopupImage(value: string): boolean {
  const match = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  return Boolean(match && SIGNATURES[match[1]](Buffer.from(match[2].slice(0, 32), 'base64')));
}

/** A page inside the app ("/alerts") or a secure website. */
export function isPopupLink(value: string): boolean {
  if (/^\/(?![/\\])\S*$/.test(value)) return true;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

const moment = z.coerce.date().nullable().default(null);

export const loginPopupSchema = z
  .object({
    title: z.string().trim().min(1, 'Write a title').max(120),
    message: z.string().trim().max(1000).nullish().transform(emptyToNull),
    template: z.string().regex(/^[a-z_]{1,32}$/),
    design: designSchema,
    /** Left out = keep the stored picture. null = remove it. */
    image: z.string().max(700_000, 'That picture is too large').refine(isPopupImage, 'Use a JPG, PNG, WebP or GIF picture').nullable().optional(),
    buttonLabel: z.string().trim().max(40).nullish().transform(emptyToNull),
    buttonUrl: z
      .string()
      .trim()
      .max(500)
      .refine((v) => !v || isPopupLink(v), 'Start the link with https:// or with / for a page in this app')
      .nullish()
      .transform(emptyToNull),
    organizationIds: z.array(z.string().uuid()).max(1000).nullable().default(null),
    frequency: z.enum(['once', 'every_login']),
    timesPerDay: z.number().int().min(1, 'Use 1 to 20 times a day').max(20, 'Use 1 to 20 times a day').nullable().default(null),
    isActive: z.boolean(),
    startsAt: moment,
    endsAt: moment,
    showAgain: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    if (v.endsAt && v.endsAt <= (v.startsAt ?? new Date(0))) ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'The end must be after the start' });
    if (v.organizationIds && !v.organizationIds.length) ctx.addIssue({ code: 'custom', path: ['organizationIds'], message: 'Choose at least one client' });
  });
export type LoginPopupInput = z.infer<typeof loginPopupSchema>;

export const popupIdParam = z.object({ id: z.coerce.number().int().positive() });
