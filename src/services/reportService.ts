import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  limit,
  serverTimestamp,
  db,
} from '../lib/sanctuaryStore.ts';
import { auth, onAuthStateChanged } from '../lib/sanctuaryAuth.ts';
import { AdminConfigService } from './adminConfigService.ts';

export type ReportTargetType = 'post' | 'comment' | 'story' | 'listing' | 'message' | 'user';
export type ReportSeverity = 'low' | 'medium' | 'high' | 'critical';
export type ReportStatus = 'pending' | 'reviewed' | 'dismissed' | 'actioned';

export interface PostReportItem {
  id: string;
  postId: string;
  targetType?: ReportTargetType;
  postAuthor?: string;
  postAuthorId?: string;
  postContent?: string;
  postImage?: string;
  postCategory?: string;
  reportedByUid: string;
  reportedByName: string;
  reportedByEmail?: string;
  reason: string;
  details?: string;
  severity?: ReportSeverity;
  status: ReportStatus;
  actionTaken?: string;
  moderatorNotes?: string;
  reviewedBy?: string;
  createdAt: string;
}

export const PREDEFINED_REPORT_REASONS: Array<{
  id: string;
  label: string;
  desc: string;
  defaultSeverity: ReportSeverity;
}> = [
  {
    id: 'harassment',
    label: 'Harassment, Bullying, or Hate Speech',
    desc: 'Attacking individuals, inciting hostility, or personal targeting.',
    defaultSeverity: 'critical',
  },
  {
    id: 'misinformation',
    label: 'Misinformation or Inauthentic Quotation',
    desc: 'Fabricated Hadith, misattributed Quran verses, or misleading religious statements.',
    defaultSeverity: 'high',
  },
  {
    id: 'sectarian',
    label: 'Sectarian Discord or Hostility',
    desc: 'Instigating conflict between communities or sectarian abuse.',
    defaultSeverity: 'high',
  },
  {
    id: 'inappropriate',
    label: 'Inappropriate or Offensive Content',
    desc: 'Content that is vulgar, disrespectful, or breaches Islamic sanctuary decorum.',
    defaultSeverity: 'medium',
  },
  {
    id: 'copyright',
    label: 'Copyright or Intellectual Property Violation',
    desc: 'Using protected original assets or material without attribution.',
    defaultSeverity: 'medium',
  },
  {
    id: 'spam',
    label: 'Spam or Commercial Promotion',
    desc: 'Unsolicited advertisements, repetitive promotional links, or bot posting.',
    defaultSeverity: 'low',
  },
  {
    id: 'other',
    label: 'Other Concern',
    desc: 'Any other matter requiring Admin moderator intervention.',
    defaultSeverity: 'low',
  },
];

const LOCAL_REPORTS_KEY = 'sanctuary_local_post_reports_v1';

const inferSeverityFromReason = (reason: string): ReportSeverity => {
  const lower = reason.toLowerCase();
  if (lower.includes('harassment') || lower.includes('hate') || lower.includes('bully')) return 'critical';
  if (lower.includes('misinformation') || lower.includes('sectarian') || lower.includes('fabricated')) return 'high';
  if (lower.includes('inappropriate') || lower.includes('copyright') || lower.includes('non-halal')) return 'medium';
  return 'low';
};

