import moment from 'moment-hijri';
import { getUserScopedItem, removeUserScopedItem } from '../lib/userStorage.ts';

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
  hijriMonthIdx: number;
  hijriMonthName: string;
  hijriYear: number;
  gregorianDate: Date;
  dateStr: string;
  isToday: boolean;
  isTomorrow: boolean;
  daysRemaining: number;
}

export interface SpecialIslamicDayDef {
  id: string;
  hijriMonthIdx: number; // 0 = Muharram .. 11 = Dhu al-Hijjah
  hijriDay: number;
  title: string;
  eveTitle: string;
  eveBody: string;
  morningBody: string;
  isSacredMonth?: boolean;
  isFastingRecommended?: boolean;
  suhoorBody?: string;
}

export interface UpcomingSpecialIslamicDay extends SpecialIslamicDayDef {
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

export const ISLAMIC_MONTHLY_SPECIAL_DAYS: SpecialIslamicDayDef[] = [
  // 0. Muharram (Sacred)
  {
    id: 'muharram-1',
    hijriMonthIdx: 0,
    hijriDay: 1,
    title: 'Islamic New Year (1st Muharram)',
    eveTitle: 'Islamic New Year Begins Tonight',
    eveBody: 'The sacred month of Muharram begins at sunset. Renew your intentions and welcome a blessed Hijri year.',
    morningBody: "Ras al-Sanah al-Hijriyyah Mubarak! May Allah fill this sacred month of Muharram and the new year with mercy, peace, and barakah.",
    isSacredMonth: true,
  },
  {
    id: 'muharram-9',
    hijriMonthIdx: 0,
    hijriDay: 9,
    title: "Day of Tasu'a (9th Muharram)",
    eveTitle: "Tomorrow Is the Day of Tasu'a",
    eveBody: "Make your intention tonight to fast tomorrow (9th Muharram) alongside the Day of Ashura following the Sunnah.",
    morningBody: "Today is Tasu'a (9th Muharram). Prepare your heart with dhikr, charity, and gratitude ahead of Ashura tomorrow.",
    isSacredMonth: true,
    isFastingRecommended: true,
    suhoorBody: "Suhoor Mubarak! Today is the 9th of Muharram (Tasu'a). Fasting it with Ashura follows the noble Sunnah of the Prophet.",
  },
  {
    id: 'muharram-10',
    hijriMonthIdx: 0,
    hijriDay: 10,
    title: 'Day of Ashura (10th Muharram)',
    eveTitle: 'Tomorrow Is the Day of Ashura',
    eveBody: 'Fasting Ashura expiates the minor sins of the past year. Set your intention and Suhoor alarm for tomorrow.',
    morningBody: 'Today is the blessed Day of Ashura (10th Muharram). Increase in du’a, istighfar, and kindness to your family.',
    isSacredMonth: true,
    isFastingRecommended: true,
    suhoorBody: 'Suhoor Mubarak! Today is Ashura (10th Muharram)—a greatly rewarded Sunnah fast that expiates the past year.',
  },
  // 1. Safar
  {
    id: 'safar-1',
    hijriMonthIdx: 1,
    hijriDay: 1,
    title: 'New Crescent of Safar (1st Safar)',
    eveTitle: 'The Month of Safar Begins Tonight',
    eveBody: 'Welcome the new lunar month of Safar with trust in Allah, gratitude, and renewed consistency in worship.',
    morningBody: '1st Safar Mubarak. Every day belongs to Allah—seek safety, ease, and barakah throughout this month.',
  },
  // 2. Rabi' al-Awwal
  {
    id: 'rabi1-1',
    hijriMonthIdx: 2,
    hijriDay: 1,
    title: "New Crescent of Rabi' al-Awwal (1st Rabi' al-Awwal)",
    eveTitle: "Rabi' al-Awwal Begins Tonight",
    eveBody: "Welcome Rabi' al-Awwal by sending abundant salawat upon Prophet Muhammad (peace be upon him).",
    morningBody: "1st Rabi' al-Awwal Mubarak. Spend time this month reflecting on the Seerah and living the mercy of the Sunnah.",
  },
  {
    id: 'rabi1-12',
    hijriMonthIdx: 2,
    hijriDay: 12,
    title: "12th Rabi' al-Awwal · Seerah & Salawat",
    eveTitle: "Eve of 12th Rabi' al-Awwal",
    eveBody: "Send abundant blessings upon Prophet Muhammad (peace be upon him) and reflect on his compassion, honesty, and character.",
    morningBody: "12th Rabi' al-Awwal: Pause to read from the Seerah, revive a gentle Sunnah, and send plentiful salawat today.",
  },
  // 3. Rabi' al-Thani
  {
    id: 'rabi2-1',
    hijriMonthIdx: 3,
    hijriDay: 1,
    title: "New Crescent of Rabi' al-Thani (1st Rabi' al-Thani)",
    eveTitle: "Rabi' al-Thani Begins Tonight",
    eveBody: "A fresh Hijri month begins at sunset. Ask Allah for steadfastness in prayer, Quran, and remembrance.",
    morningBody: "1st Rabi' al-Thani Mubarak. Open this month with a sincere du’a, Quran recitation, and quiet charity.",
  },
  // 4. Jumada al-Ula
  {
    id: 'jumada1-1',
    hijriMonthIdx: 4,
    hijriDay: 1,
    title: 'New Crescent of Jumada al-Ula (1st Jumada al-Ula)',
    eveTitle: 'Jumada al-Ula Begins Tonight',
    eveBody: 'The crescent of Jumada al-Ula rises. Refresh your spiritual goals for the month ahead.',
    morningBody: '1st Jumada al-Ula Mubarak. Remember the Sunnah White Days fasts coming later this month (13th–15th).',
  },
  // 5. Jumada al-Akhirah
  {
    id: 'jumada2-1',
    hijriMonthIdx: 5,
    hijriDay: 1,
    title: 'New Crescent of Jumada al-Akhirah (1st Jumada al-Akhirah)',
    eveTitle: 'Jumada al-Akhirah Begins Tonight',
    eveBody: 'With Jumada al-Akhirah beginning, the sacred month of Rajab and the road to Ramadan draw near.',
    morningBody: '1st Jumada al-Akhirah Mubarak. Build gentle habits of fasting, night prayer, and daily Quran.',
  },
  // 6. Rajab (Sacred)
  {
    id: 'rajab-1',
    hijriMonthIdx: 6,
    hijriDay: 1,
    title: 'Start of Sacred Month of Rajab (1st Rajab)',
    eveTitle: 'The Sacred Month of Rajab Begins Tonight',
    eveBody: 'Rajab is one of the four sacred months. Honor it by guarding your heart, avoiding harm, and increasing good deeds.',
    morningBody: '1st Rajab Mubarak! O Allah, bless us in Rajab and Sha’ban and allow us to reach Ramadan in peace and faith.',
    isSacredMonth: true,
  },
  {
    id: 'rajab-27',
    hijriMonthIdx: 6,
    hijriDay: 27,
    title: "Al-Isra' wal-Mi'raj Commemoration (27th Rajab)",
    eveTitle: "Night of 27th Rajab · Isra' & Mi'raj Reflection",
    eveBody: 'Reflect on the miraculous Night Journey and the gift of the five daily prayers bestowed upon this Ummah.',
    morningBody: "27th Rajab: Renew your care for the five daily prayers—the believer's direct meeting with Allah each day.",
    isSacredMonth: true,
  },
  // 7. Sha'ban
  {
    id: 'shaban-1',
    hijriMonthIdx: 7,
    hijriDay: 1,
    title: "Start of Sha'ban (1st Sha'ban)",
    eveTitle: "The Month of Sha'ban Begins Tonight",
    eveBody: "Ramadan is just one lunar month away. Sha'ban is a treasured month for voluntary fasting, Quran, and seeking forgiveness.",
    morningBody: "1st Sha'ban Mubarak! Complete any missed fasts, soften your heart, and prepare joyfully for Ramadan.",
  },
  {
    id: 'shaban-15',
    hijriMonthIdx: 7,
    hijriDay: 15,
    title: "Mid-Sha'ban Reflection (15th Sha'ban)",
    eveTitle: "Night of Mid-Sha'ban (15th Sha'ban)",
    eveBody: 'Clear your heart of grudges, forgive others for the sake of Allah, and turn to Him in sincere istighfar and du’a.',
    morningBody: "15th Sha'ban (also the 3rd White Day): Half a month until Ramadan. Keep your heart light with forgiveness and dhikr.",
  },
  // 8. Ramadan
  {
    id: 'ramadan-1',
    hijriMonthIdx: 8,
    hijriDay: 1,
    title: 'Ramadan Mubarak (1st Ramadan)',
    eveTitle: 'The Blessed Month of Ramadan Begins Tonight',
    eveBody: 'The gates of mercy open at sunset. Set your Niyyah for fasting, prepare for Suhoor, and welcome Taraweeh.',
    morningBody: 'Ramadan Mubarak! May Allah accept your fasts, prayers, Quran recitation, and every whispered du’a.',
  },
  {
    id: 'ramadan-17',
    hijriMonthIdx: 8,
    hijriDay: 17,
    title: '17th Ramadan · Reflection on Badr & Reliance',
    eveTitle: 'Eve of 17th Ramadan',
    eveBody: 'Remember the steadfastness and heartfelt du’a of the companions on the 17th of Ramadan.',
    morningBody: '17th Ramadan: Place complete trust in Allah’s help and strengthen your energy as the Last Ten Nights approach.',
  },
  {
    id: 'ramadan-21',
    hijriMonthIdx: 8,
    hijriDay: 21,
    title: '21st Ramadan · First Odd Night (Laylatul Qadr)',
    eveTitle: 'Tonight Is the 21st Night of Ramadan',
    eveBody: 'The Last Ten Nights begin tonight. Seek Laylatul Qadr with Qiyam, Quran, charity, and sincere du’a for pardon.',
    morningBody: '21st Ramadan: Stay gentle and rested today so your heart is awake for worship during these blessed last nights.',
  },
  {
    id: 'ramadan-23',
    hijriMonthIdx: 8,
    hijriDay: 23,
    title: '23rd Ramadan · Odd Night (Seek Laylatul Qadr)',
    eveTitle: 'Tonight Is the 23rd Night of Ramadan',
    eveBody: 'An odd night of the Last Ten Nights—better than a thousand months if it is Laylatul Qadr. Recite Allahumma innaka afuwwun.',
    morningBody: '23rd Ramadan: Keep dhikr close on your tongue and renew your intentions for tonight’s prayers.',
  },
  {
    id: 'ramadan-25',
    hijriMonthIdx: 8,
    hijriDay: 25,
    title: '25th Ramadan · Odd Night (Seek Laylatul Qadr)',
    eveTitle: 'Tonight Is the 25th Night of Ramadan',
    eveBody: 'Pause the noise tonight and seek Laylatul Qadr through heartfelt prayer, Quran, and quiet sadaqah.',
    morningBody: '25th Ramadan: Remember to plan your Zakat al-Fitr and hold onto gratitude in the closing days of Ramadan.',
  },
  {
    id: 'ramadan-27',
    hijriMonthIdx: 8,
    hijriDay: 27,
    title: '27th Ramadan · Odd Night (Seek Laylatul Qadr)',
    eveTitle: 'Tonight Is the 27th Night of Ramadan',
    eveBody: 'One of the most hoped-for nights for Laylatul Qadr. Dedicate quiet time to prayer, Quran, charity, and forgiveness.',
    morningBody: '27th Ramadan: Continue your steadfastness—the final nights of Ramadan are precious until the last sunset.',
  },
  {
    id: 'ramadan-29',
    hijriMonthIdx: 8,
    hijriDay: 29,
    title: '29th Ramadan · Final Odd Night of Ramadan',
    eveTitle: 'Tonight Is the 29th Night of Ramadan',
    eveBody: 'The last odd night of Ramadan—ask Allah to accept the entire month and write you among the forgiven.',
    morningBody: '29th Ramadan: Ensure Zakat al-Fitr is fulfilled before Eid prayer and prepare to watch for the Shawwal crescent.',
  },
  // 9. Shawwal
  {
    id: 'shawwal-1',
    hijriMonthIdx: 9,
    hijriDay: 1,
    title: 'Eid al-Fitr Mubarak (1st Shawwal)',
    eveTitle: 'Eid al-Fitr Eve · Takbeerat Begin',
    eveBody: 'Taqabbal Allahu minna wa minkum! Confirm Zakat al-Fitr and prepare joyfully for tomorrow’s Eid prayer.',
    morningBody: 'Eid al-Fitr Mubarak! Fasting is prohibited today—eat an odd number of dates before prayer and celebrate in gratitude.',
  },
  {
    id: 'shawwal-2',
    hijriMonthIdx: 9,
    hijriDay: 2,
    title: '6 Sunnah Fasts of Shawwal Open (2nd Shawwal)',
    eveTitle: 'Six Fasts of Shawwal Begin Tomorrow',
    eveBody: 'Whoever fasts Ramadan and follows it with six days of Shawwal is rewarded as if they fasted the entire year.',
    morningBody: 'The Shawwal fasting window is now open! You may fast any 6 days this month, consecutively or spaced apart.',
    isFastingRecommended: true,
    suhoorBody: 'Suhoor Mubarak! Begin your 6 Sunnah fasts of Shawwal today—paired with Ramadan, it carries the reward of fasting a full year.',
  },
  // 10. Dhu al-Qi'dah (Sacred)
  {
    id: 'dhulqadah-1',
    hijriMonthIdx: 10,
    hijriDay: 1,
    title: "Start of Sacred Month of Dhu al-Qi'dah (1st Dhu al-Qi'dah)",
    eveTitle: "The Sacred Month of Dhu al-Qi'dah Begins Tonight",
    eveBody: "Dhu al-Qi'dah opens three consecutive sacred months. Honor it with extra patience, prayer, and charity.",
    morningBody: "1st Dhu al-Qi'dah Mubarak! Prepare your heart gently—the blessed Ten Days of Dhu al-Hijjah are one month away.",
    isSacredMonth: true,
  },
  // 11. Dhu al-Hijjah (Sacred)
  {
    id: 'dhulhijjah-1',
    hijriMonthIdx: 11,
    hijriDay: 1,
    title: 'First 10 Days of Dhu al-Hijjah Begin (1st Dhu al-Hijjah)',
    eveTitle: 'The Best 10 Days of the Year Begin Tonight',
    eveBody: 'No righteous deeds are more beloved to Allah than those done in the first ten days of Dhu al-Hijjah. Increase in Takbeer, Tahleel, and fasting.',
    morningBody: '1st Dhu al-Hijjah Mubarak! Fill these ten sacred days with dhikr, Quran, charity, and sincere repentance.',
    isSacredMonth: true,
    isFastingRecommended: true,
    suhoorBody: 'Suhoor Mubarak! The best 10 days of the year begin today (1st Dhu al-Hijjah). Fasting them carries immense reward.',
  },
  {
    id: 'dhulhijjah-8',
    hijriMonthIdx: 11,
    hijriDay: 8,
    title: 'Day of Tarwiyah (8th Dhu al-Hijjah)',
    eveTitle: 'Tomorrow Is the Day of Tarwiyah',
    eveBody: 'Hajj begins tomorrow. Make intention to fast Tarwiyah and increase in Takbeer ahead of the Day of Arafah.',
    morningBody: '8th Dhu al-Hijjah (Day of Tarwiyah): Pray for the pilgrims heading to Mina and prepare your du’a list for Arafah tomorrow.',
    isSacredMonth: true,
    isFastingRecommended: true,
    suhoorBody: 'Suhoor Mubarak! Today is the Day of Tarwiyah (8th Dhu al-Hijjah), one day before the blessed Day of Arafah.',
  },
  {
    id: 'dhulhijjah-9',
    hijriMonthIdx: 11,
    hijriDay: 9,
    title: 'Day of Arafah (9th Dhu al-Hijjah)',
    eveTitle: 'Tomorrow Is the Blessed Day of Arafah',
    eveBody: 'For non-pilgrims, fasting the Day of Arafah expiates the minor sins of the past year and the coming year. Prepare your du’a list tonight.',
    morningBody: 'Day of Arafah Mubarak! The best du’a is the du’a of Arafah—keep your tongue busy with La ilaha illallah, Takbeer, and heartfelt prayers.',
    isSacredMonth: true,
    isFastingRecommended: true,
    suhoorBody: 'Suhoor Mubarak! Today is the Day of Arafah (9th Dhu al-Hijjah)—fasting it expiates two years of minor sins (for non-pilgrims).',
  },
  {
    id: 'dhulhijjah-10',
    hijriMonthIdx: 11,
    hijriDay: 10,
    title: 'Eid al-Adha Mubarak (10th Dhu al-Hijjah)',
    eveTitle: 'Eid al-Adha Eve · Increase in Takbeer',
    eveBody: 'Tomorrow is Eid al-Adha, the Day of Sacrifice. Continue reciting Takbeerat and prepare for Eid prayer.',
    morningBody: 'Eid al-Adha Mubarak! Taqabbal Allahu minna wa minkum. Fasting is prohibited today—share joy, prayers, and charity.',
    isSacredMonth: true,
  },
  {
    id: 'dhulhijjah-11',
    hijriMonthIdx: 11,
    hijriDay: 11,
    title: '1st Day of Tashreeq (11th Dhu al-Hijjah)',
    eveTitle: 'Days of Tashreeq Continue Tomorrow',
    eveBody: 'Remember to continue reciting the Takbeer after every obligatory prayer during the Days of Tashreeq.',
    morningBody: '11th Dhu al-Hijjah (Day of Tashreeq): Days of eating, drinking, and remembering Allah—fasting is prohibited today.',
    isSacredMonth: true,
  },
  {
    id: 'dhulhijjah-12',
    hijriMonthIdx: 11,
    hijriDay: 12,
    title: '2nd Day of Tashreeq (12th Dhu al-Hijjah)',
    eveTitle: '2nd Day of Tashreeq Tomorrow',
    eveBody: 'Keep the spirit of gratitude and Takbeer alive after each obligatory prayer.',
    morningBody: '12th Dhu al-Hijjah (Day of Tashreeq): Continue dhikr and Takbeer in gratitude—fasting is prohibited today.',
    isSacredMonth: true,
  },
  {
    id: 'dhulhijjah-13',
    hijriMonthIdx: 11,
    hijriDay: 13,
    title: '3rd Day of Tashreeq (13th Dhu al-Hijjah)',
    eveTitle: 'Final Day of Tashreeq Tomorrow',
    eveBody: 'Tomorrow is the 13th of Dhu al-Hijjah (final Day of Tashreeq). Fasting is prohibited tomorrow; White Days fasting begins on the 14th.',
    morningBody: '13th Dhu al-Hijjah (Final Day of Tashreeq): Recite Takbeer until Asr. Note: fasting is prohibited today and resumes tomorrow (14th).',
    isSacredMonth: true,
  },
];

/**
 * Returns upcoming special days across the next `monthsAhead` Hijri months (sorted chronologically).
 */
export function getUpcomingSpecialIslamicDays(monthsAhead = 4): UpcomingSpecialIslamicDay[] {
  const today = moment().startOf('day');
  const results: UpcomingSpecialIslamicDay[] = [];
  const baseMonth = moment().iDate(1).startOf('day');

  for (let offset = 0; offset < Math.max(1, monthsAhead); offset++) {
    const monthCursor = baseMonth.clone().add(offset, 'iMonth');
    const hMonthIdx = monthCursor.iMonth();
    const hYear = monthCursor.iYear();
    const hMonthName = HIJRI_MONTH_NAMES[hMonthIdx] || 'Islamic Month';

    const defs = ISLAMIC_MONTHLY_SPECIAL_DAYS.filter((d) => d.hijriMonthIdx === hMonthIdx);
    for (const def of defs) {
      const m = moment().iYear(hYear).iMonth(hMonthIdx).iDate(def.hijriDay).startOf('day');
      if (m.iMonth() !== hMonthIdx || m.iDate() !== def.hijriDay) continue;
      const daysRemaining = m.diff(today, 'days');
      if (daysRemaining < 0) continue;

      results.push({
        ...def,
        hijriMonthName: hMonthName,
        hijriYear: hYear,
        gregorianDate: m.toDate(),
        dateStr: m.clone().locale('en').format('ddd, MMM D, YYYY'),
        isToday: daysRemaining === 0,
        isTomorrow: daysRemaining === 1,
        daysRemaining,
      });
    }
  }

  results.sort((a, b) => a.gregorianDate.getTime() - b.gregorianDate.getTime());
  return results;
}

/**
 * Calculates upcoming White Days (13th, 14th, 15th of the Hijri month) across 3 upcoming Hijri months.
 */
export function getUpcomingWhiteDays(): {
  currentMonthDays: WhiteDayInfo[];
  nextMonthDays: WhiteDayInfo[];
  followingMonthDays: WhiteDayInfo[];
  nextUpcomingDay: WhiteDayInfo | null;
  currentHijriDay: number;
  currentHijriMonthName: string;
  isWithin3DaysOrActive: boolean;
} {
  const now = moment();
  const baseMonth = moment().iDate(1).startOf('day');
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
      hijriMonthIdx: hMonthIdx,
      hijriMonthName: HIJRI_MONTH_NAMES[hMonthIdx],
      hijriYear: hYear,
      gregorianDate: gregDate,
      dateStr: m.clone().locale('en').format('ddd, MMM D, YYYY'),
      isToday: daysRemaining === 0,
      isTomorrow: daysRemaining === 1,
      daysRemaining
    };
  };

  const buildMonthDays = (offset: number): WhiteDayInfo[] => {
    const cursor = baseMonth.clone().add(offset, 'iMonth');
    const mIdx = cursor.iMonth();
    const mYear = cursor.iYear();
    return [13, 14, 15].map((hDay) => {
      const m = moment().iYear(mYear).iMonth(mIdx).iDate(hDay);
      return formatDayInfo(m, hDay, mIdx, mYear);
    });
  };

  const currentMonthDays = buildMonthDays(0);
  const nextMonthDays = buildMonthDays(1);
  const followingMonthDays = buildMonthDays(2);

  // Find the next upcoming White Day (either today or in future)
  const allDays = [...currentMonthDays, ...nextMonthDays, ...followingMonthDays];
  const nextUpcomingDay = allDays.find(d => d.daysRemaining >= 0) || currentMonthDays[0];

  // 3 days before start is the 10th of the Hijri month (13 - 3 = 10).
  // The widget is active during 10, 11, 12, 13, 14, 15, and disappears on day 16.
  const isWithin3DaysOrActive = currentHijriDay >= 10 && currentHijriDay <= 15;

  return {
    currentMonthDays,
    nextMonthDays,
    followingMonthDays,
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
    isForced = getUserScopedItem('force-ramadan-mode') === 'true';
    const exitedYear = getUserScopedItem('sanctuary_ramadan_exited_year');
    if (isActualRamadan && exitedYear && exitedYear !== String(currentHijriYear)) {
      removeUserScopedItem('sanctuary_ramadan_exited_year');
      removeUserScopedItem('sanctuary_user_exited_ramadan');
    } else if (isActualRamadan && exitedYear === String(currentHijriYear)) {
      exitedThisRamadanYear = true;
    }
  }

  const isRamadanActive = isForced || (isActualRamadan && !exitedThisRamadanYear);
  const isEidAlFitr = !isRamadanActive && currentHijriMonthIdx === 9 && currentHijriDay <= 3;
  const shawwalDay = currentHijriMonthIdx === 9 ? currentHijriDay : 0;
  const isShawwalSixWindow = currentHijriMonthIdx === 9 && currentHijriDay >= 2 && currentHijriDay <= 29;

  const savedPreviewDay =
    typeof window !== 'undefined' ? Number(getUserScopedItem('ramadan-current-day') || '0') : 0;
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


