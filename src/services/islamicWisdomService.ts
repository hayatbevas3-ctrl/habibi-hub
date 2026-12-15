import { 
  collection, 
  getDocs, 
  doc, 
  addDoc,
  setDoc, 
  deleteDoc, 
  updateDoc,
  runTransaction,
  onSnapshot, 
  query, 
  orderBy, 
  serverTimestamp,
  increment,
  arrayUnion,
  arrayRemove,
  db
} from '../lib/sanctuaryStore.ts';
import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import { handleFirestoreError, OperationType } from '../lib/utils.ts';
import { AdminConfigService } from './adminConfigService.ts';
import { resolveStorageUid } from '../lib/userStorage.ts';

export interface WisdomComment {
  id: string;
  teachingId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  userRole?: string;
  text: string;
  parentCommentId?: string;
  replyToUser?: string;
  likesCount: number;
  likedBy?: string[];
  createdAt: string;
}

export interface TeachingLikerPreview {
  uid: string;
  name: string;
  photoURL?: string;
}

export interface IslamicTeachingItem {
  id: string;
  title: string;
  imageUrl: string;
  category: 'hadith_pearls' | 'quran_insights' | 'akhlaq_character' | 'daily_reminders' | 'prophetic_sunnah' | 'spirituality';
  categoryLabel?: string;
  arabicText?: string;
  arabic?: string;
  content: string;
  scholarOrSource?: string;
  scholar?: string;
  featured?: boolean;
  isVisible?: boolean;
  likes?: number;
  likedBy?: string[];
  recentLikers?: TeachingLikerPreview[];
  sharesCount?: number;
  views?: number;
  commentsCount?: number;
  createdAt: string;
  addedBy?: string;
}

