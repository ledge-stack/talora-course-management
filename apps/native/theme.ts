export type NocturneCourseTint = {
  bg: string;
  border: string;
  text: string;
};

export type NocturnePalette = {
  canvas: string;
  surface1: string;
  surface2: string;
  border: string;
  ink: string;
  muted: string;
  accentPrimary: string;
  accentPrimaryFg: string;
  accentSecondary: string;
  danger: string;
  dangerBg: string;
  courses: NocturneCourseTint[];
};

const darkPalette: NocturnePalette = {
  canvas: '#0D0B14',
  surface1: '#151221',
  surface2: '#1F1B30',
  border: '#2E2847',
  ink: '#F3F1FA',
  muted: '#9B93B8',
  accentPrimary: '#F97316',
  accentPrimaryFg: '#0D0B14',
  accentSecondary: '#38BDF8',
  danger: '#FB7185',
  dangerBg: 'rgba(251, 113, 133, 0.14)',
  courses: [
    { bg: 'rgba(249, 115, 22, 0.16)', border: 'rgba(251, 146, 60, 0.68)', text: '#FFEDD5' },
    { bg: 'rgba(167, 139, 250, 0.16)', border: 'rgba(167, 139, 250, 0.65)', text: '#EDE9FE' },
    { bg: 'rgba(52, 211, 153, 0.14)', border: 'rgba(52, 211, 153, 0.65)', text: '#D1FAE5' },
    { bg: 'rgba(251, 191, 36, 0.14)', border: 'rgba(251, 191, 36, 0.65)', text: '#FEF3C7' },
    { bg: 'rgba(244, 114, 182, 0.15)', border: 'rgba(244, 114, 182, 0.65)', text: '#FCE7F3' },
    { bg: 'rgba(56, 189, 248, 0.15)', border: 'rgba(56, 189, 248, 0.65)', text: '#E0F2FE' },
  ],
};

const lightPalette: NocturnePalette = {
  canvas: '#F7F5FA',
  surface1: '#FFFFFF',
  surface2: '#EDE9F6',
  border: '#DDD7EC',
  ink: '#191528',
  muted: '#5E5775',
  accentPrimary: '#C2410C',
  accentPrimaryFg: '#FFFFFF',
  accentSecondary: '#0369A1',
  danger: '#BE123C',
  dangerBg: 'rgba(214, 51, 108, 0.10)',
  courses: [
    { bg: 'rgba(217, 83, 30, 0.10)', border: 'rgba(217, 83, 30, 0.48)', text: '#191528' },
    { bg: 'rgba(109, 74, 255, 0.10)', border: 'rgba(109, 74, 255, 0.45)', text: '#191528' },
    { bg: 'rgba(13, 148, 136, 0.10)', border: 'rgba(13, 148, 136, 0.45)', text: '#191528' },
    { bg: 'rgba(200, 130, 18, 0.11)', border: 'rgba(200, 130, 18, 0.48)', text: '#191528' },
    { bg: 'rgba(214, 51, 108, 0.10)', border: 'rgba(214, 51, 108, 0.45)', text: '#191528' },
    { bg: 'rgba(2, 132, 199, 0.10)', border: 'rgba(2, 132, 199, 0.45)', text: '#191528' },
  ],
};

/** Returns the Nocturne Plum-Slate & Tangerine theme tokens for dark or light mode. */
export function getNocturneTheme(dark: boolean): NocturnePalette {
  return dark ? darkPalette : lightPalette;
}

/** Deterministically maps a course/event identifier to one of the six timetable tints. */
export function getCourseTint(palette: NocturnePalette, key: string): NocturneCourseTint {
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
  }
  return palette.courses[Math.abs(hash) % palette.courses.length];
}
