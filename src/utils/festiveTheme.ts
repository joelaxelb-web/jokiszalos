export type HolidayThemeId =
  | 'natal'
  | 'tahun_baru'
  | 'imlek'
  | 'idul_fitri'
  | 'moonlit_night'
  | 'default';
export type HolidayEventThemeId = Exclude<HolidayThemeId, 'default' | 'moonlit_night'>;
export type HolidayDesignPreference = 'auto' | 'standard' | 'moonlit_night';

export interface HolidayThemeMeta {
  id: HolidayThemeId;
  label: string;
  shortLabel: string;
  greeting: string;
  accentHex: string;
  secondaryHex: string;
  surfaceTintHex: string;
  canvasBgHex: string;
  hasSnowButtons: boolean;
  ambientMode: 'snow' | 'sparkle' | 'lantern' | 'crescent' | 'firefly' | 'none';
}

export interface OfficialHolidayEvent {
  id: string;
  themeId: HolidayEventThemeId;
  name: string;
  calendarBasis: string;
  ruleSummary: string;
  eventDateKey: string; // YYYY-MM-DD (Hari-H resmi)
  startDateKey: string; // YYYY-MM-DD (awal tampilan tema)
  endDateKey: string; // YYYY-MM-DD (akhir tampilan tema inklusif)
}

export interface ScheduledHolidayResolution {
  todayKey: string;
  activeEvent: OfficialHolidayEvent | null;
  effectiveTheme: HolidayThemeId;
  preference: HolidayDesignPreference;
  nextEvent: OfficialHolidayEvent | null;
  daysUntilNext: number | null;
}

export const HOLIDAY_THEMES: HolidayThemeMeta[] = [
  {
    id: 'natal',
    label: 'Christmas & Winter',
    shortLabel: 'Christmas',
    greeting: 'Christmas Special Edition · Auto Dec 1–26',
    accentHex: '#EF4444',
    secondaryHex: '#FBBF24',
    surfaceTintHex: '#0F1E1A',
    canvasBgHex: '#081311',
    hasSnowButtons: true,
    ambientMode: 'snow',
  },
  {
    id: 'tahun_baru',
    label: 'New Year',
    shortLabel: 'New Year',
    greeting: 'New Year Edition · Auto Dec 27–Jan 1',
    accentHex: '#F59E0B',
    secondaryHex: '#38BDF8',
    surfaceTintHex: '#0E172B',
    canvasBgHex: '#070C18',
    hasSnowButtons: false,
    ambientMode: 'sparkle',
  },
  {
    id: 'imlek',
    label: 'Lunar New Year',
    shortLabel: 'Lunar NY',
    greeting: 'Lunar New Year Edition · Auto D-3 to D+1',
    accentHex: '#DC2626',
    secondaryHex: '#FACC15',
    surfaceTintHex: '#1F0D10',
    canvasBgHex: '#130709',
    hasSnowButtons: false,
    ambientMode: 'lantern',
  },
  {
    id: 'idul_fitri',
    label: 'Eid al-Fitr',
    shortLabel: 'Eid al-Fitr',
    greeting: 'Eid al-Fitr Edition · Auto D-3 to D+1',
    accentHex: '#10B981',
    secondaryHex: '#EAB308',
    surfaceTintHex: '#0B1D17',
    canvasBgHex: '#06120E',
    hasSnowButtons: false,
    ambientMode: 'crescent',
  },
  {
    id: 'moonlit_night',
    label: 'Moonlit Night (Watercolor)',
    shortLabel: 'Moonlit Night',
    greeting: 'Moonlit Night Backdrop · Watercolor Edition',
    accentHex: '#C4B5FD',
    secondaryHex: '#FDE68A',
    surfaceTintHex: '#181E3A',
    canvasBgHex: '#9B9CC9',
    hasSnowButtons: false,
    ambientMode: 'firefly',
  },
  {
    id: 'default',
    label: 'Standard Website Design',
    shortLabel: 'Standard',
    greeting: 'Standard Website Design',
    accentHex: '#2DE2B1',
    secondaryHex: '#7C5CFF',
    surfaceTintHex: '#111A2E',
    canvasBgHex: '#0B1220',
    hasSnowButtons: false,
    ambientMode: 'none',
  },
];

