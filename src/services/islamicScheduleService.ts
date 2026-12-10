import moment from 'moment-hijri';

export interface TahajjudTiming {
  startTime: Date;
  startTimeStr: string;
  midnightTime: Date;
  midnightTimeStr: string;
  durationMinutes: number;
  isLastThirdNow: boolean;
}

export interface WhiteDayInfo {
  hijriDay: number;
  hijriMonthName: string;
  hijriYear: number;
  gregorianDate: Date;
  dateStr: string;
  isToday: boolean;
  isTomorrow: boolean;
  daysRemaining: number;
}

export interface RamadanStatus {
  isRamadanActive: boolean;
  isActualRamadan: boolean;
  isApproachingRamadan: boolean;
  isLastTenNights: boolean;
  isOddNight: boolean;
  isEidAlFitr: boolean;
  shawwalDay: number;
  isShawwalSixWindow: boolean;
  ramadanDay: number; // 1 to 30
  daysRemainingInRamadan: number;
  daysUntilRamadan: number;
  hoursUntilRamadan: number;
  minutesUntilRamadan: number;
  secondsUntilRamadan: number;
  nextRamadanStartGregorian: Date;
  nextRamadanStartStr: string;
  currentHijriMonthIdx: number;
  currentHijriMonthName: string;
  currentHijriDay: number;
  currentHijriYear: number;
}

export interface FastingProgress {
  phase: 'suhoor' | 'fasting' | 'iftar_golden' | 'night_vigil';
  isFasting: boolean;
  progressPercent: number; // 0 to 100
  hoursLeft: number;
  minutesLeft: number;
  secondsLeft: number;
  decimalHoursLeft: number;
  totalFastingDurationMinutes: number;
  elapsedFastingDurationMinutes: number;
  remainingFastingDurationMinutes: number;
  remainingText: string;
  hoursText: string;
  statusBadge: string;
  imsakStr: string;
  suhoorRecommendedStr: string;
  fajrStr: string;
  maghribStr: string;
  ishaStr: string;
  isWithin15MinIftar: boolean;
}

/**
 * Calculates realtime fasting day progress, hours remaining until Iftar / Suhoor,
 * and current spiritual phase based on Fajr, Maghrib, and Isha prayer timings.
 */
