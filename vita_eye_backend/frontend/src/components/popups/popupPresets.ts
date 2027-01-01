/** Ready-made popup messages. Picking one fills the editor; every part can then be changed. */

export interface PopupDesign {
  from: string;
  to: string;
  accent: string;
  art: string;
  effect: string;
  entrance: string;
  textEffect: string;
  imageEffect: string;
  layout: string;
}

export interface PopupContent {
  title: string;
  message: string;
  buttonLabel: string;
  template: string;
  design: PopupDesign;
}

export interface PopupPreset extends PopupContent {
  name: string;
}

export const EFFECTS = [
  { value: 'confetti', label: 'Confetti' },
  { value: 'fireworks', label: 'Fireworks' },
  { value: 'lanterns', label: 'Floating lamps' },
  { value: 'petals', label: 'Flower petals' },
  { value: 'colours', label: 'Colour powder' },
  { value: 'balloons', label: 'Balloons' },
  { value: 'snow', label: 'Snow' },
  { value: 'sparkle', label: 'Sparkles' },
  { value: 'none', label: 'No effect' },
];

export const ENTRANCES = [
  { value: 'pop', label: 'Pop' },
  { value: 'zoom', label: 'Zoom' },
  { value: 'drop', label: 'Drop from top' },
  { value: 'rise', label: 'Rise from below' },
  { value: 'flip', label: 'Flip' },
];

export const TEXT_EFFECTS = [
  { value: 'bounce', label: 'Bouncing words' },
  { value: 'reveal', label: 'Word by word' },
  { value: 'shimmer', label: 'Gold shimmer' },
  { value: 'glow', label: 'Glow' },
  { value: 'none', label: 'Plain' },
];

export const IMAGE_EFFECTS = [
  { value: 'float', label: 'Float' },
  { value: 'zoom', label: 'Slow zoom' },
  { value: 'shine', label: 'Shine' },
  { value: 'none', label: 'Still' },
];

export const LAYOUTS = [
  { value: 'card', label: 'Picture on top, words below' },
  { value: 'poster', label: 'Full poster, picture only' },
];

const preset = (template: string, name: string, title: string, message: string, buttonLabel: string, colors: [string, string, string], looks: Partial<PopupDesign>): PopupPreset => ({
  template,
  name,
  title,
  message,
  buttonLabel,
  design: {
    from: colors[0],
    to: colors[1],
    accent: colors[2],
    art: 'rangoli',
    effect: 'confetti',
    entrance: 'pop',
    textEffect: 'bounce',
    imageEffect: 'float',
    layout: 'card',
    ...looks,
  },
});

export const PRESETS: PopupPreset[] = [
  preset('new_year', 'New Year', 'Happy New Year!', 'Wishing you a year of good health, happy homes and steady growth. Thank you for being with us.', 'Thank you', ['#14104a', '#4a1470', '#ffd24a'], { art: 'burst', effect: 'fireworks', textEffect: 'shimmer' }),
  preset('sankranti', 'Sankranti / Pongal', 'Happy Sankranti!', 'May this harvest season fill your home with sweetness and your days with sunshine.', 'Thank you', ['#0b5fa5', '#0a3d78', '#ffc93c'], { art: 'kite', effect: 'confetti', entrance: 'drop' }),
  preset('republic_day', 'Republic Day', 'Happy Republic Day', 'Saluting the Constitution and the people who keep its promise every day. Jai Hind!', 'Jai Hind', ['#0b1f4d', '#12346e', '#ff9933'], { art: 'chakra', effect: 'confetti', textEffect: 'reveal' }),
  preset('holi', 'Holi', 'Happy Holi!', 'Wishing you a bright, joyful and safe festival of colours.', 'Play safe', ['#7a1462', '#4b1a8f', '#ffd93d'], { art: 'splash', effect: 'colours' }),
  preset('ugadi', 'Ugadi / Gudi Padwa', 'Happy Ugadi!', 'A new year, a new beginning. May it bring every good taste of life to your family.', 'Thank you', ['#1c5a2a', '#0e3b1f', '#ffcf40'], { art: 'leaves', effect: 'petals', entrance: 'drop' }),
  preset('eid', 'Eid', 'Eid Mubarak!', 'May this blessed day bring peace, happiness and togetherness to you and your family.', 'Thank you', ['#064e46', '#03302f', '#f3d37a'], { art: 'moon', effect: 'sparkle', entrance: 'zoom', textEffect: 'glow' }),
  preset('independence_day', 'Independence Day', 'Happy Independence Day', 'Celebrating freedom, unity and everyone who works for a better India. Jai Hind!', 'Jai Hind', ['#0b1f4d', '#12346e', '#ff9933'], { art: 'chakra', effect: 'balloons', textEffect: 'reveal' }),
  preset('ganesh', 'Ganesh Chaturthi', 'Happy Ganesh Chaturthi!', 'May every obstacle be removed and every new start be blessed.', 'Thank you', ['#a3260f', '#6b1410', '#ffc53d'], { art: 'rangoli', effect: 'petals' }),
  preset('dasara', 'Dasara', 'Happy Dasara!', 'May goodness win in every part of your life. Warm wishes to you and your family.', 'Thank you', ['#8c1c13', '#4d0f2b', '#ffb627'], { art: 'rangoli', effect: 'petals', entrance: 'zoom', textEffect: 'shimmer' }),
  preset('diwali', 'Diwali', 'Happy Diwali!', 'May the light of every diya bring happiness, health and prosperity to your home.', 'Thank you', ['#3b0a45', '#16062b', '#ffb52e'], { art: 'diya', effect: 'lanterns', textEffect: 'shimmer' }),
  preset('christmas', 'Christmas', 'Merry Christmas!', 'Wishing you warmth, laughter and time with the people you love.', 'Thank you', ['#0f4d36', '#07281f', '#ffd166'], { art: 'tree', effect: 'snow', entrance: 'rise' }),
  preset('celebration', 'Birthday / milestone', 'Congratulations!', 'Today is your day. Thank you for letting us be a part of it.', 'Thank you', ['#8a1c4a', '#4a1766', '#ffd95a'], { art: 'cake', effect: 'balloons' }),
  preset('offer', 'Offer', 'A special offer for you', 'Write the offer here: what it is, who can use it and the last date.', 'See the offer', ['#fff3d6', '#ffe0a8', '#b3261e'], { art: 'gift', effect: 'confetti', entrance: 'zoom' }),
  preset('announcement', 'Announcement', 'Something new is here', 'Write your news here. Keep it short so it can be read in a few seconds.', 'Got it', ['#f3f7ff', '#d9e6ff', '#1d4ed8'], { art: 'megaphone', effect: 'sparkle', entrance: 'rise', textEffect: 'reveal' }),
  preset('maintenance', 'Maintenance notice', 'Planned maintenance', 'Write the date and time here, and what will not work during it.', 'Understood', ['#1f2937', '#111827', '#fbbf24'], { art: 'gear', effect: 'none', entrance: 'rise', textEffect: 'none', imageEffect: 'none' }),
];

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** White or near-black, whichever stays readable on every one of these backgrounds. */
export const readableOn = (...backgrounds: string[]) => {
  const worst = (text: string) => Math.min(...backgrounds.map((bg) => contrast(text, bg)));
  return worst('#ffffff') >= worst('#14161f') ? '#ffffff' : '#14161f';
};