export const ISLAMIC_IMAGE_PRESETS = [
  { label: '🕌 Mosque Minarets', url: 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000' },
  { label: '🕋 Sacred Kaaba', url: 'https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&q=80&w=1000' },
  { label: '📜 Quran Manuscript', url: 'https://images.unsplash.com/photo-1609599006353-e629aaabfeae?auto=format&fit=crop&q=80&w=1000' },
  { label: '🌿 Tranquil Mountain', url: 'https://images.unsplash.com/photo-1507413245164-6160d8298b31?auto=format&fit=crop&q=80&w=1000' },
  { label: '✨ Sacred Arch & Lantern', url: 'https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&q=80&w=1000' },
  { label: '🌅 Golden Fajr Dawn', url: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&q=80&w=1000' },
  { label: '🌙 Crescent & Stars', url: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&q=80&w=1000' },
  { label: '💧 Pure Stream', url: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&q=80&w=1000' }
];

/**
 * Compress an image file to a lightweight data URL for Firestore direct storage
 */
export function compressImageFile(file: File, maxWidth = 1200, quality = 0.85): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selected file is not an image'));
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        // Try WebP first for optimal compression, fallback to JPEG
        try {
          const webpData = canvas.toDataURL('image/webp', quality);
          if (webpData && webpData.startsWith('data:image/webp')) {
            resolve(webpData);
            return;
          }
        } catch {}
        const jpegData = canvas.toDataURL('image/jpeg', quality);
        resolve(jpegData || (e.target?.result as string));
      };
      img.onerror = () => resolve(e.target?.result as string);
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Built-in starter collection of Sacred Islamic Wisdom & Teachings
export const DEFAULT_ISLAMIC_TEACHINGS: IslamicTeachingItem[] = [
  {
    id: 'wisdom_sahih_muslim_2739',
    title: 'Supplication for Continual Blessing & Well-Being (Sahih Muslim 2739)',
    imageUrl: 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000',
    category: 'hadith_pearls',
    categoryLabel: 'Hadith Pearls',
    arabicText: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنْ زَوَالِ نِعْمَتِكَ، وَتَحَوُّلِ عَافِيَتِكَ، وَفُجَاءَةِ نِقْمَتِكَ، وَجَمِيعِ سَخَطِكَ',
    content: 'The Messenger of Allah (ﷺ) used to supplicate: "O Allah, I seek refuge in You from the cessation of Your blessings, the turning away of Your good health and safety, the suddenness of Your punishment, and all of Your displeasure." (Sahih Muslim 2739)',
    scholarOrSource: 'Sahih Muslim (2739) • Abdullah bin Umar',
    featured: true,
    isVisible: true,
    likes: 780,
    views: 3420,
    createdAt: new Date('2026-01-01').toISOString()
  },
  {
    id: 'wisdom_kindness_creation',
    title: 'Mercy Towards All Living Creatures',
    imageUrl: 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000',
    category: 'prophetic_sunnah',
    categoryLabel: 'Prophetic Sunnah',
    arabicText: 'الرَّاحِمُونَ يَرْحَمُهُمُ الرَّحْمَنُ ارْحَمُوا مَنْ فِي الأَرْضِ يَرْحَمْكُمْ مَنْ فِي السَّمَاءِ',
    content: 'The Prophet Muhammad (ﷺ) said: "The merciful will be shown mercy by the Most Merciful. Be merciful to those on the earth, and the One in the heavens will have mercy upon you." (Sunan al-Tirmidhi 1924)',
    scholarOrSource: 'Sunan al-Tirmidhi (Sahih)',
    featured: true,
    isVisible: true,
    likes: 342,
    views: 1820,
    createdAt: new Date('2026-01-01').toISOString()
  },
  {
    id: 'wisdom_patience_sabr',
    title: 'The Light of Patience (Sabr) in Trials',
    imageUrl: 'https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&q=80&w=1000',
    category: 'quran_insights',
    categoryLabel: 'Quranic Insights',
    arabicText: 'إِنَّمَا يُوَفَّى الصَّابِرُونَ أَجْرَهُم بِغَيْرِ حِسَابٍ',
    content: 'Allah says: "Only those who are patient shall receive their reward in full, without reckoning." (Surah Az-Zumar, 39:10). Sabr is not passive resignation; it is radiant composure and active resilience while holding fast to trust in Allah.',
    scholarOrSource: 'Surah Az-Zumar (39:10)',
    featured: true,
    likes: 512,
    views: 2950,
    createdAt: new Date('2026-01-05').toISOString()
  },
  {
    id: 'wisdom_sincerity_ikhlas',
    title: 'Purity of Intention: The Heart of Every Deed',
    imageUrl: 'https://images.unsplash.com/photo-1609599006353-e629aaabfeae?auto=format&fit=crop&q=80&w=1000',
    category: 'spirituality',
    categoryLabel: 'Inner Spirituality',
    arabicText: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى',
    content: 'Ibn al-Qayyim remarked: "Deeds without sincerity (Ikhlas) and without following the Sunnah are like a traveler who fills his pouch with dust; it burdens him yet brings no nourishment."',
    scholarOrSource: 'Imam Ibn al-Qayyim al-Jawziyya',
    featured: true,
    likes: 428,
    views: 2100,
    createdAt: new Date('2026-01-10').toISOString()
  },
  {
    id: 'wisdom_beautiful_character',
    title: 'The Heaviest Thing on the Scale: Noble Character (Husn al-Khuluq)',
    imageUrl: 'https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&q=80&w=1000',
    category: 'akhlaq_character',
    categoryLabel: 'Akhlaq & Character',
    arabicText: 'مَا مِنْ شَيْءٍ أَثْقَلُ فِي مِيزَانِ الْمُؤْمِنِ يَوْمَ الْقِيَامَةِ مِنْ حُسْنِ الْخُلُقِ',
    content: 'Nothing is heavier on the scale of a believer on the Day of Judgment than good manners and a beautiful character. A gentle word, forgiving a brother, smiling at strangers, and swallowing anger elevate ranks exponentially.',
    scholarOrSource: 'Hadith Sahih (Al-Tirmidhi)',
    featured: false,
    likes: 298,
    views: 1450,
    createdAt: new Date('2026-01-15').toISOString()
  },
  {
    id: 'wisdom_gratitude_shukr',
    title: 'The Key to Increase: Gratitude in Every Condition',
    imageUrl: 'https://images.unsplash.com/photo-1507413245164-6160d8298b31?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'لَئِن شَكَرْتُمْ لَأَزِيدَنَّكُمْ',
    content: '"If you are grateful, I will surely increase you [in favor]." (Surah Ibrahim 14:7). When you thank Allah for the breath in your lungs, the water in your glass, and the faith in your heart, unseen doors of peace and barakah swing wide open.',
    scholarOrSource: 'Surah Ibrahim (14:7)',
    featured: false,
    likes: 389,
    views: 1720,
    createdAt: new Date('2026-01-20').toISOString()
  },
  {
    id: 'wisdom_hadith_seeking_knowledge',
    title: 'The Sacred Path: Seeking Beneficial Knowledge',
    imageUrl: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&q=80&w=1000',
    category: 'hadith_pearls',
    categoryLabel: 'Hadith Pearls',
    arabicText: 'مَنْ سَلَكَ طَرِيقًا يَلْتَمِسُ فِيهِ عِلْمًا سَهَّلَ اللَّهُ لَهُ بِهِ طَرِيقًا إِلَى الْجَنَّةِ',
    content: 'The Messenger of Allah (ﷺ) said: "Whoever takes a path upon which he seeks knowledge, Allah makes the path to Paradise easy for him." (Sahih Muslim 2699)',
    scholarOrSource: 'Sahih Muslim',
    featured: true,
    likes: 620,
    views: 3100,
    createdAt: new Date('2026-01-25').toISOString()
  },
  {
    id: 'wisdom_dua_yunus',
    title: 'Supplication of Prophet Yunus: Relief from Calamity & Darkness',
    imageUrl: 'https://images.unsplash.com/photo-1507413245164-6160d8298b31?auto=format&fit=crop&q=80&w=1000',
    category: 'hadith_pearls',
    categoryLabel: 'Prophetic Duas',
    arabicText: 'لَّا إِلَٰهَ إِلَّا أَنتَ سُبْحَانَكَ إِنِّي كُنتُ مِنَ الظَّالِمِينَ',
    content: 'The Prophet Muhammad (ﷺ) said: "The supplication of Dhun-Noon (Yunus) when he called upon Allah in the belly of the whale: \'There is no deity except You; exalted are You! Indeed, I have been of the wrongdoers.\' No Muslim ever calls upon Allah with these words for any distress or matter, except that Allah answers him." (Jami` at-Tirmidhi 3505)',
    scholarOrSource: 'Jami` at-Tirmidhi (3505) • Sa\'d bin Abi Waqqas',
    featured: true,
    isVisible: true,
    likes: 890,
    views: 4200,
    createdAt: new Date('2026-02-01').toISOString()
  },
  {
    id: 'wisdom_sayyidul_istighfar',
    title: 'Sayyidul Istighfar: The Master of Forgiveness',
    imageUrl: 'https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&q=80&w=1000',
    category: 'spirituality',
    categoryLabel: 'Sacred Supplications',
    arabicText: 'اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَهَ إِلَّا أَنْتَ، خَلَقْتَنِي وَأَنَا عَبْدُكَ، وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوءُ لَكَ بِذَنْبِي فَاغْفِرْ لِي فَإِنَّهُ لَا يَغْفِرُ الذُّنُوبَ إِلَّا أَنْتَ',
    content: 'The Prophet (ﷺ) said: "The most superior way of asking for forgiveness from Allah is Sayyidul Istighfar. Whoever says it during the day with firm faith and dies before evening will be among the people of Paradise; and whoever says it at night with firm faith and dies before morning will be among the people of Paradise." (Sahih Bukhari 6306)',
    scholarOrSource: 'Sahih Bukhari (6306) • Shaddad bin Aws',
    featured: true,
    isVisible: true,
    likes: 1120,
    views: 5800,
    createdAt: new Date('2026-02-05').toISOString()
  },
  {
    id: 'wisdom_dua_anxiety_relief',
    title: 'Prophetic Shield: Refuge from Grief, Anxiety & Debt',
    imageUrl: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Heart Comfort Duas',
    arabicText: 'اللَّهُمَّ إِنِّي أَعُوذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ، وَالْعَجْزِ وَالْكَسَلِ، وَالْبُخْلِ وَالْجُبْنِ، وَضَلَعِ الدَّيْنِ، وَغَلَبَةِ الرِّجَالِ',
    content: 'Anas ibn Malik reported: The Messenger of Allah (ﷺ) used to frequently make this supplication: "O Allah, I seek refuge in You from anxiety and grief, from helplessness and laziness, from miserliness and cowardice, from the burden of debt, and from being overpowered by people." (Sahih Bukhari 6369)',
    scholarOrSource: 'Sahih Bukhari (6369) • Anas bin Malik',
    featured: true,
    isVisible: true,
    likes: 950,
    views: 4670,
    createdAt: new Date('2026-02-10').toISOString()
  },
  {
    id: 'wisdom_dua_is_worship',
    title: 'The Essence of Faith: Dua is the Core of Worship',
    imageUrl: 'https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&q=80&w=1000',
    category: 'hadith_pearls',
    categoryLabel: 'Hadith Pearls',
    arabicText: 'الدُّعَاءُ هُوَ الْعِبَادَةُ ، ثُمَّ قَرَأَ : {وَقَالَ رَبُّكُمُ ادْعُونِي أَسْتَجِبْ لَكُمْ}',
    content: 'The Prophet (ﷺ) said: "Supplication (Dua) is the very essence of worship," then he recited the verse: "And your Lord says: Call upon Me; I will respond to you." (Surah Ghafir 40:60). Never underestimate your quietest whisper to the Creator.',
    scholarOrSource: 'Sunan Abi Dawud (1479) • An-Nu\'man bin Bashir',
    featured: false,
    isVisible: true,
    likes: 670,
    views: 3200,
    createdAt: new Date('2026-02-15').toISOString()
  },
  {
    id: 'daily_reminder_ayah_kursi_salah',
    title: 'Daily Protection: Ayah al-Kursi After Every Obligatory Prayer',
    imageUrl: 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'مَنْ قَرَأَ آيَةَ الْكُرْسِيِّ دُبُرَ كُلِّ صَلَاةٍ مَكْتُوبَةٍ لَمْ يَمْنَعْهُ مِنْ دُخُولِ الْجَنَّةِ إِلَّا أَنْ يَمُوتَ',
    content: 'The Messenger of Allah (ﷺ) said: "Whoever recites Ayah al-Kursi immediately after each prescribed prayer, nothing stands between him and entering Paradise except death." Keep this two-minute habit after Fajr, Dhuhr, Asr, Maghrib, and Isha.',
    scholarOrSource: 'Sunan an-Nasa\'i al-Kubra (9928) • Sahih',
    featured: true,
    isVisible: true,
    likes: 845,
    views: 4120,
    createdAt: new Date('2026-03-01').toISOString()
  },
  {
    id: 'daily_reminder_surah_mulk_night',
    title: 'Nightly Shield: Never Sleep Before Reciting Surah Al-Mulk',
    imageUrl: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'إِنَّ سُورَةً مِنَ الْقُرْآنِ ثَلَاثُونَ آيَةً شَفَعَتْ لِرَجُلٍ حَتَّى غُفِرَ لَهُ وَهِيَ تَبَارَكَ الَّذِي بِيَدِهِ الْمُلْكُ',
    content: 'The Prophet (ﷺ) said: "There is a Surah in the Quran of thirty verses that interceded for a man until his sins were forgiven — it is Tabarakalladhi bi-yadihil-Mulk (Surah Al-Mulk)." Make it your nightly light before closing your eyes.',
    scholarOrSource: 'Jami` at-Tirmidhi (2891) • Abu Hurairah',
    featured: false,
    isVisible: true,
    likes: 760,
    views: 3580,
    createdAt: new Date('2026-03-02').toISOString()
  },
  {
    id: 'daily_reminder_morning_evening_shield',
    title: 'Morning & Evening Armor: In the Name of Allah Nothing Can Harm',
    imageUrl: 'https://images.unsplash.com/photo-1507413245164-6160d8298b31?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ',
    content: 'Recite three times every morning and three times every evening: "In the Name of Allah, with whose Name nothing on earth or in heaven can cause harm, and He is the All-Hearing, All-Knowing." Nothing sudden will overtake you by Allah\'s permission.',
    scholarOrSource: 'Sunan Abi Dawud (5088) • Uthman ibn Affan (RA)',
    featured: false,
    isVisible: true,
    likes: 710,
    views: 3310,
    createdAt: new Date('2026-03-03').toISOString()
  },
  {
    id: 'daily_reminder_guard_fajr_asr',
    title: 'Promise of Al-Bardayn: Guard Fajr and Asr at Their Prime Times',
    imageUrl: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'مَنْ صَلَّى الْبَرْدَيْنِ دَخَلَ الْجَنَّةَ',
    content: 'The Messenger of Allah (ﷺ) said: "Whoever prays the two cool prayers (Fajr and Asr) consistently will enter Paradise." Protect your dawn awakening and your busy afternoon transition — angels gather and testify at both hours.',
    scholarOrSource: 'Sahih al-Bukhari (574) • Abu Musa al-Ash\'ari',
    featured: false,
    isVisible: true,
    likes: 640,
    views: 2890,
    createdAt: new Date('2026-03-04').toISOString()
  },
  {
    id: 'daily_reminder_istighfar_doors',
    title: 'Daily Istighfar: The Key That Opens Relief and Sustenance',
    imageUrl: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'أَسْتَغْفِرُ اللَّهَ الْعَظِيمَ وَأَتُوبُ إِلَيْهِ',
    content: '"Whoever persists in seeking Allah\'s forgiveness, Allah will appoint for him a way out of every distress, a relief from every anxiety, and provide for him from where he never imagined." Aim for 100 moments of Istighfar scattered through your day.',
    scholarOrSource: 'Sunan Abi Dawud (1518) • Ibn Abbas (RA)',
    featured: true,
    isVisible: true,
    likes: 915,
    views: 4410,
    createdAt: new Date('2026-03-05').toISOString()
  },
  {
    id: 'daily_reminder_duha_charity_joints',
    title: 'Morning Sunnah: Two Rak\'ahs of Salat ad-Duha',
    imageUrl: 'https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'وَيُجْزِئُ مِنْ ذَلِكَ رَكْعَتَانِ يَرْكَعُهُمَا مِنَ الضُّحَى',
    content: 'Every morning, charity is due upon each of the 360 joints of your body. The Prophet (ﷺ) taught that two quiet Rak\'ahs of Salat ad-Duha after sunrise fulfill that gratitude in full.',
    scholarOrSource: 'Sahih Muslim (720) • Abu Dharr (RA)',
    featured: false,
    isVisible: true,
    likes: 590,
    views: 2640,
    createdAt: new Date('2026-03-06').toISOString()
  },
  {
    id: 'daily_reminder_subhanallah_bihamdihi',
    title: '100x Light on the Tongue: Forgiveness Like Sea Foam',
    imageUrl: 'https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'سُبْحَانَ اللَّهِ وَبِحَمْدِهِ، سُبْحَانَ اللَّهِ الْعَظِيمِ',
    content: 'The Prophet (ﷺ) said: "Whoever says SubhanAllahi wa bihamdihi (Glory and praise be to Allah) one hundred times a day will have his sins forgiven even if they are as abundant as the foam of the sea." Takes under 90 seconds.',
    scholarOrSource: 'Sahih al-Bukhari (6405) • Abu Hurairah (RA)',
    featured: false,
    isVisible: true,
    likes: 730,
    views: 3450,
    createdAt: new Date('2026-03-07').toISOString()
  },
  {
    id: 'daily_reminder_guard_tongue',
    title: 'Mindful Speech: Speak Goodness or Choose Peaceful Silence',
    imageUrl: 'https://images.unsplash.com/photo-1507413245164-6160d8298b31?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'مَنْ كَانَ يُؤْمِنُ بِاللَّهِ وَالْيَوْمِ الْآخِرِ فَلْيَقُلْ خَيْرًا أَوْ لِيَصْمُتْ',
    content: 'Before sending a message or speaking in frustration today, pause for three seconds and recall: "Whoever believes in Allah and the Last Day should speak what is good or remain silent." Protect your peace and your book of deeds.',
    scholarOrSource: 'Sahih al-Bukhari (6018) & Sahih Muslim (47)',
    featured: false,
    isVisible: true,
    likes: 615,
    views: 2790,
    createdAt: new Date('2026-03-08').toISOString()
  },
  {
    id: 'daily_reminder_friday_kahf_salawat',
    title: 'Jumu\'ah Light: Surah Al-Kahf & Abundant Salawat Upon the Prophet ﷺ',
    imageUrl: 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'اللَّهُمَّ صَلِّ وَسَلِّمْ عَلَى نَبِيِّنَا مُحَمَّدٍ',
    content: 'Send abundant peace and blessings upon the Messenger of Allah (ﷺ) every day — especially from Thursday Maghrib through Friday sunset — and illuminate your week from Friday to Friday with Surah Al-Kahf and an unmissed Dua before Maghrib.',
    scholarOrSource: 'Al-Mustadrak & Sunan Abi Dawud (1047)',
    featured: false,
    isVisible: true,
    likes: 685,
    views: 3120,
    createdAt: new Date('2026-03-09').toISOString()
  },
  {
    id: 'daily_reminder_honor_parents',
    title: 'Everyday Gate to Jannah: Check On and Honor Your Parents',
    imageUrl: 'https://images.unsplash.com/photo-1564769625905-50e93615e769?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'وَقُل رَّبِّ ارْحَمْهُمَا كَمَا رَبَّيَانِي صَغِيرًا',
    content: 'Call, hug, assist, or make heartfelt Dua for your mother and father today ("My Lord, have mercy upon them as they raised me when I was small"). If they have passed away, send Sadaqah and prayers for their elevated station.',
    scholarOrSource: 'Surah Al-Isra (17:24) & Sahih Muslim (2551)',
    featured: false,
    isVisible: true,
    likes: 790,
    views: 3680,
    createdAt: new Date('2026-03-10').toISOString()
  },
  {
    id: 'daily_reminder_smile_secret_charity',
    title: 'Effortless Sadaqah: A Warm Smile & Secret Generosity',
    imageUrl: 'https://images.unsplash.com/photo-1532012197267-da84d127e765?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'تَبَسُّمُكَ فِي وَجْهِ أَخِيكَ لَكَ صَدَقَةٌ',
    content: 'Charity never diminishes wealth. Whether it is a kind smile, clearing harm from someone\'s path, encouraging a tired coworker, or giving quietly so the left hand knows not what the right hand gave, brighten someone\'s day today.',
    scholarOrSource: 'Jami` at-Tirmidhi (1956) & Sahih Muslim (2588)',
    featured: false,
    isVisible: true,
    likes: 560,
    views: 2490,
    createdAt: new Date('2026-03-11').toISOString()
  },
  {
    id: 'daily_reminder_tasbih_fatimah_sleep',
    title: 'Bedtime Gift of Strength: Tasbih Fatimah & Sleeping With Wudu',
    imageUrl: 'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'سُبْحَانَ اللَّهِ (٣٣) • الْحَمْدُ لِلَّهِ (٣٣) • اللَّهُ أَكْبَرُ (٣٤)',
    content: 'When Fatimah (RA) felt exhausted from daily responsibilities, the Prophet (ﷺ) gifted her something better than a servant: saying SubhanAllah 33x, Alhamdulillah 33x, and Allahu Akbar 34x before sleep. Sleep in purity and wake renewed.',
    scholarOrSource: 'Sahih al-Bukhari (6318) • Ali ibn Abi Talib (RA)',
    featured: false,
    isVisible: true,
    likes: 675,
    views: 2980,
    createdAt: new Date('2026-03-12').toISOString()
  },
  {
    id: 'daily_reminder_dua_unseen_brother',
    title: 'Angel\'s Ameen: Make Sincere Dua for Someone in Secret Today',
    imageUrl: 'https://images.unsplash.com/photo-1609599006353-e629aaabfeae?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'دَعْوَةُ الْمَرْءِ الْمُسْلِمِ لِأَخِيهِ بِظَهْرِ الْغَيْبِ مُسْتَجَابَةٌ',
    content: 'The Messenger of Allah (ﷺ) said: "The supplication of a Muslim for his brother or sister in their absence is answered. At his head stands an appointed angel; whenever he prays good for them, the angel says: \'Ameen, and may you have the very same.\'"',
    scholarOrSource: 'Sahih Muslim (2733) • Abu Darda (RA)',
    featured: false,
    isVisible: true,
    likes: 630,
    views: 2810,
    createdAt: new Date('2026-03-13').toISOString()
  },
  {
    id: 'daily_reminder_bismillah_home_barakah',
    title: 'Bless Your Threshold: Enter Home With Bismillah & Salam',
    imageUrl: 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000',
    category: 'daily_reminders',
    categoryLabel: 'Daily Reminders',
    arabicText: 'بِسْمِ اللَّهِ وَلَجْنَا، وَبِسْمِ اللَّهِ خَرَجْنَا، وَعَلَى اللَّهِ رَبِّنَا تَوَكَّلْنَا',
    content: 'When you mention Allah upon entering your home and greet your household with As-Salamu Alaykum (even if the house is empty, saying As-Salamu Alayna wa ala Ibadillahis-Salihin), Shaytan finds neither lodging nor share in your meal, and serenity fills the rooms.',
    scholarOrSource: 'Sahih Muslim (2018) & Sunan Abi Dawud (5096)',
    featured: false,
    isVisible: true,
    likes: 545,
    views: 2420,
    createdAt: new Date('2026-03-14').toISOString()
  }
];

const LOCAL_STORAGE_KEY = 'sanctuary_islamic_teachings_v1';
const DELETED_TEACHINGS_KEY = 'sanctuary_deleted_teachings_ids_v1';

export class IslamicWisdomService {
  /**
   * Get set of permanently deleted teaching IDs
   */
  static getDeletedTeachingIds(): Set<string> {
    try {
      const saved = localStorage.getItem(DELETED_TEACHINGS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return new Set(parsed);
        }
      }
    } catch (e) {}
    return new Set();
  }

  /**
   * Mark teaching as permanently deleted
   */
  static markTeachingAsDeleted(teachingId: string): void {
    try {
      const current = this.getDeletedTeachingIds();
      current.add(teachingId);
      localStorage.setItem(DELETED_TEACHINGS_KEY, JSON.stringify(Array.from(current)));
    } catch (e) {}
  }

  /**
   * Get cached teachings from localStorage
   */
  static getLocalTeachings(): IslamicTeachingItem[] {
    const deletedIds = this.getDeletedTeachingIds();
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const filtered = parsed.filter(t => t && t.id && !deletedIds.has(t.id));
          const existingIds = new Set(filtered.map(t => t.id));
          const missingDefaults = DEFAULT_ISLAMIC_TEACHINGS.filter(
            def => !deletedIds.has(def.id) && !existingIds.has(def.id)
          );
          if (missingDefaults.length > 0) {
            const merged = [...filtered, ...missingDefaults];
            this.saveLocalTeachings(merged);
            return merged;
          }
          return filtered;
        }
      }
    } catch (e) {
      console.warn("Failed to read local islamic teachings:", e);
    }
    return DEFAULT_ISLAMIC_TEACHINGS.filter(t => !deletedIds.has(t.id));
  }

  /**
   * Save teachings to localStorage
   */
  static saveLocalTeachings(teachings: IslamicTeachingItem[]): void {
    try {
      const deletedIds = this.getDeletedTeachingIds();
      const filtered = teachings.filter(t => !deletedIds.has(t.id));
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(filtered));
    } catch (e) {
      console.warn("Failed to save local islamic teachings:", e);
    }
  }

  /**
   * Realtime subscription to Firestore `islamic_teachings` and `informational_cards` collection
   */
  static subscribeToTeachings(callback: (teachings: IslamicTeachingItem[]) => void): () => void {
    const local = this.getLocalTeachings();
    callback(local);

    let unsubscribe: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      if (!fbUser) return;
      try {
        const colRef = collection(db, 'islamic_teachings');
        unsubscribe = onSnapshot(colRef, (snapshot) => {
          const deletedIds = this.getDeletedTeachingIds();
          const firestoreList: IslamicTeachingItem[] = [];
          const seenIds = new Set<string>();

          snapshot.forEach((docSnap) => {
            if (deletedIds.has(docSnap.id)) return;
            const data = docSnap.data();
            const teachingId = docSnap.id;
            seenIds.add(teachingId);

            let parsedCreatedAt = new Date().toISOString();
            if (data.createdAt) {
              if (typeof data.createdAt === 'string') {
                parsedCreatedAt = data.createdAt;
              } else if (data.createdAt.toDate) {
                parsedCreatedAt = data.createdAt.toDate().toISOString();
              }
            }

            const likedBy = Array.isArray(data.likedBy) ? data.likedBy : [];
            const recentLikers: TeachingLikerPreview[] = Array.isArray(data.recentLikers)
              ? data.recentLikers.filter((l: any) => l && typeof l.uid === 'string')
              : [];
            firestoreList.push({
              id: teachingId,
              title: data.title || 'Sacred Islamic Teaching',
              imageUrl: data.imageUrl || 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000',
              category: data.category || 'spirituality',
              categoryLabel: data.categoryLabel || this.getCategoryLabel(data.category || 'spirituality'),
              arabicText: data.arabicText || data.arabic || '',
              arabic: data.arabicText || data.arabic || '',
              content: data.content || '',
              scholarOrSource: data.scholarOrSource || data.scholar || 'Islamic Classical Tradition',
              scholar: data.scholarOrSource || data.scholar || 'Islamic Classical Tradition',
              featured: !!data.featured,
              isVisible: data.isVisible !== false,
              likes: Math.max(Number(data.likesCount || data.likes || 0), likedBy.length),
              likedBy,
              recentLikers,
              sharesCount: Number(data.sharesCount || data.shares || 0),
              commentsCount: Number(data.commentsCount || 0),
              views: data.views || 0,
              createdAt: parsedCreatedAt,
              addedBy: data.addedBy || 'Admin'
            });
          });

          const defaultsToAdd = DEFAULT_ISLAMIC_TEACHINGS.filter(
            def => !deletedIds.has(def.id) && !seenIds.has(def.id)
          );

          const combined = [...firestoreList, ...defaultsToAdd];

          combined.sort((a, b) => {
            if (a.featured && !b.featured) return -1;
            if (!a.featured && b.featured) return 1;
            const timeA = new Date(a.createdAt || 0).getTime();
            const timeB = new Date(b.createdAt || 0).getTime();
            return timeB - timeA;
          });

          this.saveLocalTeachings(combined);
          callback(combined);

          try {
            window.dispatchEvent(new CustomEvent('sanctuary_teachings_synced', {
              detail: { count: combined.length }
            }));
          } catch (e) {}
        }, (error) => {
          console.warn("Firestore islamic_teachings subscription fallback:", error);
          callback(this.getLocalTeachings());
        });
      } catch (e) {
        console.warn("Error setting up islamic_teachings listener:", e);
      }
    });

    return () => {
      if (unsubscribe) unsubscribe();
      unsubAuth();
    };
  }

  private static isCallerAdmin(): boolean {
    if (auth.currentUser && AdminConfigService.isAdminUser(auth.currentUser)) {
      return true;
    }
    return false;
  }

  /**
   * Update an existing Islamic teaching card in Firestore & local cache (Admin action)
   * Realtime propagation to all user home screens instantly
   */
  static async updateTeaching(
    teachingId: string, 
    data: Partial<IslamicTeachingItem>, 
    adminName?: string
  ): Promise<{ success: boolean; error?: string }> {
    if (!this.isCallerAdmin()) {
      return { success: false, error: 'Only Sanctuary administrators may modify shared wisdom cards.' };
    }
    if (!teachingId) {
      return { success: false, error: 'Invalid teaching ID.' };
    }

    const currentLocal = this.getLocalTeachings();
    const existingIndex = currentLocal.findIndex(t => t.id === teachingId);
    const existing = existingIndex >= 0 ? currentLocal[existingIndex] : null;

    const category = data.category || existing?.category || 'daily_reminders';
    const categoryLabel = data.categoryLabel || this.getCategoryLabel(category);

    const updatedItem: IslamicTeachingItem = {
      ...(existing || {
        id: teachingId,
        title: '',
        imageUrl: '',
        content: '',
        createdAt: new Date().toISOString(),
        likes: 0,
        views: 0
      }),
      ...data,
      category,
      categoryLabel,
      arabicText: data.arabicText !== undefined ? data.arabicText : (data.arabic !== undefined ? data.arabic : existing?.arabicText || ''),
      arabic: data.arabicText !== undefined ? data.arabicText : (data.arabic !== undefined ? data.arabic : existing?.arabic || ''),
      scholarOrSource: data.scholarOrSource !== undefined ? data.scholarOrSource : (data.scholar !== undefined ? data.scholar : existing?.scholarOrSource || ''),
      scholar: data.scholarOrSource !== undefined ? data.scholarOrSource : (data.scholar !== undefined ? data.scholar : existing?.scholar || '')
    };

    // 1. Update local cache immediately
    let nextLocal: IslamicTeachingItem[];
    if (existingIndex >= 0) {
      nextLocal = [...currentLocal];
      nextLocal[existingIndex] = updatedItem;
    } else {
      nextLocal = [updatedItem, ...currentLocal];
    }
    this.saveLocalTeachings(nextLocal);

    // 2. Write to Firestore `islamic_teachings` collection (and mirror to `informational_cards`)
    try {
      const docRef = doc(db, 'islamic_teachings', teachingId);
      await setDoc(docRef, {
        ...updatedItem,
        updatedAt: serverTimestamp(),
        updatedBy: adminName || 'Admin'
      }, { merge: true });

      // Mirror to informational_cards collection
      try {
        const infoDocRef = doc(db, 'informational_cards', teachingId);
        await setDoc(infoDocRef, {
          ...updatedItem,
          updatedAt: serverTimestamp(),
          updatedBy: adminName || 'Admin'
        }, { merge: true });
      } catch (err) {}

      // 3. Dispatch global browser event for immediate same-session view sync
      window.dispatchEvent(new CustomEvent('islamic_teachings_updated', {
        detail: { teaching: updatedItem }
      }));

      return { success: true };
    } catch (e: any) {
      console.warn("Firestore update fallback to local cache:", e);
      window.dispatchEvent(new CustomEvent('islamic_teachings_updated', {
        detail: { teaching: updatedItem }
      }));
      return { success: true };
    }
  }

  /**
   * Delete ALL custom/admin-posted teachings from Firestore and reset to defaults
   */
  static async deleteAllCustomTeachings(): Promise<{ success: boolean; deletedCount: number }> {
    if (!this.isCallerAdmin()) {
      return { success: false, deletedCount: 0 };
    }
    let count = 0;
    try {
      const colRef = collection(db, 'islamic_teachings');
      const snapshot = await getDocs(colRef);
      const deletePromises: Promise<any>[] = [];

      snapshot.forEach(d => {
        count++;
        this.markTeachingAsDeleted(d.id);
        deletePromises.push(deleteDoc(doc(db, 'islamic_teachings', d.id)));
      });

      await Promise.allSettled(deletePromises);

      localStorage.removeItem(LOCAL_STORAGE_KEY);
      this.saveLocalTeachings(DEFAULT_ISLAMIC_TEACHINGS);

      return { success: true, deletedCount: count };
    } catch (e) {
      console.error("Error deleting all custom teachings:", e);
      return { success: false, deletedCount: count };
    }
  }

  /**
   * Add a single Islamic teaching (Admin action)
   */
  static async addTeaching(data: Partial<IslamicTeachingItem>, adminName?: string): Promise<{ success: boolean; id: string; error?: string }> {
    if (!this.isCallerAdmin()) {
      return { success: false, id: '', error: 'Only Sanctuary administrators may publish shared wisdom cards.' };
    }
    if (!data.title?.trim() || !data.content?.trim()) {
      return { success: false, id: '', error: 'Please enter a title and teaching content.' };
    }

    const teachingId = `teaching_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const category = data.category || 'daily_reminders';

    const newItem: IslamicTeachingItem = {
      id: teachingId,
      title: data.title.trim(),
      imageUrl: data.imageUrl?.trim() || 'https://images.unsplash.com/photo-1542810634-71277d95dcbb?auto=format&fit=crop&q=80&w=1000',
      category,
      categoryLabel: data.categoryLabel || this.getCategoryLabel(category),
      arabicText: data.arabicText?.trim() || '',
      content: data.content.trim(),
      scholarOrSource: data.scholarOrSource?.trim() || 'Sacred Tradition',
      featured: !!data.featured,
      likes: 0,
      views: 0,
      createdAt: new Date().toISOString(),
      addedBy: adminName || 'Super Admin'
    };

    // 1. Update local storage
    const currentLocal = this.getLocalTeachings();
    const updated = [newItem, ...currentLocal];
    this.saveLocalTeachings(updated);

    // 2. Write to Firestore
    try {
      const docRef = doc(db, 'islamic_teachings', teachingId);
      await setDoc(docRef, {
        ...newItem,
        createdAt: serverTimestamp()
      });
      return { success: true, id: teachingId };
    } catch (e: any) {
      console.warn("Saved to local storage, Firestore write fallback:", e);
      return { success: true, id: teachingId };
    }
  }

  /**
   * Bulk add multiple teachings / picture cards
   */
  static async bulkAddTeachings(
    items: Array<{ title: string; imageUrl?: string; content: string; category?: any; scholarOrSource?: string; arabicText?: string }>,
    adminName?: string
  ): Promise<{ success: boolean; addedCount: number; errors: string[] }> {
    let addedCount = 0;
    const errors: string[] = [];

    for (const item of items) {
      if (!item.title || !item.content) continue;
      const res = await this.addTeaching({
        title: item.title,
        imageUrl: item.imageUrl,
        content: item.content,
        category: item.category || 'daily_reminders',
        scholarOrSource: item.scholarOrSource,
        arabicText: item.arabicText
      }, adminName);

      if (res.success) {
        addedCount++;
      } else if (res.error) {
        errors.push(res.error);
      }
    }

    return {
      success: addedCount > 0,
      addedCount,
      errors
    };
  }

  /**
   * Delete a teaching permanently (Admin action)
   */
  static async deleteTeaching(teachingId: string): Promise<boolean> {
    if (!this.isCallerAdmin()) return false;
    // 1. Mark as permanently deleted
    this.markTeachingAsDeleted(teachingId);

    // 2. Remove from local storage
    const current = this.getLocalTeachings();
    const next = current.filter(t => t.id !== teachingId);
    this.saveLocalTeachings(next);

    // 3. Remove from Firestore
    try {
      const docRef = doc(db, 'islamic_teachings', teachingId);
      await deleteDoc(docRef);
      return true;
    } catch (e) {
      console.warn("Firestore delete fallback, deleted locally and blacklist recorded:", e);
      return true;
    }
  }

  /**
   * Toggle Featured status
   */
  static async toggleFeatured(teachingId: string, currentFeatured: boolean): Promise<boolean> {
    if (!this.isCallerAdmin()) return false;
    const nextFeatured = !currentFeatured;
    const current = this.getLocalTeachings();
    const updated = current.map(t => t.id === teachingId ? { ...t, featured: nextFeatured } : t);
    this.saveLocalTeachings(updated);

    try {
      const docRef = doc(db, 'islamic_teachings', teachingId);
      await setDoc(docRef, { featured: nextFeatured, updatedAt: serverTimestamp() }, { merge: true });
      return true;
    } catch (e) {
      console.warn("Firestore featured toggle fallback:", e);
      return true;
    }
  }

  /**
   * Toggle Visibility status (Admin control)
   */
  static async toggleVisibility(teachingId: string, currentVisible: boolean): Promise<boolean> {
    if (!this.isCallerAdmin()) return false;
    const nextVisible = !currentVisible;
    const current = this.getLocalTeachings();
    const updated = current.map(t => t.id === teachingId ? { ...t, isVisible: nextVisible } : t);
    this.saveLocalTeachings(updated);

    try {
      const docRef = doc(db, 'islamic_teachings', teachingId);
      await setDoc(docRef, { isVisible: nextVisible, updatedAt: serverTimestamp() }, { merge: true });
      return true;
    } catch (e) {
      console.warn("Firestore visibility toggle fallback:", e);
      return true;
    }
  }

  /**
   * Record a view on an Islamic wisdom teaching card
   */
  static async recordView(teachingId: string): Promise<void> {
    if (!teachingId) return;
    try {
      const current = this.getLocalTeachings();
      const updated = current.map(t =>
        t.id === teachingId ? { ...t, views: (t.views || 0) + 1 } : t
      );
      this.saveLocalTeachings(updated);

      try {
        await updateDoc(doc(db, 'islamic_teachings', teachingId), {
          views: increment(1)
        });
      } catch {
        try {
          await updateDoc(doc(db, 'informational_cards', teachingId), {
            views: increment(1)
          });
        } catch {}
      }
    } catch {}
  }

  /**
   * Toggle like on an Islamic teaching card (shared with fellow users in Firestore)
   */
  static async toggleLikeTeaching(
    teachingId: string,
    user?: any
  ): Promise<{ liked: boolean; likesCount: number }> {
    const uid = resolveStorageUid(user || auth.currentUser) || (!auth.currentUser ? localStorage.getItem('guest_user_id') : null) || 'guest';
    const userName = (user?.displayName || auth.currentUser?.displayName || 'Sanctuary Seeker').slice(0, 80);
    const photoURL = user?.photoURL || auth.currentUser?.photoURL || undefined;

    let added = false;
    let nextLikesCount = 0;

    const current = this.getLocalTeachings();
    const updated = current.map(t => {
      if (t.id !== teachingId) return t;
      const existingLikedBy = Array.isArray(t.likedBy) ? t.likedBy : [];
      const has = existingLikedBy.includes(uid);
      added = !has;
      const nextLikedBy = has ? existingLikedBy.filter(id => id !== uid) : [...existingLikedBy, uid];
      const existingLikers = (Array.isArray(t.recentLikers) ? t.recentLikers : []).filter(l => l.uid !== uid);
      const nextLikers = has
        ? existingLikers.slice(0, 50)
        : [{ uid, name: userName, ...(photoURL ? { photoURL } : {}) }, ...existingLikers].slice(0, 50);
      nextLikesCount = Math.max(0, nextLikedBy.length);
      return {
        ...t,
        likedBy: nextLikedBy,
        recentLikers: nextLikers,
        likes: nextLikesCount
      };
    });
    this.saveLocalTeachings(updated);
    window.dispatchEvent(new CustomEvent('islamic_teachings_updated'));

    if (auth.currentUser) {
      const ref = doc(db, 'islamic_teachings', teachingId);
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const d = snap.data();
          const remoteLikedBy: string[] = Array.isArray(d.likedBy) ? [...d.likedBy] : [];
          const has = remoteLikedBy.includes(uid);
          const nextLikedBy = has ? remoteLikedBy.filter(id => id !== uid) : Array.from(new Set([...remoteLikedBy, uid]));
          const remoteLikers: TeachingLikerPreview[] = Array.isArray(d.recentLikers)
            ? d.recentLikers.filter((l: any) => l && l.uid !== uid)
            : [];
          const nextLikers = has
            ? remoteLikers.slice(0, 50)
            : [{ uid, name: userName, ...(photoURL ? { photoURL } : {}) }, ...remoteLikers].slice(0, 50);
          tx.update(ref, {
            likedBy: nextLikedBy,
            recentLikers: nextLikers,
            likes: nextLikedBy.length,
            likesCount: nextLikedBy.length,
            updatedAt: serverTimestamp()
          });
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `islamic_teachings/${teachingId}`);
      }
    }

    return { liked: added, likesCount: nextLikesCount };
  }

  /**
   * Increment shared share counter for a teaching card
   */
  static async recordShare(teachingId: string): Promise<void> {
    if (!teachingId) return;
    const current = this.getLocalTeachings();
    const updated = current.map(t =>
      t.id === teachingId ? { ...t, sharesCount: (t.sharesCount || 0) + 1 } : t
    );
    this.saveLocalTeachings(updated);
    window.dispatchEvent(new CustomEvent('islamic_teachings_updated'));

    if (auth.currentUser) {
      try {
        await updateDoc(doc(db, 'islamic_teachings', teachingId), {
          sharesCount: increment(1),
          shares: increment(1),
          updatedAt: serverTimestamp()
        });
      } catch {}
    }
  }

  /**
   * Share an Islamic teaching card directly to Noor Talk Community Feed
   */
  static async shareTeachingToNoor(
    teaching: IslamicTeachingItem,
    user: any,
    reflectionNote?: string
  ): Promise<{ success: boolean; postId?: string; error?: string }> {
    const uid = user?.uid || auth.currentUser?.uid;
    if (!uid || !auth.currentUser) {
      return { success: false, error: 'Please sign in to share to Noor Talk.' };
    }
    const note = reflectionNote?.trim();
    const arabic = teaching.arabicText || teaching.arabic;
    const source = teaching.scholarOrSource || teaching.scholar || 'Islamic Classical Tradition';
    const content = [
      note ? `${note}\n` : '',
      `📜 ${teaching.title}`,
      arabic ? `\n${arabic}\n` : '',
      teaching.content,
      `— ${source}`
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 7500);

    try {
      const postRef = await addDoc(collection(db, 'posts'), {
        userId: uid,
        user: user?.displayName || auth.currentUser.displayName || 'Sanctuary Seeker',
        content,
        caption: teaching.categoryLabel || 'Prophetic Wisdom',
        category: 'Hadith Wisdom',
        privacy: 'public',
        time: serverTimestamp(),
        supportCount: 0,
        reconsiderCount: 0,
        viewsCount: 0,
        sharesCount: 0,
        userVotes: {},
        comments: [],
        isFlagged: false,
        approved: true,
        image: teaching.imageUrl || null,
        bgStyle: 'emerald'
      });
      await this.recordShare(teaching.id);
      return { success: true, postId: postRef.id };
    } catch (err: any) {
      handleFirestoreError(err, OperationType.CREATE, 'posts');
      return { success: false, error: err?.message || 'Could not post to Noor Talk.' };
    }
  }

  static getLocalComments(teachingId: string): WisdomComment[] {
    try {
      const raw = localStorage.getItem(`sanctuary_wisdom_comments_${teachingId}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private static saveLocalComments(teachingId: string, comments: WisdomComment[]): void {
    try {
      localStorage.setItem(`sanctuary_wisdom_comments_${teachingId}`, JSON.stringify(comments));
      const updated = this.getLocalTeachings().map(t =>
        t.id === teachingId ? { ...t, commentsCount: comments.length } : t
      );
      this.saveLocalTeachings(updated);
    } catch {}
  }

  static subscribeToComments(teachingId: string, callback: (comments: WisdomComment[]) => void): () => void {
    if (!teachingId) {
      callback([]);
      return () => {};
    }

    const initialLocal = this.getLocalComments(teachingId);
    callback(initialLocal);

    let unsub: (() => void) | null = null;
    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (unsub) {
        unsub();
        unsub = null;
      }
      if (!fbUser) return;
      try {
        const q = query(collection(db, 'islamic_teachings', teachingId, 'comments'), orderBy('createdAt', 'asc'));
        unsub = onSnapshot(q, (snapshot) => {
          const remoteList: WisdomComment[] = [];
          snapshot.forEach((docSnap) => {
            const d = docSnap.data();
            remoteList.push({
              id: docSnap.id,
              teachingId,
              userId: d.userId || 'seeker',
              userName: d.userName || 'Sanctuary Seeker',
              userAvatar: d.userAvatar || undefined,
              userRole: d.userRole || undefined,
              text: d.text || '',
              parentCommentId: d.parentCommentId || undefined,
              replyToUser: d.replyToUser || undefined,
              likesCount: Number(d.likesCount || 0),
              likedBy: Array.isArray(d.likedBy) ? d.likedBy : [],
              createdAt: d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : (d.createdAt || new Date().toISOString())
            });
          });
          const mergedMap = new Map<string, WisdomComment>();
          this.getLocalComments(teachingId).forEach(c => mergedMap.set(c.id, c));
          remoteList.forEach(c => mergedMap.set(c.id, c));
          const merged = Array.from(mergedMap.values()).sort(
            (a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)
          );
          this.saveLocalComments(teachingId, merged);
          callback(merged);
        }, () => {
          callback(this.getLocalComments(teachingId));
        });
      } catch {
        callback(initialLocal);
      }
    });

    return () => {
      if (unsub) unsub();
      unsubAuth();
    };
  }

  static async addComment(
    teachingId: string,
    payload: { text: string; user?: any; parentCommentId?: string; replyToUser?: string }
  ): Promise<WisdomComment | null> {
    const cleanText = payload.text?.trim();
    if (!teachingId || !cleanText) return null;

    const uid = resolveStorageUid(payload.user || auth.currentUser) || (!auth.currentUser ? localStorage.getItem('guest_user_id') : null) || `guest_${Date.now()}`;
    const userName = payload.user?.displayName || auth.currentUser?.displayName || 'Sanctuary Seeker';
    const userAvatar = payload.user?.photoURL || auth.currentUser?.photoURL || undefined;
    const isAdmin = AdminConfigService.isAdminUser(payload.user || auth.currentUser);
    const commentId = `wc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const commentObj: WisdomComment = {
      id: commentId,
      teachingId,
      userId: uid,
      userName,
      userAvatar,
      userRole: isAdmin ? 'Admin' : (payload.user?.role || 'Seeker'),
      text: cleanText.slice(0, 2000),
      parentCommentId: payload.parentCommentId,
      replyToUser: payload.replyToUser,
      likesCount: 0,
      likedBy: [],
      createdAt: new Date().toISOString()
    };

    const nextLocal = [...this.getLocalComments(teachingId), commentObj];
    this.saveLocalComments(teachingId, nextLocal);

    if (auth.currentUser) {
      try {
        await setDoc(doc(db, 'islamic_teachings', teachingId, 'comments', commentId), {
          teachingId,
          userId: auth.currentUser.uid,
          userName,
          ...(userAvatar ? { userAvatar } : {}),
          ...(commentObj.userRole ? { userRole: commentObj.userRole } : {}),
          text: commentObj.text,
          ...(payload.parentCommentId ? { parentCommentId: payload.parentCommentId } : {}),
          ...(payload.replyToUser ? { replyToUser: payload.replyToUser } : {}),
          likesCount: 0,
          likedBy: [],
          createdAt: serverTimestamp()
        });
        await updateDoc(doc(db, 'islamic_teachings', teachingId), {
          commentsCount: increment(1)
        }).catch(() => {});
      } catch {}
    }

    return commentObj;
  }

  static async reactToComment(teachingId: string, commentId: string, userId?: string): Promise<void> {
    const uid = resolveStorageUid(userId || auth.currentUser) || (!auth.currentUser ? localStorage.getItem('guest_user_id') : null) || 'guest';
    let added = false;
    const updated = this.getLocalComments(teachingId).map(c => {
      if (c.id !== commentId) return c;
      const list = c.likedBy || [];
      const has = list.includes(uid);
      added = !has;
      const nextList = has ? list.filter(id => id !== uid) : [...list, uid];
      return {
        ...c,
        likedBy: nextList,
        likesCount: Math.max(0, (c.likesCount || 0) + (has ? -1 : 1))
      };
    });
    this.saveLocalComments(teachingId, updated);

    if (auth.currentUser) {
      try {
        await updateDoc(doc(db, 'islamic_teachings', teachingId, 'comments', commentId), {
          likedBy: added ? arrayUnion(uid) : arrayRemove(uid),
          likesCount: increment(added ? 1 : -1)
        });
      } catch {}
    }
  }

  static async deleteComment(teachingId: string, commentId: string, currentUser?: any): Promise<boolean> {
    const comments = this.getLocalComments(teachingId);
    const target = comments.find(c => c.id === commentId);
    const isAdmin = AdminConfigService.isAdminUser(currentUser || auth.currentUser);
    const uid = currentUser?.uid || auth.currentUser?.uid;
    if (target && target.userId !== uid && !isAdmin) return false;

    const filtered = comments.filter(c => c.id !== commentId && c.parentCommentId !== commentId);
    this.saveLocalComments(teachingId, filtered);

    if (auth.currentUser) {
      try {
        await deleteDoc(doc(db, 'islamic_teachings', teachingId, 'comments', commentId));
        await updateDoc(doc(db, 'islamic_teachings', teachingId), {
          commentsCount: increment(-1)
        }).catch(() => {});
      } catch {}
    }
    return true;
  }

  /**
   * Helper to format category labels
   */
  static getCategoryLabel(category: string): string {
    switch (category) {
      case 'hadith_pearls': return 'Hadith Pearls';
      case 'quran_insights': return 'Quranic Insights';
      case 'akhlaq_character': return 'Akhlaq & Character';
      case 'daily_reminders': return 'Daily Reminders';
      case 'prophetic_sunnah': return 'Prophetic Sunnah';
      case 'spirituality': return 'Inner Spirituality & Tazkiyah';
      default: return 'Islamic Wisdom & Teachings';
    }
  }
}