export function calculateFastingProgress(
  prayerTimes?: Record<string, string>,
  customNow?: Date
): FastingProgress {
  const now = customNow || new Date();

  // Helper to parse HH:MM strings to Date object
  const parsePrayerTimeToDate = (timeStr?: string, defHour = 5, defMin = 15): Date => {
    const d = new Date(now);
    if (!timeStr) {
      d.setHours(defHour, defMin, 0, 0);
      return d;
    }
    const clean = timeStr.replace(/[^0-9:]/g, '').trim();
    const parts = clean.split(':').map(Number);
    if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      d.setHours(parts[0], parts[1], 0, 0);
    } else {
      d.setHours(defHour, defMin, 0, 0);
    }
    return d;
  };

  const fajrDate = parsePrayerTimeToDate(prayerTimes?.Fajr || prayerTimes?.fajr, 5, 15);
  const maghribDate = parsePrayerTimeToDate(prayerTimes?.Maghrib || prayerTimes?.maghrib, 18, 30);
  const ishaDate = parsePrayerTimeToDate(prayerTimes?.Isha || prayerTimes?.isha, 19, 50);
  const imsakDate = new Date(fajrDate.getTime() - 10 * 60 * 1000);
  const suhoorDate = new Date(fajrDate.getTime() - 45 * 60 * 1000);

  const formatTime = (d: Date) => {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
  };

  const imsakStr = formatTime(imsakDate);
  const suhoorRecommendedStr = formatTime(suhoorDate);
  const fajrStr = formatTime(fajrDate);
  const maghribStr = formatTime(maghribDate);
  const ishaStr = formatTime(ishaDate);

  const nowMs = now.getTime();
  const fajrMs = fajrDate.getTime();
  const maghribMs = maghribDate.getTime();

  let phase: FastingProgress['phase'] = 'fasting';
  let isFasting = false;
  let progressPercent = 0;
  let remainingMs = 0;
  let totalFastingDurationMinutes = Math.round((maghribMs - fajrMs) / 60000);
  if (totalFastingDurationMinutes <= 0) totalFastingDurationMinutes = 14 * 60; // fallback ~14 hrs
  let elapsedFastingDurationMinutes = 0;
  let remainingFastingDurationMinutes = 0;
  let isWithin15MinIftar = false;
  let statusBadge = 'Active Sawm';
  let hoursText = '';
  let remainingText = '';

  if (nowMs < fajrMs) {
    // Pre-dawn Suhoor Window
    phase = 'suhoor';
    isFasting = false;
    remainingMs = Math.max(0, fajrMs - nowMs);
    const hrs = Math.floor(remainingMs / 3600000);
    const mins = Math.floor((remainingMs % 3600000) / 60000);
    const secs = Math.floor((remainingMs % 60000) / 1000);
    remainingFastingDurationMinutes = Math.round(remainingMs / 60000);
    remainingText = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m ${secs}s`;
    hoursText = `${remainingText} to Fajr (Imsak ${imsakStr})`;
    statusBadge = 'Suhoor Open';
    progressPercent = 0;
  } else if (nowMs >= fajrMs && nowMs < maghribMs) {
    // Active Fasting Day
    isFasting = true;
    const totalMs = maghribMs - fajrMs;
    const elapsedMs = nowMs - fajrMs;
    remainingMs = Math.max(0, maghribMs - nowMs);
    
    elapsedFastingDurationMinutes = Math.round(elapsedMs / 60000);
    remainingFastingDurationMinutes = Math.round(remainingMs / 60000);
    progressPercent = Math.min(100, Math.max(0, (elapsedMs / totalMs) * 100));

    isWithin15MinIftar = remainingMs <= 15 * 60 * 1000;
    phase = isWithin15MinIftar ? 'iftar_golden' : 'fasting';
    statusBadge = isWithin15MinIftar ? 'Golden Iftar Du\'a Window' : 'Active Sawm';

    const hrs = Math.floor(remainingMs / 3600000);
    const mins = Math.floor((remainingMs % 3600000) / 60000);
    const secs = Math.floor((remainingMs % 60000) / 1000);
    remainingText = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m ${secs}s`;
    hoursText = `${remainingText} left until Iftar`;
  } else {
    // Post-Maghrib Night Vigil / Taraweeh Window
    phase = 'night_vigil';
    isFasting = false;
    progressPercent = 100;
    statusBadge = 'Taraweeh & Night Vigil';
    
    // Tomorrow Fajr
    const tomorrowFajr = new Date(fajrDate);
    tomorrowFajr.setDate(tomorrowFajr.getDate() + 1);
    remainingMs = Math.max(0, tomorrowFajr.getTime() - nowMs);
    
    const hrs = Math.floor(remainingMs / 3600000);
    const mins = Math.floor((remainingMs % 3600000) / 60000);
    remainingFastingDurationMinutes = Math.round(remainingMs / 60000);
    remainingText = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
    hoursText = `${remainingText} to Suhoor / Fajr`;
  }

  const hoursLeft = Math.floor(remainingMs / 3600000);
  const minutesLeft = Math.floor((remainingMs % 3600000) / 60000);
  const secondsLeft = Math.floor((remainingMs % 60000) / 1000);
  const decimalHoursLeft = Number((remainingMs / 3600000).toFixed(1));

  return {
    phase,
    isFasting,
    progressPercent,
    hoursLeft,
    minutesLeft,
    secondsLeft,
    decimalHoursLeft,
    totalFastingDurationMinutes,
    elapsedFastingDurationMinutes,
    remainingFastingDurationMinutes,
    remainingText,
    hoursText,
    statusBadge,
    imsakStr,
    suhoorRecommendedStr,
    fajrStr,
    maghribStr,
    ishaStr,
    isWithin15MinIftar
  };
}

/**
 * Calculates the Last Third of the Night (Tahajjud)
 * Based on Maghrib time and Fajr time of the next morning.
 */
