import React, { useMemo, useState } from 'react';
import {
  Flag,
  Search,
  X,
  Check,
  Trash2,
  UserX,
  AlertTriangle,
  ShieldAlert,
  MessageSquare,
  ExternalLink,
} from 'lucide-react';
import { PostReportItem, ReportSeverity } from '../../services/reportService.ts';

interface AdminModerationPanelProps {
  reports: PostReportItem[];
  onDismissReport: (report: PostReportItem, note?: string) => Promise<void> | void;
  onDeleteReportedContent: (report: PostReportItem, note?: string) => Promise<void> | void;
  onModerateAuthor: (report: PostReportItem, note?: string) => void;
  onClearReportRecord: (report: PostReportItem) => void;
}

const SEVERITY_BADGE: Record<ReportSeverity, string> = {
  critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
  high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
  medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
  low: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
};

const STATUS_BADGE: Record<string, string> = {
  pending: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  reviewed: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  actioned: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  dismissed: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
};

export default function AdminModerationPanel({
  reports,
  onDismissReport,
  onDeleteReportedContent,
  onModerateAuthor,
  onClearReportRecord,
}: AdminModerationPanelProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'actioned' | 'dismissed'>('all');
  const [severityFilter, setSeverityFilter] = useState<'all' | ReportSeverity>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [notesById, setNotesById] = useState<Record<string, string>>({});

  const stats = useMemo(() => {
    const pending = reports.filter((r) => r.status === 'pending');
    const urgentPending = pending.filter((r) => r.severity === 'critical' || r.severity === 'high');
    const actioned = reports.filter((r) => r.status === 'actioned');
    const dismissed = reports.filter((r) => r.status === 'dismissed');
    return {
      total: reports.length,
      pendingCount: pending.length,
      urgentCount: urgentPending.length,
      actionedCount: actioned.length,
      dismissedCount: dismissed.length,
    };
  }, [reports]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      const sev = r.severity || 'low';
      if (severityFilter !== 'all' && sev !== severityFilter) return false;
      if (!q) return true;
      return (
        r.reason.toLowerCase().includes(q) ||
        (r.postAuthor && r.postAuthor.toLowerCase().includes(q)) ||
        (r.postAuthorId && r.postAuthorId.toLowerCase().includes(q)) ||
        (r.postContent && r.postContent.toLowerCase().includes(q)) ||
        (r.reportedByName && r.reportedByName.toLowerCase().includes(q)) ||
        (r.details && r.details.toLowerCase().includes(q)) ||
        (r.targetType && r.targetType.toLowerCase().includes(q))
      );
    });
  }, [reports, statusFilter, severityFilter, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header & KPI Strip */}
      <div className="pb-6 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-rose-400">
            <Flag size={13} />
            <span>Community & Marketplace Triage</span>
          </div>
          <h2 className="text-2xl font-black text-white tracking-tight">
            Content Reports & Moderation Queue
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Inspect flagged NoorTalk reflections, comments, and marketplace listings prioritized by severity. Dismiss false reports, purge violating content, or suspend offending authors directly.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 border border-white/10 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-white/10 bg-white/[0.02]">
          <div className="px-4 py-3 text-center">
            <p className="text-xl font-black font-mono text-rose-400 tabular-nums">{stats.pendingCount}</p>
            <p className="text-[10px] font-bold uppercase text-slate-400">Pending</p>
          </div>
          <div className="px-4 py-3 text-center">
            <p className="text-xl font-black font-mono text-orange-400 tabular-nums">{stats.urgentCount}</p>
            <p className="text-[10px] font-bold uppercase text-slate-400">Urgent</p>
          </div>
          <div className="px-4 py-3 text-center">
            <p className="text-xl font-black font-mono text-amber-300 tabular-nums">{stats.actionedCount}</p>
            <p className="text-[10px] font-bold uppercase text-slate-400">Actioned</p>
          </div>
          <div className="px-4 py-3 text-center">
            <p className="text-xl font-black font-mono text-emerald-400 tabular-nums">{stats.dismissedCount}</p>
            <p className="text-[10px] font-bold uppercase text-slate-400">Dismissed</p>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3 pb-4 border-b border-white/10">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by author, author UID, reporter, reason, or snippet..."
            className="w-full bg-black/50 border border-white/10 rounded-xl py-2.5 pl-10 pr-9 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Status Filter */}
          <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/10">
            {(['all', 'pending', 'actioned', 'dismissed'] as const).map((statusVal) => (
              <button
                key={statusVal}
                type="button"
                onClick={() => setStatusFilter(statusVal)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                  statusFilter === statusVal
                    ? 'bg-rose-500 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {statusVal}
              </button>
            ))}
          </div>

          {/* Severity Filter */}
          <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/10">
            {(['all', 'critical', 'high', 'medium', 'low'] as const).map((sevVal) => (
              <button
                key={sevVal}
                type="button"
                onClick={() => setSeverityFilter(sevVal)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                  severityFilter === sevVal
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {sevVal}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Report Triage Rows */}
      <div className="divide-y divide-white/10 border border-white/10 rounded-xl bg-white/[0.015] overflow-hidden">
        {filteredReports.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2.5">
            <Flag size={32} className="mx-auto text-slate-600" />
            <h3 className="text-sm font-bold text-white">No Matching Reports</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              {reports.length === 0
                ? 'Community posts and marketplace listings are currently clear of reported violations.'
                : 'Try adjusting your status, severity, or search filters.'}
            </p>
          </div>
        ) : (
          filteredReports.map((report) => {
            const sev = (report.severity || 'low') as ReportSeverity;
            const targetType = report.targetType || 'post';
            const noteVal = notesById[report.id] ?? report.moderatorNotes ?? '';

            return (
              <div
                key={report.id}
                className={`p-5 transition-colors hover:bg-white/[0.02] ${
                  report.status === 'dismissed' ? 'opacity-75' : ''
                }`}
              >
                <div className="flex flex-col lg:flex-row items-start justify-between gap-5">
                  {/* Left: Target & Evidence */}
                  <div className="flex-1 min-w-0 space-y-3">
                    {/* Meta badges row */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded-md border font-bold uppercase tracking-wider ${
                          SEVERITY_BADGE[sev]
                        }`}
                      >
                        {sev}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md border font-bold uppercase tracking-wider ${
                          STATUS_BADGE[report.status] || STATUS_BADGE.pending
                        }`}
                      >
                        {report.status}
                      </span>
                      <span className="px-2 py-0.5 rounded-md border border-white/10 bg-white/5 text-slate-300 font-semibold uppercase">
                        {targetType}
                      </span>
                      <span className="text-rose-300 font-semibold flex items-center gap-1">
                        <AlertTriangle size={12} />
                        {report.reason}
                      </span>
                      <span className="text-slate-500 font-mono tabular-nums ml-auto">
                        {report.createdAt
                          ? `${new Date(report.createdAt).toLocaleDateString()} ${new Date(
                              report.createdAt
                            ).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                          : 'Just now'}
                      </span>
                    </div>

                    {/* Two-column Target Author vs Reporter */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl bg-black/35 border border-white/10">
                      <div className="space-y-1 min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Target Author / Seller
                        </p>
                        <p className="text-xs font-bold text-white truncate">
                          {report.postAuthor || 'Community Member'}
                        </p>
                        <p className="text-[11px] font-mono text-slate-400 truncate">
                          Author UID: {report.postAuthorId || 'Resolving via ID'} · Target: {report.postId}
                        </p>
                      </div>

                      <div className="space-y-1 min-w-0 md:border-l md:border-white/10 md:pl-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Reported By
                        </p>
                        <p className="text-xs font-bold text-slate-200 truncate">
                          {report.reportedByName || 'Community Pilgrim'}
                        </p>
                        <p className="text-[11px] font-mono text-slate-400 truncate">
                          Reporter UID: {report.reportedByUid || 'N/A'}
                        </p>
                      </div>
                    </div>

                    {/* Content Preview */}
                    {(report.postContent || report.postImage) && (
                      <div className="flex items-start gap-3 p-3 rounded-xl bg-white/[0.02] border border-white/10">
                        {report.postImage && (
                          <img
                            src={report.postImage}
                            alt="Reported attachment"
                            className="w-16 h-16 rounded-lg object-cover border border-white/10 shrink-0"
                          />
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-xs text-slate-200 leading-relaxed line-clamp-3">
                            {report.postContent ? `"${report.postContent}"` : 'Media attachment reported'}
                          </p>
                          {report.postCategory && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                              <ExternalLink size={10} /> Category: {report.postCategory}
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Reporter details & Previous Action */}
                    <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                      {report.details && (
                        <span className="text-amber-300 flex items-center gap-1">
                          <MessageSquare size={12} /> Reporter Note: "{report.details}"
                        </span>
                      )}
                      {report.actionTaken && (
                        <span className="text-emerald-400 font-medium">
                          Resolution: {report.actionTaken}
                        </span>
                      )}
                    </div>

                    {/* Inline Moderator Note */}
                    {report.status === 'pending' && (
                      <div className="pt-1">
                        <input
                          type="text"
                          value={noteVal}
                          onChange={(e) =>
                            setNotesById((prev) => ({ ...prev, [report.id]: e.target.value }))
                          }
                          placeholder="Add internal moderator note before acting (optional)..."
                          className="w-full bg-black/40 border border-white/10 rounded-lg py-2 px-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-amber-400"
                        />
                      </div>
                    )}
                  </div>

                  {/* Right: Action Column */}
                  <div className="flex flex-row lg:flex-col items-stretch gap-2 w-full lg:w-48 shrink-0">
                    {report.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => onDismissReport(report, noteVal)}
                          className="flex-1 py-2 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-slate-950 border border-emerald-500/30 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Check size={14} />
                          <span>Dismiss / Safe</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onDeleteReportedContent(report, noteVal)}
                          className="flex-1 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                          <span>{targetType === 'listing' ? 'Remove Listing' : 'Delete Post'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onModerateAuthor(report, noteVal)}
                          className="flex-1 py-2 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/35 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <UserX size={14} />
                          <span>Moderate Author</span>
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onModerateAuthor(report, noteVal)}
                          className="flex-1 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <ShieldAlert size={13} />
                          <span>Review Author</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onClearReportRecord(report)}
                          className="flex-1 py-2 px-3 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-white/10 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Trash2 size={13} />
                          <span>Clear Record</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