export const HOLIDAY_THEME_MAP: Record<HolidayThemeId, HolidayThemeMeta> = {
  natal: HOLIDAY_THEMES[0],
  tahun_baru: HOLIDAY_THEMES[1],
  imlek: HOLIDAY_THEMES[2],
  idul_fitri: HOLIDAY_THEMES[3],
  moonlit_night: HOLIDAY_THEMES[4],
  default: HOLIDAY_THEMES[5],
};

// Tanggal resmi Kemenag RI / SKB 3 Menteri (MABIMS) untuk 1 Syawal & verifikasi Imlek
const OFFICIAL_IDUL_FITRI_SKB: Record<number, string> = {
  2024: '2024-04-10',
  2025: '2025-03-31',
  2026: '2026-03-21',
  2027: '2027-03-10',
  2028: '2028-02-27',
  2029: '2029-02-15',
  2030: '2030-02-05',
};

const OFFICIAL_IMLEK_FALLBACK: Record<number, string> = {
  2024: '2024-02-10',
  2025: '2025-01-29',
  2026: '2026-02-17',
  2027: '2027-02-07',
  2028: '2028-01-26',
  2029: '2029-02-13',
  2030: '2030-02-03',
  2031: '2031-01-23',
  2032: '2032-02-11',
  2033: '2033-01-31',
  2034: '2034-02-19',
  2035: '2035-02-08',
};

export function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map((v) => Number(v));
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function addDaysToDateKey(dateKey: string, offsetDays: number): string {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + offsetDays);
  return toLocalDateKey(dt);
}

export function diffDaysBetweenKeys(fromKey: string, toKey: string): number {
  const a = parseDateKey(fromKey);
  const b = parseDateKey(toKey);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

export function formatIndonesianDateKey(
  dateKey: string,
  options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }
): string {
  try {
    return parseDateKey(dateKey).toLocaleDateString('en-US', options);
  } catch {
    return dateKey;
  }
}