export function calculateTahajjudTimings(
  maghribTimeStr?: string,
  fajrTimeStr?: string,
  referenceDate?: Date
): TahajjudTiming {
  const now = referenceDate ? new Date(referenceDate.getTime()) : new Date();
  
  // Default fallbacks if prayer times not yet loaded
  const mStr = maghribTimeStr || '18:30';
  const fStr = fajrTimeStr || '05:15';

  const [rawMH, rawMM] = mStr.split(':').map(Number);
  const [rawFH, rawFM] = fStr.split(':').map(Number);
  const mHours = Number.isFinite(rawMH) ? rawMH : 18;
  const mMins = Number.isFinite(rawMM) ? rawMM : 30;
  const fHours = Number.isFinite(rawFH) ? rawFH : 5;
  const fMins = Number.isFinite(rawFM) ? rawFM : 15;

  const todayFajr = new Date(now);
  todayFajr.setHours(fHours, fMins, 0, 0);

  let maghribDate: Date;
  let fajrDate: Date;

  if (now.getTime() < todayFajr.getTime()) {
    // Between midnight and today's Fajr: active night started at yesterday's Maghrib
    maghribDate = new Date(now);
    maghribDate.setDate(maghribDate.getDate() - 1);
    maghribDate.setHours(mHours, mMins, 0, 0);
    fajrDate = todayFajr;
  } else {
    // Daytime or evening: upcoming night begins at today's Maghrib and ends at tomorrow's Fajr
    maghribDate = new Date(now);
    maghribDate.setHours(mHours, mMins, 0, 0);
    fajrDate = new Date(now);
    fajrDate.setHours(fHours, fMins, 0, 0);
    if (fajrDate.getTime() <= maghribDate.getTime()) {
      fajrDate.setDate(fajrDate.getDate() + 1);
    }
  }

  // Total night duration in milliseconds
  const nightDurationMs = fajrDate.getTime() - maghribDate.getTime();
  const oneThirdMs = nightDurationMs / 3;

  // Islamic Midnight (Halfway through night)
  const midnightDate = new Date(maghribDate.getTime() + (nightDurationMs / 2));
  
  // Start of Last Third of Night (Tahajjud optimal time)
  const lastThirdStartDate = new Date(fajrDate.getTime() - oneThirdMs);

  const formatHMM = (d: Date) => {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
  };

  const isLastThirdNow = now.getTime() >= lastThirdStartDate.getTime() && now.getTime() <= fajrDate.getTime();

  return {
    startTime: lastThirdStartDate,
    startTimeStr: formatHMM(lastThirdStartDate),
    midnightTime: midnightDate,
    midnightTimeStr: formatHMM(midnightDate),
    durationMinutes: Math.round(oneThirdMs / 60000),
    isLastThirdNow
  };
}

export const HIJRI_MONTH_NAMES = [
  'Muharram', 'Safar', "Rabi' al-Awwal", "Rabi' al-Thani",
  'Jumada al-Ula', 'Jumada al-Akhirah', 'Rajab', "Sha'ban",
  'Ramadan', 'Shawwal', "Dhu al-Qi'dah", 'Dhu al-Hijjah'
];

/**
 * Calculates upcoming White Days (13th, 14th, 15th of the Hijri month)
 */
export function getUpcomingWhiteDays(): {
  currentMonthDays: WhiteDayInfo[];
  nextMonthDays: WhiteDayInfo[];
  nextUpcomingDay: WhiteDayInfo | null;
  currentHijriDay: number;
  currentHijriMonthName: string;
  isWithin3DaysOrActive: boolean;
} {
  const now = moment();
  const currentHijriDay = now.iDate();
  const currentHijriMonthIdx = now.iMonth(); // 0 to 11
  const currentHijriYear = now.iYear();
  const currentHijriMonthName = HIJRI_MONTH_NAMES[currentHijriMonthIdx] || 'Islamic Month';

  const formatDayInfo = (m: moment.Moment, hDay: number, hMonthIdx: number, hYear: number): WhiteDayInfo => {
    const gregDate = m.toDate();
    const today = moment().startOf('day');
    const targetDay = m.clone().startOf('day');
    const daysRemaining = targetDay.diff(today, 'days');

    return {
      hijriDay: hDay,
      hijriMonthName: HIJRI_MONTH_NAMES[hMonthIdx],
      hijriYear: hYear,
      gregorianDate: gregDate,
      dateStr: m.format('ddd, MMM D, YYYY'),
      isToday: daysRemaining === 0,
      isTomorrow: daysRemaining === 1,
      daysRemaining
    };
  };

  // Days for current Hijri Month
  const currentMonthDays: WhiteDayInfo[] = [13, 14, 15].map((hDay) => {
    const m = moment().iYear(currentHijriYear).iMonth(currentHijriMonthIdx).iDate(hDay);
    return formatDayInfo(m, hDay, currentHijriMonthIdx, currentHijriYear);
  });

  // Days for next Hijri Month
  const nextMonthMoment = moment().add(1, 'iMonth');
  const nextHijriMonthIdx = nextMonthMoment.iMonth();
  const nextHijriYear = nextMonthMoment.iYear();

  const nextMonthDays: WhiteDayInfo[] = [13, 14, 15].map((hDay) => {
    const m = moment().iYear(nextHijriYear).iMonth(nextHijriMonthIdx).iDate(hDay);
    return formatDayInfo(m, hDay, nextHijriMonthIdx, nextHijriYear);
  });

  // Find the next upcoming White Day (either today or in future)
  const allDays = [...currentMonthDays, ...nextMonthDays];
  const nextUpcomingDay = allDays.find(d => d.daysRemaining >= 0) || currentMonthDays[0];

  // 3 days before start is the 10th of the Hijri month (13 - 3 = 10).
  // The widget is active during 10, 11, 12, 13, 14, 15, and disappears on day 16.
  const isWithin3DaysOrActive = currentHijriDay >= 10 && currentHijriDay <= 15;

  return {
    currentMonthDays,
    nextMonthDays,
    nextUpcomingDay,
    currentHijriDay,
    currentHijriMonthName,
    isWithin3DaysOrActive
  };
}

