import { HADITH_DATABASE } from '../data/hadiths.ts';
import { ALL_ADHKAR_CATEGORIES } from '../data/adhkarData.ts';
import { ALL_NAMES_OF_ALLAH } from '../data/namesOfAllahData.ts';

export type ResponseLengthMode = 'short' | 'long';

export function isOfflineNetworkError(err: any): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!err) return false;
  const name = String(err?.name || '');
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    name === 'AbortError' ||
    name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('err_network_changed') ||
    msg.includes('timed out')
  );
}

export function isEndpointUnavailableResponse(res: Response): boolean {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html')) return true;
  return res.status === 404 || res.status === 405 || res.status === 502 || res.status === 504;
}

interface IslamicTopicGuide {
  id: string;
  title: string;
  keywords: string[];
  shortAnswer: string;
  verse?: {
    arabic: string;
    translation: string;
    reference: string;
  };
  hadith?: {
    arabic?: string;
    text: string;
    reference: string;
  };
  steps: string[];
  dua?: {
    arabic: string;
    transliteration: string;
    meaning: string;
  };
  scholarlyNote?: string;
}

const ISLAMIC_TOPIC_GUIDES: IslamicTopicGuide[] = [
  {
    id: 'salah',
    title: 'Salah, Khushu & Wudu',
    keywords: ['salah', 'prayer', 'pray', 'namaz', 'khushu', 'wudu', 'ablution', 'fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'tahajjud', 'witr', 'jumuah', 'friday', 'rakat', 'rakah', 'sujood', 'ruku', 'missed prayer', 'qada'],
    shortAnswer:
      'Salah is the direct pillar connecting your heart to Allah five times a day. Begin with calm Wudu, slow down your recitation with meaning, and linger in Sujood because you are closest to Allah while prostrating (Sahih Muslim 482).',
    verse: {
      arabic: 'وَأَقِمِ الصَّلَاةَ لِذِكْرِي',
      translation: 'And establish prayer for My remembrance.',
      reference: 'Surah Ta-Ha 20:14'
    },
    hadith: {
      arabic: 'أَقْرَبُ مَا يَكُونُ الْعَبْدُ مِنْ رَبِّهِ وَهُوَ سَاجِدٌ فَأَكْثِرُوا الدُّعَاءَ',
      text: 'The closest a servant comes to their Lord is during prostration (Sujood), so increase your supplication therein.',
      reference: 'Sahih Muslim (482)'
    },
    steps: [
      'Perform Wudu slowly as an act of spiritual renewal, knowing sins fall away with the water.',
      'Pause 10 seconds before Takbiratul Ihram to remind yourself that you are standing before Al-Malik (The King).',
      'Vary short Surahs you understand, and pause calmly between Ruku, standing, and both Sujoods (Tuma’ninah).',
      'Pray two quiet Rakahs of Tahajjud in the last third of the night or Sunnah Rawatib whenever you seek deeper closeness.'
    ],
    dua: {
      arabic: 'رَبِّ اجْعَلْنِي مُقِيمَ الصَّلَاةِ وَمِن ذُرِّيَّتِي ۚ رَبَّنَا وَتَقَبَّلْ دُعَاءِ',
      transliteration: 'Rabbij-‘alnī muqīmaṣ-ṣalāti wa min dhurriyyatī, Rabbanā wa taqabbal du‘ā’.',
      meaning: 'My Lord, make me an establisher of prayer, and from my descendants. Our Lord, accept my supplication. (Surah Ibrahim 14:40)'
    },
    scholarlyNote:
      'Minor hand placements and whether Ameen is whispered or spoken aloud reflect authentic differences across the four Sunni Madhabs—focus first on presence of heart and valid pillars.'
  },
  {
    id: 'quran',
    title: 'Quran, Memorization (Hifz) & Tajweed',
    keywords: ['quran', 'kuran', 'surah', 'ayah', 'hifz', 'memorize', 'memorise', 'tajweed', 'recite', 'recitation', 'mushaf', 'fatihah', 'kursi', 'kahf', 'mulk', 'yasin', 'baqarah', 'tafsir'],
    shortAnswer:
      'The most beloved Quran routine to Allah is one done consistently, even if small. Memorize 3–5 ayahs after Fajr, listen repeatedly to a clear Qari for Tajweed accuracy, and recite them inside your daily Sunnah prayers to lock them in.',
    verse: {
      arabic: 'وَلَقَدْ يَسَّرْنَا الْقُرْآنَ لِلذِّكْرِ فَهَلْ مِن مُّدَّكِرٍ',
      translation: 'And We have certainly made the Quran easy for remembrance, so is there any who will remember?',
      reference: 'Surah Al-Qamar 54:17'
    },
    hadith: {
      arabic: 'مَنْ قَرَأَ حَرْفًا مِنْ كِتَابِ اللَّهِ فَلَهُ بِهِ حَسَنَةٌ وَالْحَسَنَةُ بِعَشْرِ أَمْثَالِهَا',
      text: 'Whoever recites a single letter from the Book of Allah receives a good deed, and each good deed is multiplied tenfold.',
      reference: 'Jami` at-Tirmidhi (2910)'
    },
    steps: [
      'Protect a fixed 15-minute window daily (ideally right after Fajr) with one consistent Uthmani Mushaf.',
      'Listen to the verse 5 times from a steady Murattal reciter (e.g., Husary or Alafasy) before repeating aloud.',
      'Connect each memorized verse to the next by repeating the ending of Ayah 1 into the start of Ayah 2.',
      'Review yesterday’s lines and old juz portions (Muraja’ah) before adding new verses.'
    ],
    dua: {
      arabic: 'اللَّهُمَّ ارْحَمْنِي بِالْقُرْآنِ وَاجْعَلْهُ لِي إِمَامًا وَنُورًا وَهُدًى وَرَحْمَةً',
      transliteration: 'Allāhumma-rḥamnī bil-Qur’ān, waj-‘alhu lī imāman wa nūran wa hudan wa raḥmah.',
      meaning: 'O Allah, have mercy upon me through the Quran and make it my leader, light, guidance, and mercy.'
    }
  },
  {
    id: 'patience_anxiety',
    title: 'Patience (Sabr), Anxiety & Comfort in Hardship',
    keywords: ['anxiety', 'anxious', 'sad', 'stress', 'stressed', 'depressed', 'hardship', 'worry', 'worried', 'fear', 'overwhelmed', 'sabr', 'patience', 'pain', 'grief', 'lonely', 'crying', 'test', 'trial', 'ease'],
    shortAnswer:
      'With every hardship Allah promises twofold ease (Surah Ash-Sharh 94:5-6). Pour your worry into Dua, keep up Istighfar, and rest assured that Allah does not burden a soul beyond what it can bear (2:286).',
    verse: {
      arabic: 'أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ',
      translation: 'Unquestionably, by the remembrance of Allah hearts find tranquility.',
      reference: 'Surah Ar-Ra‘d 13:28'
    },
    hadith: {
      arabic: 'عَجَبًا لِأَمْرِ الْمُؤْمِنِ إِنَّ أَمْرَهُ كُلَّهُ خَيْرٌ',
      text: 'How wonderful is the affair of the believer, for all of their affairs are good: if blessed they show gratitude, and if tested they show patience—and both are good for them.',
      reference: 'Sahih Muslim (2999)'
    },
    steps: [
      'Recite "Hasbunallahu wa ni‘mal-Wakīl" calmly while exhaling tension.',
      'Recite the Prophet’s dua for anxiety (Allāhumma innī a‘ūdhu bika minal-hammi wal-ḥazan) morning and evening.',
      'Take one small practical action you can control today, then consciously hand the outcome to Allah (Tawakkul).',
      'Stay gentle with yourself and reach out to trusted loved ones or care professionals when overwhelmed.'
    ],
    dua: {
      arabic: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَأَعُوذُ بِكَ مِنَ الْعَجْزِ وَالْكَسَلِ',
      transliteration: 'Allāhumma innī a‘ūdhu bika minal-hammi wal-ḥazan, wa a‘ūdhu bika minal-‘ajzi wal-kasal.',
      meaning: 'O Allah, I seek refuge in You from anxiety and sorrow, and I seek refuge in You from weakness and laziness. (Sahih Bukhari 6369)'
    }
  },
  {
    id: 'tawbah_istighfar',
    title: 'Repentance (Tawbah), Forgiveness & Istighfar',
    keywords: ['tawbah', 'repent', 'repentance', 'sin', 'sins', 'forgive', 'forgiveness', 'istighfar', 'astaghfirullah', 'guilt', 'shame', 'mercy', 'rahmah', 'mistake'],
    shortAnswer:
      'Never despair of Allah’s mercy—He forgives all sins when a servant turns back sincerely (Surah Az-Zumar 39:53). Feel sincere regret, stop the wrong, intend never to return, and ask Allah to replace your faults with light.',
    verse: {
      arabic: 'قُلْ يَا عِبَادِيَ الَّذِينَ أَسْرَفُوا عَلَىٰ أَنفُسِهِمْ لَا تَقْنَطُوا مِن رَّحْمَةِ اللَّهِ ۚ إِنَّ اللَّهَ يَغْفِرُ الذُّنُوبَ جَمِيعًا',
      translation: 'Say, "O My servants who have transgressed against themselves, do not despair of the mercy of Allah. Indeed, Allah forgives all sins."',
      reference: 'Surah Az-Zumar 39:53'
    },
    hadith: {
      arabic: 'التَّائِبُ مِنَ الذَّنْبِ كَمَنْ لَا ذَنْبَ لَهُ',
      text: 'The one who sincerely repents from sin is like one who never sinned at all.',
      reference: 'Sunan Ibn Majah (4250)'
    },
    steps: [
      'Perform two Rakahs of Salat al-Tawbah immediately after slipping.',
      'Follow any slip with an immediate good deed—giving a little Sadaqah, saying Istighfar, or kindness to someone—as good deeds erase bad ones (11:114).',
      'If a wrong involved another person’s rights or property, gently apologize or return their right if safe and possible.',
      'Recite Sayyidul Istighfar morning and evening with certainty.'
    ],
    dua: {
      arabic: 'رَبَّنَا ظَلَمْنَا أَنفُسَنَا وَإِن لَّمْ تَغْفِرْ لَنَا وَتَرْحَمْنَا لَنَكُونَنَّ مِنَ الْخَاسِرِينَ',
      transliteration: 'Rabbanā ẓalamnā anfusanā wa in lam taghfir lanā wa tarḥamnā lanakūnanna minal-khāsirīn.',
      meaning: 'Our Lord, we have wronged ourselves, and if You do not forgive us and have mercy upon us, we will surely be among the losers. (Surah Al-A‘raf 7:23)'
    }
  },
  {
    id: 'rizq_charity',
    title: 'Halal Provision (Rizq), Zakat & Charity (Sadaqah)',
    keywords: ['rizq', 'wealth', 'money', 'job', 'work', 'business', 'halal', 'haram', 'zakat', 'sadaqah', 'charity', 'debt', 'provision', 'barakah', 'success'],
    shortAnswer:
      'True Barakah comes from lawful (Halal) earnings, gratitude, maintaining family ties, and quiet charity. Allah promises that wealth never decreases through Sadaqah (Sahih Muslim 2588), and Taqwa opens unexpected doors of provision (65:2-3).',
    verse: {
      arabic: 'وَمَن يَتَّقِ اللَّهَ يَجْعَل لَّهُ مَخْرَجًا ۝ وَيَرْزُقْهُ مِنْ حَيْثُ لَا يَحْتَسِبُ',
      translation: 'And whoever fears Allah—He will make for him a way out, and will provide for him from where he does not expect.',
      reference: 'Surah At-Talaq 65:2-3'
    },
    hadith: {
      arabic: 'مَا نَقَصَتْ صَدَقَةٌ مِنْ مَالٍ',
      text: 'Charity does not in any way decrease wealth.',
      reference: 'Sahih Muslim (2588)'
    },
    steps: [
      'Pray Fajr on time and begin work early, as the Prophet ﷺ asked Allah to bless the early mornings of his Ummah.',
      'Keep every contract and income strictly Halal—even small integrity invites lasting Barakah.',
      'Give a consistent daily or weekly Sadaqah (even a small amount, smile, or helping word) and fulfill obligatory Zakat once savings pass Nisab for one lunar year.',
      'Maintain regular Istighfar, as Surah Nuh (71:10-12) ties seeking forgiveness directly to abundant provision.'
    ],
    dua: {
      arabic: 'اللَّهُمَّ اكْفِنِي بِحَلَالِكَ عَنْ حَرَامِكَ، وَأَغْنِنِي بِفَضْلِكَ عَمَّنْ سِوَاكَ',
      transliteration: 'Allāhumma-kfinī bi-ḥalālika ‘an ḥarāmik, wa aghninī bi-faḍlika ‘amman siwāk.',
      meaning: 'O Allah, suffice me with what You have made lawful against what You have forbidden, and enrich me by Your bounty from needing anyone besides You. (Jami` at-Tirmidhi 3563)'
    }
  },
  {
    id: 'ramadan_fasting',
    title: 'Fasting (Sawm), Ramadan & Laylatul Qadr',
    keywords: ['ramadan', 'ramazan', 'fast', 'fasting', 'sawm', 'suhoor', 'sehri', 'iftar', 'laylatul qadr', 'eid', 'shawwal', 'arafah', 'ashura', 'monday', 'thursday'],
    shortAnswer:
      'Fasting trains the soul in Taqwa (God-consciousness) and self-restraint (2:183). Eat a blessed Suhoor, break your fast promptly at Maghrib with dates or water, guard your tongue, and make heartfelt Dua right before Iftar.',
    verse: {
      arabic: 'يَا أَيُّهَا الَّذِينَ آمَنُوا كُتِبَ عَلَيْكُمُ الصِّيَامُ كَمَا كُتِبَ عَلَى الَّذِينَ مِن قَبْلِكُمْ لَعَلَّكُمْ تَتَّقُونَ',
      translation: 'O you who believe, fasting is prescribed for you as it was prescribed for those before you, that you may attain Taqwa.',
      reference: 'Surah Al-Baqarah 2:183'
    },
    hadith: {
      arabic: 'مَنْ صَامَ رَمَضَانَ إِيمَانًا وَاحْتِسَابًا غُفِرَ لَهُ مَا تَقَدَّمَ مِنْ ذَنْبِهِ',
      text: 'Whoever fasts Ramadan out of sincere faith and hoping for reward from Allah will have their past sins forgiven.',
      reference: 'Sahih Bukhari (38)'
    },
    steps: [
      'Form a sincere intention (Niyyah) before Fajr for obligatory fasts.',
      'Do not skip Suhoor—even a sip of water carries blessing.',
      'Beyond Ramadan, enjoy optional Sunnah fasts on Mondays and Thursdays, the White Days (13th, 14th, 15th of the Hijri month), and the Day of Arafah.'
    ],
    dua: {
      arabic: 'اللَّهُمَّ إِنَّكَ عَفُوٌّ تُحِبُّ الْعَفْوَ فَاعْفُ عَنِّي',
      transliteration: 'Allāhumma innaka ‘Afuwwun tuḥibbul-‘afwa fa‘fu ‘annī.',
      meaning: 'O Allah, You are Most Pardoning and You love to pardon, so pardon me. (Jami` at-Tirmidhi 3513)'
    }
  },
  {
    id: 'family_character',
    title: 'Parents, Family, Marriage & Prophetic Character (Akhlaq)',
    keywords: ['parent', 'parents', 'mother', 'father', 'mom', 'dad', 'family', 'marriage', 'wife', 'husband', 'spouse', 'children', 'kids', 'anger', 'kindness', 'manners', 'akhlaq', 'friend', 'neighbor', 'brother', 'sister'],
    shortAnswer:
      'The Prophet ﷺ taught that the best among believers are those with the best character and greatest kindness toward their families (Tirmidhi 3895). Speak softly to parents, forgive quickly, and control anger with Wudu or changing posture.',
    verse: {
      arabic: 'وَقَضَىٰ رَبُّكَ أَلَّا تَعْبُدُوا إِلَّا إِيَّاهُ وَبِالْوَالِدَيْنِ إِحْسَانًا',
      translation: 'And your Lord has decreed that you worship none but Him, and that you be dutiful and kind to parents.',
      reference: 'Surah Al-Isra 17:23'
    },
    hadith: {
      arabic: 'خَيْرُكُمْ خَيْرُكُمْ لِأَهْلِهِ وَأَنَا خَيْرُكُمْ لِأَهْلِي',
      text: 'The best of you are those who are best to their families, and I am the best among you to my family.',
      reference: 'Jami` at-Tirmidhi (3895)'
    },
    steps: [
      'Lower your voice and guard against even an exasperated "Uff" when parents are tired or repetitive (17:23).',
      'When anger rises, seek refuge in Allah from Shaytan, pause silently, sit or lie down, and rinse with cool water.',
      'Show active appreciation (Shukr) inside your home—thank people for small daily acts and surprise loved ones with kind gifts.'
    ],
    dua: {
      arabic: 'رَّبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
      transliteration: 'Rabbir-ḥamhumā kamā rabbayānī ṣaghīrā.',
      meaning: 'My Lord, have mercy upon both of them as they brought me up when I was small. (Surah Al-Isra 17:24)'
    }
  },
  {
    id: 'dua_dhikr',
    title: 'Daily Duas, Morning/Evening Adhkar & Tasbih',
    keywords: ['dua', 'duas', 'supplication', 'dhikr', 'zikr', 'adhkar', 'azkar', 'tasbih', 'subhanallah', 'alhamdulillah', 'allahu akbar', 'salawat', 'durood', 'morning', 'evening', 'sleep', 'nightmare'],
    shortAnswer:
      'Consistent morning and evening Adhkar plus Salawat upon Prophet Muhammad ﷺ act as a daily shield of peace for the heart. Praise Allah first, send Salawat, ask earnestly for both Dunya and Akhirah, and repeat key phrases in sets of 33 or 100.',
    verse: {
      arabic: 'وَقَالَ رَبُّكُمُ ادْعُونِي أَسْتَجِبْ لَكُمْ',
      translation: 'And your Lord says, "Call upon Me; I will respond to you."',
      reference: 'Surah Ghafir 40:60'
    },
    hadith: {
      arabic: 'كَلِمَتَانِ خَفِيفَتَانِ عَلَى اللِّسَانِ ثَقِيلَتَانِ فِي الْمِيزَانِ حَبِيبَتَانِ إِلَى الرَّحْمَنِ: سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ',
      text: 'Two words are light on the tongue, heavy on the Scale, and beloved to the Most Merciful: SubhanAllahi wa bihamdihi, SubhanAllahil-Adheem.',
      reference: 'Sahih Bukhari (6406)'
    },
    steps: [
      'Recite Ayat al-Kursi and the 3 Quls after every obligatory prayer and before sleep.',
      'Begin every Dua by praising Allah (Alhamdulillah) and sending peace and blessings upon the Prophet ﷺ (Salawat).',
      'Use Habibi Sanctuary’s Tasbih counter to keep track of 33x SubhanAllah, 33x Alhamdulillah, 34x Allahu Akbar after Salah.'
    ],
    dua: {
      arabic: 'رَبَّنَا آتِنَا فِي الدُّنْيَا حَسَنَةً وَفِي الْآخِرَةِ حَسَنَةً وَقِنَا عَذَابَ النَّارِ',
      transliteration: 'Rabbanā ātinā fid-dunyā ḥasanatan wa fil-ākhirati ḥasanatan wa qinā ‘adhāban-nār.',
      meaning: 'Our Lord, grant us good in this world and good in the Hereafter, and protect us from the punishment of the Fire. (Surah Al-Baqarah 2:201)'
    }
  },
  {
    id: 'pillars_iman',
    title: 'Five Pillars of Islam, Iman & Allah’s Names',
    keywords: ['islam', 'muslim', 'iman', 'faith', 'shahadah', 'pillars', 'tawheed', 'allah', 'prophet', 'muhammad', 'seerah', 'sunnah', 'hajj', 'umrah', 'aqeedah', 'names of allah', 'asma'],
    shortAnswer:
      'Islam rests on five pillars—Shahadah, Salah, Zakat, fasting Ramadan, and Hajj if able—while Iman anchors the heart in belief in Allah, His angels, books, messengers, the Last Day, and divine decree (Qadr). Knowing Allah’s 99 Names deepens love and trust in Him.',
    verse: {
      arabic: 'لَيْسَ الْبِرَّ أَن تُوَلُّوا وُجُوهَكُمْ قِبَلَ الْمَشْرِقِ وَالْمَغْرِبِ وَلَٰكِنَّ الْبِرَّ مَنْ آمَنَ بِاللَّهِ وَالْيَوْمِ الْآخِرِ',
      translation: 'Righteousness is not merely turning your faces toward east or west, but true righteousness is in one who believes in Allah, the Last Day, the angels, the Book, and the prophets.',
      reference: 'Surah Al-Baqarah 2:177'
    },
    hadith: {
      arabic: 'بُنِيَ الْإِسْلَامُ عَلَى خَمْسٍ',
      text: 'Islam is built upon five pillars: testifying there is no deity worthy of worship except Allah and Muhammad is His Messenger, establishing prayer, giving Zakat, Hajj to the House, and fasting Ramadan.',
      reference: 'Sahih Bukhari (8)'
    },
    steps: [
      'Renew your Shahadah with full love and sincerity in your morning prayers.',
      'Study one Name of Allah per day (for example Ar-Rahman, Al-Wadud, Al-Latif, Al-Mujib) and call upon Him using that Name in Dua.',
      'Read small daily chapters of the Seerah (life of Prophet Muhammad ﷺ) to turn love into lived Sunnah.'
    ],
    dua: {
      arabic: 'يَا مُقَلِّبَ الْقُلُوبِ ثَبِّتْ قَلْبِي عَلَى دِينِكَ',
      transliteration: 'Yā Muqallibal-qulūb, thabbit qalbī ‘alā dīnik.',
      meaning: 'O Turner of hearts, keep my heart steadfast upon Your religion. (Jami` at-Tirmidhi 2140)'
    }
  }
];

function extractLastUserQuery(input: string): string {
  const trimmed = (input || '').trim();
  if (!trimmed) return '';
  return trimmed;
}

function scoreMatch(queryLower: string, words: string[], haystack: string): number {
  let score = 0;
  for (const w of words) {
    if (w.length < 3) continue;
    if (haystack.includes(w)) score += w.length >= 5 ? 3 : 2;
  }
  if (queryLower.length > 4 && haystack.includes(queryLower)) score += 5;
  return score;
}

export function generateOfflineIslamicResponse(
  rawQuery: string,
  responseLength: ResponseLengthMode = 'short'
): string {
  const query = extractLastUserQuery(rawQuery);
  const qLower = query.toLowerCase();
  const words = qLower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

  // Greeting check
  const isPureGreeting =
    /^(assalamu\s*alaikum|salam|salaam|as-salamu|hello|hi|hey|marhaba|good\s*(morning|evening|night))[!.\s]*$/i.test(
      query
    );

  if (isPureGreeting) {
    if (responseLength === 'short') {
      return `Wa alaikum assalam wa rahmatullahi wa barakatuh! Ask me anything about the Quran, Salah, daily Duas, Hadith, or life guidance—and switch between **Short** or **Long** answers anytime, even offline.`;
    }
    return `### Wa Alaikum Assalam wa Rahmatullahi wa Barakatuh\n\nI'm **Aliyah**, your Habibi Sanctuary Islamic Companion—ready to help right here on your device even when you are offline.\n\n**How I can help you today:**\n- **Quran & Hifz:** Memorization plans, Tajweed encouragement, and Surah reflections.\n- **Salah & Worship:** Khushu tips, Wudu renewal, Tahajjud, and fasting guidance.\n- **Authentic Duas & Adhkar:** Supplications for anxiety, gratitude, provision, and family.\n- **Short or Long Mode:** Toggle **Short** for fast everyday answers or **Long** for deeper Quran, Hadith, and step-by-step wisdom.\n\nWhat would you like to reflect on or ask about?`;
  }

  // 1. Check Names of Allah match
  const matchedName = ALL_NAMES_OF_ALLAH.find(n => {
    const t = n.transliteration.toLowerCase();
    const e = n.english.toLowerCase();
    return (
      qLower.includes(t) ||
      qLower.includes(t.replace(/^al-|^ar-|^as-|^ash-|^an-|^at-|^az-/, '')) ||
      words.some(w => w.length >= 4 && e.includes(w))
    );
  });

  // 2. Score Islamic Topic Guides
  let bestTopic: IslamicTopicGuide | null = null;
  let bestTopicScore = 0;
  for (const guide of ISLAMIC_TOPIC_GUIDES) {
    let score = 0;
    for (const kw of guide.keywords) {
      if (qLower.includes(kw)) {
        score += kw.includes(' ') ? 6 : 4;
      }
    }
    score += scoreMatch(qLower, words, `${guide.title} ${guide.shortAnswer}`.toLowerCase());
    if (score > bestTopicScore) {
      bestTopicScore = score;
      bestTopic = guide;
    }
  }

  // 3. Search bundled Hadith collection
  let bestHadith = HADITH_DATABASE[0];
  let bestHadithScore = 0;
  for (const h of HADITH_DATABASE) {
    const s = scoreMatch(qLower, words, `${h.topic} ${h.english} ${h.collection}`.toLowerCase());
    if (s > bestHadithScore) {
      bestHadithScore = s;
      bestHadith = h;
    }
  }

  // 4. Search bundled Adhkar collection
  let bestDhikr: { category: string; arabic: string; transliteration?: string; english: string; benefit: string } | null = null;
  let bestDhikrScore = 0;
  for (const cat of ALL_ADHKAR_CATEGORIES) {
    for (const item of cat.items) {
      const s = scoreMatch(qLower, words, `${cat.category} ${item.english} ${item.benefit}`.toLowerCase());
      if (s > bestDhikrScore) {
        bestDhikrScore = s;
        bestDhikr = {
          category: cat.category,
          arabic: item.arabic,
          transliteration: item.transliteration,
          english: item.english,
          benefit: item.benefit
        };
      }
    }
  }

  // Prefer topic guide if strong match
  if (bestTopic && bestTopicScore >= 4) {
    if (responseLength === 'short') {
      const refLine = bestTopic.verse
        ? `\n\n> *"${bestTopic.verse.translation}"* — **${bestTopic.verse.reference}**`
        : bestTopic.hadith
          ? `\n\n> *"${bestTopic.hadith.text}"* — **${bestTopic.hadith.reference}**`
          : '';
      return `${bestTopic.shortAnswer}${refLine}`;
    }

    const parts: string[] = [];
    parts.push(`### ${bestTopic.title}\n\n${bestTopic.shortAnswer}`);

    if (bestTopic.verse) {
      parts.push(
        `#### Quranic Guidance (${bestTopic.verse.reference})\n${bestTopic.verse.arabic}\n\n*"${bestTopic.verse.translation}"*`
      );
    }

    if (bestTopic.hadith) {
      parts.push(
        `#### Prophetic Sunnah (${bestTopic.hadith.reference})\n${bestTopic.hadith.arabic ? `${bestTopic.hadith.arabic}\n\n` : ''}*"${bestTopic.hadith.text}"*`
      );
    }

    if (bestTopic.steps.length > 0) {
      parts.push(
        `#### Practical Steps for Daily Life\n${bestTopic.steps.map(s => `- ${s}`).join('\n')}`
      );
    }

    if (bestTopic.dua) {
      parts.push(
        `#### Recommended Dua\n${bestTopic.dua.arabic}\n\n*${bestTopic.dua.transliteration}*\n\n**Meaning:** ${bestTopic.dua.meaning}`
      );
    }

    if (bestTopic.scholarlyNote) {
      parts.push(`> **Note:** ${bestTopic.scholarlyNote}`);
    }

    parts.push(`*Answered from Habibi Sanctuary's built-in offline Islamic library while disconnected.*`);
    return parts.join('\n\n');
  }

  // Name of Allah match
  if (matchedName && (qLower.includes('name') || qLower.includes('allah') || qLower.includes('al-') || qLower.includes('ar-'))) {
    if (responseLength === 'short') {
      return `**${matchedName.transliteration} (${matchedName.arabic}) — ${matchedName.english}:** ${matchedName.meaning} Call upon Allah by this Name in your Dua today.`;
    }
    return `### ${matchedName.transliteration} — ${matchedName.english}\n\n**Arabic:** ${matchedName.arabic}\n\n**Meaning:** ${matchedName.meaning}\n\n#### Reflecting on This Name\n- Remember **${matchedName.transliteration}** when making personal Dua—Allah tells us in Surah Al-A'raf (7:180): *"To Allah belong the Best Names, so invoke Him by them."*\n- Try reflecting on how seeing Allah as **${matchedName.english}** softens worry and strengthens hope.\n\n*Answered from Habibi Sanctuary's built-in offline Islamic library while disconnected.*`;
  }

  // Adhkar or Hadith strong match
  if (bestDhikr && bestDhikrScore >= bestHadithScore && bestDhikrScore >= 3) {
    if (responseLength === 'short') {
      return `From **${bestDhikr.category}**: *"${bestDhikr.english}"* ${bestDhikr.benefit}`;
    }
    return `### Authentic Dhikr — ${bestDhikr.category}\n\n${bestDhikr.arabic}\n\n${bestDhikr.transliteration ? `*${bestDhikr.transliteration}*\n\n` : ''}**Meaning:** "${bestDhikr.english}"\n\n**Spiritual Benefit:** ${bestDhikr.benefit}\n\n*Answered from Habibi Sanctuary's built-in offline Islamic library while disconnected.*`;
  }

  if (bestHadithScore >= 3) {
    if (responseLength === 'short') {
      return `In **${bestHadith.topic}** (${bestHadith.collection}), the Prophet ﷺ said: *"${bestHadith.english}"*`;
    }
    return `### Prophetic Guidance on ${bestHadith.topic}\n\n${bestHadith.arabic}\n\n*"${bestHadith.english}"*\n\n**Source:** ${bestHadith.collection} (Narrated by ${bestHadith.narrator})\n\n#### Applying This Today\n- Reflect on how this teaching shapes your intention (Niyyah), words, and kindness to those around you today.\n\n*Answered from Habibi Sanctuary's built-in offline Islamic library while disconnected.*`;
  }

  // General Islamic companion guidance when offline and no exact keyword hit
  if (responseLength === 'short') {
    return `You're currently offline, so I'm answering from Sanctuary's built-in library: start with sincere intention (Niyyah), remember Allah with **SubhanAllah, Alhamdulillah, Allahu Akbar**, and reconnect to the internet for live detailed Q&A on **"${query.slice(0, 60)}"**.`;
  }

  return `### Islamic Reflection While Offline\n\nI couldn't reach the live server right now because your device appears offline, so here is grounded guidance from **Habibi Sanctuary's built-in library**:\n\n1. **Begin with Sincere Intention (Niyyah):** *"Actions are judged by intentions, and every person will have what they intended."* (Sahih Bukhari 1)\n2. **Anchor Your Heart in Dhikr:** *"Unquestionably, by the remembrance of Allah hearts find tranquility."* (Surah Ar-Ra'd 13:28)\n3. **Ask Allah for Guidance (Istikhara / Dua):**\n   اللَّهُمَّ خِرْ لِي وَاخْتَرْ لِي\n   *"Allāhumma khir lī wakhtar lī"* — O Allah, choose and decree what is best for me.\n\nOnce you are back online, ask **"${query.slice(0, 80)}"** again—or tap **Long Answer** anytime—for a live tailored answer from Aliyah.`;
}