export class ReportService {
  static getLocalReports(): PostReportItem[] {
    try {
      const saved = localStorage.getItem(LOCAL_REPORTS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  }

  static saveLocalReports(reports: PostReportItem[]): void {
    try {
      localStorage.setItem(LOCAL_REPORTS_KEY, JSON.stringify(reports));
    } catch {}
  }

  static async submitReport(reportData: {
    postId: string;
    targetType?: ReportTargetType;
    postAuthor?: string;
    postAuthorId?: string;
    postContent?: string;
    postImage?: string;
    postCategory?: string;
    reportedByUid: string;
    reportedByName: string;
    reportedByEmail?: string;
    reason: string;
    details?: string;
    severity?: ReportSeverity;
  }): Promise<{ success: boolean; id: string; error?: string }> {
    if (!reportData.postId || !reportData.reason) {
      return { success: false, id: '', error: 'Missing report parameters' };
    }

    const reportId = `report_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const reporterId = auth?.currentUser?.uid || reportData.reportedByUid;
    const resolvedSeverity = reportData.severity || inferSeverityFromReason(reportData.reason);
    const resolvedTargetType: ReportTargetType = reportData.targetType || 'post';

    const newReport: PostReportItem = {
      id: reportId,
      postId: reportData.postId,
      targetType: resolvedTargetType,
      postAuthor: reportData.postAuthor || 'Community Member',
      postAuthorId: reportData.postAuthorId || '',
      postContent: (reportData.postContent || '').slice(0, 7500),
      postImage: reportData.postImage || '',
      postCategory: reportData.postCategory || 'General',
      reportedByUid: reporterId,
      reportedByName: reportData.reportedByName || 'Seeker',
      reportedByEmail: reportData.reportedByEmail || '',
      reason: reportData.reason.slice(0, 950),
      details: reportData.details?.trim().slice(0, 1900) || '',
      severity: resolvedSeverity,
      status: 'pending',
      createdAt: new Date().toISOString(),
    };

    if (!auth?.currentUser) {
      const current = this.getLocalReports();
      this.saveLocalReports([newReport, ...current.filter((r) => r.id !== reportId)]);
      return { success: true, id: reportId };
    }

    try {
      const docRef = doc(db, 'post_reports', reportId);
      await setDoc(docRef, {
        ...newReport,
        reporterId: auth.currentUser.uid,
        createdAt: serverTimestamp(),
      });

      const current = this.getLocalReports();
      this.saveLocalReports([newReport, ...current.filter((r) => r.id !== reportId)]);

      // Best-effort flag on the target post when severity is medium/high/critical
      if (resolvedTargetType === 'post' && resolvedSeverity !== 'low') {
        updateDoc(doc(db, 'posts', reportData.postId), {
          isFlagged: true,
          flagReason: newReport.reason,
          flaggedBy: newReport.reportedByName,
          flaggedAt: serverTimestamp(),
        }).catch(() => {});
      }

      return { success: true, id: reportId };
    } catch (e: any) {
      const code = e?.code || '';
      if (code === 'permission-denied') {
        return {
          success: false,
          id: '',
          error: 'Unable to submit report while account permissions are restricted.',
        };
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const current = this.getLocalReports();
        this.saveLocalReports([newReport, ...current.filter((r) => r.id !== reportId)]);
        return { success: true, id: reportId };
      }
      console.warn('Firestore report submission error:', e);
      return {
        success: false,
        id: '',
        error: e?.message || 'Failed to record report in moderation queue.',
      };
    }
  }

  static subscribeToReports(callback: (reports: PostReportItem[]) => void): () => void {
    callback(this.getLocalReports());
    let unsubFirestore: (() => void) | null = null;

    const attachListener = (fbUser: any) => {
      if (unsubFirestore) {
        unsubFirestore();
        unsubFirestore = null;
      }
      if (!fbUser || !AdminConfigService.isAdminUser(fbUser)) {
        return;
      }

      try {
        const q = query(collection(db, 'post_reports'), limit(150));
        unsubFirestore = onSnapshot(
          q,
          (snapshot) => {
            const list: PostReportItem[] = [];
            snapshot.forEach((docSnap) => {
              const data = docSnap.data();
              const reason = data.reason || 'General Report';
              list.push({
                id: docSnap.id,
                postId: data.postId || '',
                targetType: data.targetType || 'post',
                postAuthor: data.postAuthor || 'Community Member',
                postAuthorId: data.postAuthorId || '',
                postContent: data.postContent || '',
                postImage: data.postImage || '',
                postCategory: data.postCategory || 'General',
                reportedByUid: data.reportedByUid || data.reporterId || '',
                reportedByName: data.reportedByName || 'Anonymous',
                reportedByEmail: data.reportedByEmail || '',
                reason,
                details: data.details || '',
                severity: data.severity || inferSeverityFromReason(reason),
                status: data.status || 'pending',
                actionTaken: data.actionTaken || '',
                moderatorNotes: data.moderatorNotes || '',
                reviewedBy: data.reviewedBy || '',
                createdAt: data.createdAt
                  ? data.createdAt.toDate
                    ? data.createdAt.toDate().toISOString()
                    : String(data.createdAt)
                  : new Date().toISOString(),
              });
            });

            const severityWeight: Record<ReportSeverity, number> = {
              critical: 4,
              high: 3,
              medium: 2,
              low: 1,
            };

            list.sort((a, b) => {
              if (a.status === 'pending' && b.status !== 'pending') return -1;
              if (a.status !== 'pending' && b.status === 'pending') return 1;
              if (a.status === 'pending' && b.status === 'pending') {
                const diff =
                  (severityWeight[b.severity || 'low'] || 1) -
                  (severityWeight[a.severity || 'low'] || 1);
                if (diff !== 0) return diff;
              }
              return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            });

            this.saveLocalReports(list);
            callback(list);
          },
          (err) => {
            console.warn('Firestore post_reports listener warning:', err);
            callback(this.getLocalReports());
          }
        );
      } catch (e) {
        console.warn('Error setting up post_reports listener:', e);
      }
    };

    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      attachListener(fbUser);
    });

    return () => {
      unsubAuth();
      if (unsubFirestore) unsubFirestore();
    };
  }

  static async updateReportStatus(
    reportId: string,
    status: ReportStatus,
    actionTaken?: string,
    moderatorNotes?: string,
    reviewedBy?: string
  ): Promise<boolean> {
    const current = this.getLocalReports();
    const updated = current.map((r) =>
      r.id === reportId
        ? {
            ...r,
            status,
            actionTaken: actionTaken ?? r.actionTaken,
            moderatorNotes: moderatorNotes ?? r.moderatorNotes,
            reviewedBy: reviewedBy ?? r.reviewedBy,
          }
        : r
    );
    this.saveLocalReports(updated);

    if (!auth?.currentUser) return true;

    try {
      const docRef = doc(db, 'post_reports', reportId);
      const payload: Record<string, any> = {
        status,
        actionTaken: actionTaken || '',
        updatedAt: serverTimestamp(),
      };
      if (moderatorNotes !== undefined) payload.moderatorNotes = moderatorNotes;
      if (reviewedBy !== undefined) payload.reviewedBy = reviewedBy;
      await setDoc(docRef, payload, { merge: true });
      return true;
    } catch (e) {
      console.warn('Firestore update report status warning:', e);
      return false;
    }
  }

  static async deleteReport(reportId: string): Promise<boolean> {
    const current = this.getLocalReports();
    const next = current.filter((r) => r.id !== reportId);
    this.saveLocalReports(next);

    if (!auth?.currentUser) return true;

    try {
      const docRef = doc(db, 'post_reports', reportId);
      await deleteDoc(docRef);
      return true;
    } catch (e) {
      console.warn('Firestore delete report warning:', e);
      return false;
    }
  }
}