export function formatMultiCalendarToday(date: Date = new Date()): {
  gregorian: string;
  hijri: string;
  lunar: string;
} {
  const gregorian = date.toLocaleDateString('en-US', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  let hijri = 'Hijri Calendar';
  try {
    hijri = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    // Ignore unsupported ICU calendar
  }

  let lunar = 'Lunar Calendar';
  try {
    lunar = new Intl.DateTimeFormat('en-US-u-ca-chinese', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
  } catch {
    // Ignore unsupported ICU calendar
  }

  return { gregorian, hijri, lunar };
}

function findGregorianDateForChineseNewYear(year: number): string {
  try {
    const chFmt = new Intl.DateTimeFormat('en-US-u-ca-chinese', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'Asia/Jakarta',
    });
    // Lunar New Year always falls between Jan 20 and Feb 22
    for (let m = 0; m <= 1; m++) {
      const daysInMonth = new Date(year, m + 1, 0).getDate();
      for (let d = 1; d <= daysInMonth; d++) {
        const dt = new Date(Date.UTC(year, m, d, 5, 0, 0));
        const parts = chFmt.formatToParts(dt);
        const chM = parts.find((p) => p.type === 'month')?.value;
        const chD = parts.find((p) => p.type === 'day')?.value;
        if (chM === '1' && chD === '1') {
          return `${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        }
      }
    }
  } catch {
    // Fall back to verified table
  }
  return OFFICIAL_IMLEK_FALLBACK[year] ?? `${year}-02-01`;
}

function findGregorianDatesForIdulFitri(year: number): string[] {
  const official = OFFICIAL_IDUL_FITRI_SKB[year];
  if (official) return [official];

  const matches: string[] = [];
  try {
    const hjFmt = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      timeZone: 'Asia/Jakarta',
    });
    for (let m = 0; m < 12; m++) {
      const daysInMonth = new Date(year, m + 1, 0).getDate();
      for (let d = 1; d <= daysInMonth; d++) {
        const dt = new Date(Date.UTC(year, m, d, 5, 0, 0));
        const parts = hjFmt.formatToParts(dt);
        const hjM = parts.find((p) => p.type === 'month')?.value;
        const hjD = parts.find((p) => p.type === 'day')?.value;
        if (hjM === '10' && hjD === '1') {
          matches.push(`${year}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
        }
      }
    }
  } catch {
    // Ignore ICU error
  }
  return matches;
}

const yearHolidaysCache = new Map<number, OfficialHolidayEvent[]>();

export function getOfficialHolidaysForYear(year: number): OfficialHolidayEvent[] {
  const cached = yearHolidaysCache.get(year);
  if (cached) return cached;

  const events: OfficialHolidayEvent[] = [];

  // 1. Gregorian New Year on Jan 1 (active Dec 27 - Jan 1)
  const newYearJan1 = `${year}-01-01`;
  events.push({
    id: `tahun_baru_${year}`,
    themeId: 'tahun_baru',
    name: `New Year ${year}`,
    calendarBasis: 'Official Gregorian Calendar',
    ruleSummary: 'Dec 27 – Jan 1 (immediately after Christmas)',
    eventDateKey: newYearJan1,
    startDateKey: `${year - 1}-12-27`,
    endDateKey: newYearJan1,
  });

  // 2. Lunar New Year (1 Zhengyue Official Chinese Lunar Calendar, active D-3 to D+1)
  const imlekDate = findGregorianDateForChineseNewYear(year);
  events.push({
    id: `imlek_${year}`,
    themeId: 'imlek',
    name: `Lunar New Year ${year}`,
    calendarBasis: 'Chinese Lunar Calendar (1 Zhengyue)',
    ruleSummary: 'D-3 before Lunar New Year through D+1',
    eventDateKey: imlekDate,
    startDateKey: addDaysToDateKey(imlekDate, -3),
    endDateKey: addDaysToDateKey(imlekDate, 1),
  });

  // 3. Eid al-Fitr (1 Shawwal Hijri Calendar, active D-3 to D+1)
  const eidDates = findGregorianDatesForIdulFitri(year);
  eidDates.forEach((eidDate, idx) => {
    events.push({
      id: `idul_fitri_${year}_${idx}`,
      themeId: 'idul_fitri',
      name: `Eid al-Fitr ${year}`,
      calendarBasis: 'Official Hijri Calendar (1 Shawwal)',
      ruleSummary: 'D-3 before Eid al-Fitr through D+1',
      eventDateKey: eidDate,
      startDateKey: addDaysToDateKey(eidDate, -3),
      endDateKey: addDaysToDateKey(eidDate, 1),
    });
  });

  // 4. Christmas (Dec 25 Gregorian Calendar, auto-active Dec 1 - Dec 26 / D+1)
  events.push({
    id: `natal_${year}`,
    themeId: 'natal',
    name: `Christmas ${year}`,
    calendarBasis: 'Official Gregorian Calendar',
    ruleSummary: 'Dec 1 through Dec 26 (Christmas D+1)',
    eventDateKey: `${year}-12-25`,
    startDateKey: `${year}-12-01`,
    endDateKey: `${year}-12-26`,
  });

  events.sort((a, b) => a.eventDateKey.localeCompare(b.eventDateKey));
  yearHolidaysCache.set(year, events);
  return events;
}

function getAllRelevantHolidayEventsAroundYear(year: number): OfficialHolidayEvent[] {
  const map = new Map<string, OfficialHolidayEvent>();
  for (const y of [year - 1, year, year + 1]) {
    for (const ev of getOfficialHolidaysForYear(y)) {
      map.set(ev.id, ev);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.startDateKey.localeCompare(b.startDateKey));
}

export function resolveScheduledHolidayForDate(
  date: Date = new Date(),
  preference: HolidayDesignPreference = 'auto'
): ScheduledHolidayResolution {
  const todayKey = toLocalDateKey(date);
  const year = date.getFullYear();
  const candidates = getAllRelevantHolidayEventsAroundYear(year);

  // Prioritaskan event dengan jendela H-3..H+1 spesifik (Imlek/Idul Fitri) apabila suatu tahun kebetulan bersinggungan dengan Desember/Januari
  const matching = candidates.filter(
    (ev) => todayKey >= ev.startDateKey && todayKey <= ev.endDateKey
  );
  const activeEvent =
    matching.find((ev) => ev.themeId === 'idul_fitri' || ev.themeId === 'imlek') ??
    matching[0] ??
    null;

  const upcoming = candidates
    .filter((ev) => ev.startDateKey > todayKey)
    .sort((a, b) => a.startDateKey.localeCompare(b.startDateKey));
  const nextEvent = upcoming[0] ?? null;
  const daysUntilNext = nextEvent ? diffDaysBetweenKeys(todayKey, nextEvent.startDateKey) : null;

  const effectiveTheme: HolidayThemeId =
    preference === 'moonlit_night'
      ? 'moonlit_night'
      : preference === 'standard' || !activeEvent
      ? 'default'
      : activeEvent.themeId;

  return {
    todayKey,
    activeEvent,
    effectiveTheme,
    preference,
    nextEvent,
    daysUntilNext,
  };
}

export function getEventsTouchingCalendarMonth(
  year: number,
  monthZeroIndexed: number
): OfficialHolidayEvent[] {
  const monthStart = `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(year, monthZeroIndexed + 1, 0).getDate();
  const monthEnd = `${year}-${String(monthZeroIndexed + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  return getAllRelevantHolidayEventsAroundYear(year).filter(
    (ev) => ev.endDateKey >= monthStart && ev.startDateKey <= monthEnd
  );
}

export function findActiveEventForDateKey(dateKey: string): OfficialHolidayEvent | null {
  const y = Number(dateKey.slice(0, 4)) || new Date().getFullYear();
  const candidates = getAllRelevantHolidayEventsAroundYear(y);
  const matching = candidates.filter(
    (ev) => dateKey >= ev.startDateKey && dateKey <= ev.endDateKey
  );
  return (
    matching.find((ev) => ev.themeId === 'idul_fitri' || ev.themeId === 'imlek') ??
    matching[0] ??
    null
  );
}

export const STORAGE_HOLIDAY_PREFERENCE_KEY = 'quenvora_holiday_preference_v3';
export const STORAGE_HOLIDAY_AMBIENT_KEY = 'quenvora_holiday_ambient_v3';

export function readStoredHolidayPreference(): HolidayDesignPreference {
  try {
    const raw = localStorage.getItem(STORAGE_HOLIDAY_PREFERENCE_KEY);
    if (raw === 'auto' || raw === 'standard' || raw === 'moonlit_night') return raw;
  } catch {
    // Ignore storage access errors
  }
  return 'standard';
}

export function writeStoredHolidayPreference(pref: HolidayDesignPreference): void {
  try {
    localStorage.setItem(STORAGE_HOLIDAY_PREFERENCE_KEY, pref);
  } catch {
    // Ignore storage access errors
  }
}

export function readStoredHolidayAmbientEnabled(): boolean {
  try {
    const raw = localStorage.getItem(STORAGE_HOLIDAY_AMBIENT_KEY);
    if (raw === 'true') return true;
  } catch {
    // Ignore storage access errors
  }
  return false;
}

export function writeStoredHolidayAmbientEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_HOLIDAY_AMBIENT_KEY, String(enabled));
  } catch {
    // Ignore storage access errors
  }
}

export function applyHolidayThemeToDocument(theme: HolidayThemeId): void {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-holiday-theme', theme);
}
