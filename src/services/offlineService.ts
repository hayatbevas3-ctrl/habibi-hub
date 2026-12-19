import localforage from 'localforage';
import { Surah, Ayah } from '../types';
import { RECITERS, getAyahAudioUrl, getAyahAudioFallbackUrls, isFullSurahReciter, isSurahAvailableForReciter, getFullSurahAudioUrl } from '../constants';
import { auth } from '../lib/sanctuaryAuth.ts';
import { db, doc, setDoc, deleteDoc } from '../lib/sanctuaryStore.ts';
import { apiFetch, getAudioStreamUrl } from '../lib/api';

const quranStore = localforage.createInstance({
  name: 'AnNurCache',
  storeName: 'quran_v1'
});

export interface SyncProgress {
  total: number;
  current: number;
  status: 'idle' | 'syncing' | 'completed' | 'error';
}

class OfflineService {
  private static instance: OfflineService;

  private constructor() {}

  static getInstance() {
    if (!OfflineService.instance) {
      OfflineService.instance = new OfflineService();
    }
    return OfflineService.instance;
  }

  async saveSurahs(surahs: Surah[]) {
    await quranStore.setItem('surah_list', surahs);
  }

  async getSurahs(): Promise<Surah[] | null> {
    return await quranStore.getItem<Surah[]>('surah_list');
  }