/**
 * Computes live Ramadan status, upcoming countdown, Last 10 Nights, Eid & Shawwal transition
 */
export function getRamadanStatus(customNow?: Date): RamadanStatus {
  const nowMoment = customNow ? moment(customNow) : moment();
  const now = customNow || new Date();

  const currentHijriDay = nowMoment.iDate();
  const currentHijriMonthIdx = nowMoment.iMonth(); // 0-11, 8 is Ramadan, 9 is Shawwal
  const currentHijriYear = nowMoment.iYear();
  const currentHijriMonthName = HIJRI_MONTH_NAMES[currentHijriMonthIdx] || 'Ramadan';

  const isActualRamadan = currentHijriMonthIdx === 8;

  // Check manual preview override and year-scoped exit flag
  let isForced = false;
  let exitedThisRamadanYear = false;
  if (typeof window !== 'undefined') {
    isForced = localStorage.getItem('force-ramadan-mode') === 'true';
    const exitedYear = localStorage.getItem('sanctuary_ramadan_exited_year');
    if (isActualRamadan && exitedYear && exitedYear !== String(currentHijriYear)) {
      localStorage.removeItem('sanctuary_ramadan_exited_year');
      localStorage.removeItem('sanctuary_user_exited_ramadan');
    } else if (isActualRamadan && exitedYear === String(currentHijriYear)) {
      exitedThisRamadanYear = true;
    }
  }

  const isRamadanActive = isForced || (isActualRamadan && !exitedThisRamadanYear);
  const isEidAlFitr = !isRamadanActive && currentHijriMonthIdx === 9 && currentHijriDay <= 3;
  const shawwalDay = currentHijriMonthIdx === 9 ? currentHijriDay : 0;
  const isShawwalSixWindow = currentHijriMonthIdx === 9 && currentHijriDay >= 2 && currentHijriDay <= 29;

  const savedPreviewDay =
    typeof window !== 'undefined' ? Number(localStorage.getItem('ramadan-current-day') || '0') : 0;
  const ramadanDay = isActualRamadan
    ? Math.min(30, Math.max(1, currentHijriDay))
    : isForced && savedPreviewDay >= 1 && savedPreviewDay <= 30
    ? savedPreviewDay
    : 1;
  const daysRemainingInRamadan = Math.max(0, 30 - ramadanDay);
  const isLastTenNights = isRamadanActive && ramadanDay >= 21;
  const isOddNight = isRamadanActive && ramadanDay >= 21 && ramadanDay % 2 === 1;

  // Target start of next Ramadan (1st Ramadan)
  let targetYear = currentHijriYear;
  if (currentHijriMonthIdx >= 8) {
    targetYear += 1;
  }
  const ramadanStartMoment = moment().iYear(targetYear).iMonth(8).iDate(1).startOf('day');
  const nextRamadanStartGregorian = ramadanStartMoment.toDate();
  const nextRamadanStartStr = ramadanStartMoment.format('MMMM D, YYYY');

  // Compute countdown in ms
  const diffMs = Math.max(0, nextRamadanStartGregorian.getTime() - now.getTime());
  const daysUntilRamadan = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const hoursUntilRamadan = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutesUntilRamadan = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  const secondsUntilRamadan = Math.floor((diffMs % (1000 * 60)) / 1000);

  const isApproachingRamadan = !isRamadanActive && daysUntilRamadan <= 60;

  return {
    isRamadanActive,
    isActualRamadan,
    isApproachingRamadan,
    isLastTenNights,
    isOddNight,
    isEidAlFitr,
    shawwalDay,
    isShawwalSixWindow,
    ramadanDay,
    daysRemainingInRamadan,
    daysUntilRamadan,
    hoursUntilRamadan,
    minutesUntilRamadan,
    secondsUntilRamadan,
    nextRamadanStartGregorian,
    nextRamadanStartStr,
    currentHijriMonthIdx,
    currentHijriMonthName,
    currentHijriDay,
    currentHijriYear
  };
}

export interface RamadanSelfCareGuidance {
  headline: string;
  bodyCare: string;
  heartAndAdab: string;
  phaseTip: string;
}