  async saveAyahs(surahNumber: number, ayahs: Ayah[], reciterId?: number, translationId?: string) {
    if (!Array.isArray(ayahs)) return;
    const key = reciterId ? `surah_${surahNumber}_reciter_${reciterId}_ayahs` : `surah_${surahNumber}_ayahs`;
    await quranStore.setItem(key, ayahs);
    
    // Store metadata about this download
    const downloadedKey = `download_metadata`;
    const metadata: any = await quranStore.getItem(downloadedKey) || {};
    const metaKey = `${surahNumber}_${reciterId || 'default'}`;
    const fullSurahMode = reciterId ? isFullSurahReciter(reciterId) : false;
    const hasAnyAudio = ayahs.some(a => !!(a && a.audioBlob));
    const isFullyCached = ayahs.length > 0 && (
      fullSurahMode
        ? !!(ayahs[0] && ayahs[0].audioBlob)
        : ayahs.every(a => !!(a && a.audioBlob))
    );
    metadata[metaKey] = {
      timestamp: Date.now(),
      ayahCount: ayahs.length,
      isFullyCached,
      hasAnyAudio,
      ...(translationId ? { translationId } : (metadata[metaKey]?.translationId ? { translationId: metadata[metaKey].translationId } : {}))
    };
    await quranStore.setItem(downloadedKey, metadata);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sanctuary_surah_downloaded', {
        detail: { surahNumber, reciterId, isFullyCached, hasAnyAudio }
      }));
    }

    // Sync to Firestore non-blocking when online and authenticated
    const user = auth.currentUser;
    const isOnline = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (isOnline && user && !user.uid.startsWith('local_')) {
      const docRef = doc(db, 'users', user.uid, 'downloadedSurahs', metaKey);
      void setDoc(docRef, {
        surahNumber,
        surahName: `Surah ${surahNumber}`,
        reciterId: reciterId ? reciterId.toString() : 'default',
        syncedAt: new Date().toISOString()
      }, { merge: true }).catch((e) => {
        console.warn('Could not sync downloaded surah metadata to Firestore:', e);
      });
    }
  }

  async getAyahs(surahNumber: number, reciterId?: number): Promise<Ayah[] | null> {
    const key = reciterId ? `surah_${surahNumber}_reciter_${reciterId}_ayahs` : `surah_${surahNumber}_ayahs`;
    const data = await quranStore.getItem<Ayah[]>(key);
    return Array.isArray(data) ? data : null;
  }

  async getBestCachedAyahs(
    surahNumber: number,
    preferredReciterId?: number
  ): Promise<{
    ayahs: Ayah[];
    reciterId?: number;
    hasAllAudio: boolean;
    hasAnyAudio: boolean;
    translationId?: string;
    exactReciterMatch: boolean;
  } | null> {
    const metadata: Record<string, any> = (await quranStore.getItem('download_metadata')) || {};

    const evaluate = (ayahs: Ayah[] | null, recId?: number, exact = false) => {
      if (!Array.isArray(ayahs) || ayahs.length === 0) return null;
      const fullMode = recId ? isFullSurahReciter(recId) : false;
      const hasAnyAudio = ayahs.some(a => !!(a && a.audioBlob));
      const hasAllAudio = fullMode
        ? !!(ayahs[0] && ayahs[0].audioBlob)
        : ayahs.every(a => !!(a && a.audioBlob));
      const metaKey = `${surahNumber}_${recId || 'default'}`;
      return {
        ayahs,
        reciterId: recId,
        hasAllAudio,
        hasAnyAudio,
        translationId: metadata[metaKey]?.translationId as string | undefined,
        exactReciterMatch: exact
      };
    };

    if (preferredReciterId) {
      const exact = evaluate(await this.getAyahs(surahNumber, preferredReciterId), preferredReciterId, true);
      if (exact) return exact;
    }

    const defaultEntry = evaluate(await this.getAyahs(surahNumber), undefined, !preferredReciterId);
    let bestCandidate = defaultEntry;

    try {
      const keys = await quranStore.keys();
      const prefix = `surah_${surahNumber}_reciter_`;
      for (const k of keys) {
        if (!k.startsWith(prefix) || !k.endsWith('_ayahs')) continue;
        const rawRec = k.slice(prefix.length, -'_ayahs'.length);
        const recId = Number(rawRec);
        if (!Number.isFinite(recId) || recId === preferredReciterId) continue;
        const candidate = evaluate(await quranStore.getItem<Ayah[]>(k), recId, false);
        if (!candidate) continue;
        if (!bestCandidate) {
          bestCandidate = candidate;
        } else if (candidate.hasAllAudio && !bestCandidate.hasAllAudio) {
          bestCandidate = candidate;
        } else if (candidate.hasAnyAudio && !bestCandidate.hasAnyAudio) {
          bestCandidate = candidate;
        }
      }
    } catch {}

    return bestCandidate;
  }

  async getDownloadStatus(surahNumber: number, reciterId: number): Promise<{ isDownloaded: boolean; progress: number }> {
    const ayahs = await this.getAyahs(surahNumber, reciterId);
    if (!ayahs || !Array.isArray(ayahs) || ayahs.length === 0) return { isDownloaded: false, progress: 0 };
    
    const cachedCount = ayahs.filter(a => !!(a && a.audioBlob)).length;
    return {
      isDownloaded: cachedCount === ayahs.length,
      progress: Math.round((cachedCount / ayahs.length) * 100)
    };
  }

  async getAllDownloadedSurahs(): Promise<Record<string, any>> {
    return await quranStore.getItem('download_metadata') || {};
  }

  async mergeAyahs(surahNumber: number, newAyahs: Ayah[], reciterId?: number) {
    const existing = await this.getAyahs(surahNumber, reciterId) || [];
    const merged = [...existing];
    
    newAyahs.forEach(nA => {
      const idx = merged.findIndex(eA => eA.number === nA.number);
      if (idx >= 0) {
        merged[idx] = { ...merged[idx], ...nA };
      } else {
        merged.push(nA);
      }
    });

    // Sort by number to ensure order
    merged.sort((a, b) => a.number - b.number);
    
    await this.saveAyahs(surahNumber, merged, reciterId);
  }

  async removeDownloadedSurah(surahNumber: number, reciterId?: number) {
    const metaKey = `${surahNumber}_${reciterId || 'default'}`;
    const key = reciterId ? `surah_${surahNumber}_reciter_${reciterId}_ayahs` : `surah_${surahNumber}_ayahs`;
    
    await quranStore.removeItem(key);
    
    const metadata: any = await quranStore.getItem('download_metadata') || {};
    delete metadata[metaKey];
    await quranStore.setItem('download_metadata', metadata);

    // Sync deletion to Firestore if authenticated
    const user = auth.currentUser;
    if (user && !user.uid.startsWith('local_')) {
      try {
        const docRef = doc(db, 'users', user.uid, 'downloadedSurahs', metaKey);
        await deleteDoc(docRef);
      } catch (e) {
        console.error('Error removing downloaded surah from Firestore:', e);
      }
    }
  }

  async clearCache() {
    await quranStore.clear();
  }

  async getCacheSize(): Promise<string> {
    let totalSize = 0;
    try {
      const keys = await quranStore.keys();
      for (const key of keys) {
        const item = await quranStore.getItem(key);
        if (item) {
          // rough estimate via JSON stringify length (2 bytes per char for UTF-16)
          totalSize += JSON.stringify(item).length * 2;
        }
      }
    } catch (e) {
      console.error('Error calculating cache size', e);
    }
    
    if (totalSize === 0) return '0 KB';
    if (totalSize < 1024 * 1024) return `${(totalSize / 1024).toFixed(1)} KB`;
    return `${(totalSize / (1024 * 1024)).toFixed(1)} MB`;
  }

  async syncFullQuran(onProgress?: (progress: SyncProgress) => void) {
    try {
      if (onProgress) onProgress({ total: 114, current: 0, status: 'syncing' });

      // 1. Fetch and save Surah list
      const surahRes = await apiFetch('/api/proxy/alquran/surah');
      const surahData = await surahRes.json();
      await this.saveSurahs(surahData.data);

      // 2. Fetch all Ayahs (This can be a heavy operation, so we do it surah by surah)
      for (let i = 1; i <= 114; i++) {
        const ayahRes = await apiFetch(`/api/proxy/alquran/surah/${i}/editions/quran-uthmani,en.sahih`);
        const ayahData = await ayahRes.json();
        
        const uthmani = ayahData.data?.[0]?.ayahs || [];
        const translation = ayahData.data?.[1]?.ayahs || [];

        const combinedAyahs: Ayah[] = uthmani.map((a: any, idx: number) => ({
          number: a.number,
          text: a.text,
          numberInSurah: a.numberInSurah,
          translation: translation[idx]?.text || "",
          audio: getAyahAudioUrl(7, i, a.numberInSurah, a.number)
        }));

        await this.saveAyahs(i, combinedAyahs);
        
        if (onProgress) {
          onProgress({ 
            total: 114, 
            current: i, 
            status: i === 114 ? 'completed' : 'syncing' 
          });
        }
      }
    } catch (error) {
      console.error('Offline sync failed:', error);
      if (onProgress) onProgress({ total: 114, current: 0, status: 'error' });
    }
  }

  async syncFullReciter(reciterId: number, onProgress?: (progress: SyncProgress) => void) {
    try {
      const reciter = RECITERS.find(r => r.id === reciterId);
      if (!reciter) throw new Error('Reciter not found');

      if (onProgress) onProgress({ total: 114, current: 0, status: 'syncing' });

      const fullSurahMode = isFullSurahReciter(reciter);

      for (let i = 1; i <= 114; i++) {
        if (fullSurahMode && !isSurahAvailableForReciter(reciter, i)) {
          if (onProgress) {
            onProgress({
              total: 114,
              current: i,
              status: i === 114 ? 'completed' : 'syncing'
            });
          }
          continue;
        }

        let ayahs = await this.getAyahs(i, reciterId);
        
        if (!ayahs) {
          // Always fetch canonical text editions and build verified reciter audio URLs directly
          const ayahRes = await apiFetch(`/api/proxy/alquran/surah/${i}/editions/quran-uthmani,en.sahih`);
          const ayahData = await ayahRes.json();
          
          const uthmani = ayahData.data?.[0]?.ayahs || [];
          const translation = ayahData.data?.[1]?.ayahs || [];

          ayahs = uthmani.map((a: any, idx: number) => ({
            number: a.number,
            text: a.text,
            numberInSurah: a.numberInSurah,
            translation: translation[idx]?.text || "",
            audio: getAyahAudioUrl(reciter, i, a.numberInSurah, a.number)
          }));
        }

        // Download audio blobs using multi-CDN fallback URLs for any missing ones
        const updatedAyahs = [...ayahs];
        if (fullSurahMode) {
          const fullUrl = getFullSurahAudioUrl(reciter, i);
          if (fullUrl && updatedAyahs[0] && !updatedAyahs[0].audioBlob) {
            try {
              const res = await fetch(getAudioStreamUrl(fullUrl));
              if (res.ok) {
                updatedAyahs[0].audioBlob = await res.blob();
                updatedAyahs[0].audio = fullUrl;
              }
            } catch {}
          }
        } else {
          for (let j = 0; j < updatedAyahs.length; j++) {
            const ayahItem = updatedAyahs[j];
            if (!ayahItem.audioBlob) {
              const candidateUrls = Array.from(new Set([
                ...(ayahItem.audio ? [ayahItem.audio] : []),
                ...getAyahAudioFallbackUrls(reciter, i, ayahItem.numberInSurah, ayahItem.number)
              ]));
              for (const candidate of candidateUrls) {
                try {
                  const streamUrl = getAudioStreamUrl(candidate);
                  const res = await fetch(streamUrl);
                  if (res.ok) {
                    updatedAyahs[j].audioBlob = await res.blob();
                    updatedAyahs[j].audio = candidate;
                    break;
                  }
                } catch {}
              }
            }
          }
        }

        await this.saveAyahs(i, updatedAyahs, reciterId);

        if (onProgress) {
          onProgress({ 
            total: 114, 
            current: i, 
            status: i === 114 ? 'completed' : 'syncing' 
          });
        }
      }
    } catch (error) {
      console.error('Reciter sync failed:', error);
      if (onProgress) onProgress({ total: 114, current: 0, status: 'error' });
    }
  }
}

export const offlineService = OfflineService.getInstance();