const DAILY_RAMADAN_SELFCARE_TIPS: Array<{ headline: string; bodyCare: string; heartAndAdab: string }> = [
  {
    headline: 'Begin Gently Without Pressure',
    bodyCare: 'Pace your day slowly while your body adjusts to fasting; sip plenty of water between Maghrib and Fajr.',
    heartAndAdab: 'Speak kindly to yourself when focus dips. Allah rewards sincere effort more than hurried perfection.',
  },
  {
    headline: 'Nourish Without Rush',
    bodyCare: 'Eat unhurriedly at Suhoor and Iftar—let warm water, dates, and simple foods restore you.',
    heartAndAdab: 'Let hunger remind you to show extra patience to family, coworkers, and strangers alike.',
  },
  {
    headline: 'Protect Your Quiet Peace',
    bodyCare: 'Step away from noisy screens for 15 minutes today and rest your eyes and shoulders.',
    heartAndAdab: 'When irritation rises, whisper "Inni sa’im" (I am fasting) and choose a gentle reply.',
  },
  {
    headline: 'Rest Is Part of Worship',
    bodyCare: 'Take a brief 20-minute afternoon Qaylulah (rest) without guilt so evening prayer feels lighter.',
    heartAndAdab: 'You do not have to carry everything at once—hand tomorrow’s worries over in sincere Du’a.',
  },
  {
    headline: 'Soft Speech, Calm Heart',
    bodyCare: 'Avoid heavy sugary or fried foods tonight so digestion and night rest remain peaceful.',
    heartAndAdab: 'Fast with your words today: replace self-criticism or gossip with one quiet phrase of gratitude.',
  },
  {
    headline: 'Breathe Through Midday Fatigue',
    bodyCare: 'Cool water on your wrists and face during Wudu refreshes clarity when afternoon energy fades.',
    heartAndAdab: 'Every patient hour while tired is seen by Al-Latif, the Most Gentle.',
  },
  {
    headline: 'Hydration & Gratitude Rhythm',
    bodyCare: 'Keep a glass of water nearby after Iftar and take small, steady sips through the night.',
    heartAndAdab: 'Write or whisper three small blessings from today before going to sleep.',
  },
  {
    headline: 'Give Without Draining Yourself',
    bodyCare: 'Listen to your energy limits today—simple, consistent deeds outlast exhausting sprints.',
    heartAndAdab: 'A warm smile, forgiven slight, or quiet meal shared is noble Sadaqah.',
  },
  {
    headline: 'Release Yesterday’s Mistakes',
    bodyCare: 'Reset your sleep schedule tonight so waking for Suhoor feels gentle on your body.',
    heartAndAdab: 'Do not dwell on missed goals; Ramadan is a month of returning, not self-punishment.',
  },
  {
    headline: 'Crown the First Ten Days in Mercy',
    bodyCare: 'Stretch gently after Taraweeh and keep tomorrow’s Suhoor light, warm, and hydrating.',
    heartAndAdab: 'Show yourself the same mercy you ask from Ar-Rahman tonight.',
  },
];

export function getRamadanAshraLabel(status: RamadanStatus): string {
  if (status.isLastTenNights) {
    return status.isOddNight ? 'Odd Night · Seek Laylatul Qadr' : '3rd Ashra · Last 10 Nights';
  }
  if (status.ramadanDay >= 11) {
    return '2nd Ashra · Forgiveness (Maghfirah)';
  }
  return '1st Ashra · Mercy (Rahmah)';
}

export function getRamadanSelfCareGuidance(
  ramadanDay: number,
  phase: FastingProgress['phase']
): RamadanSelfCareGuidance {
  const safeIdx = Math.max(0, (Math.max(1, ramadanDay) - 1) % DAILY_RAMADAN_SELFCARE_TIPS.length);
  const daily = DAILY_RAMADAN_SELFCARE_TIPS[safeIdx];

  const phaseTip =
    phase === 'suhoor'
      ? 'Suhoor Window: Drink water slowly, eat nourishing slow-release food, and set a calm Niyyah without rushing.'
      : phase === 'iftar_golden'
      ? 'Golden Hour before Iftar: Set distractions aside, soften your heart, and ask Allah gently for everything you need.'
      : phase === 'night_vigil'
      ? 'Night Window: Rehydrate steadily, pray Taraweeh/Witr at your own peaceful pace, and protect your sleep.'
      : 'During Your Fast: Pace your energy, pause for quiet breaths when tired, and treat yourself and others with gentleness.';

  return {
    headline: daily.headline,
    bodyCare: daily.bodyCare,
    heartAndAdab: daily.heartAndAdab,
    phaseTip,
  };
}


