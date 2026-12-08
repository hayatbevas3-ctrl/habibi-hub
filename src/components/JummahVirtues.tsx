import { Sparkles, Star, Heart, ShieldCheck, BookOpen } from 'lucide-react';
import { JUMMAH_HADITHS } from '../data/jummahData.ts';

export default function JummahVirtues() {
  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-brand-primary/15 rounded-xl flex items-center justify-center text-brand-primary">
            <Star size={18} fill="currentColor" />
          </div>
          <div>
            <h3 className="text-xl font-black text-sky-200 uppercase tracking-tight">Friday Virtues</h3>
            <span className="text-[10px] font-black text-emerald-400 uppercase tracking-widest">Master of Days</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {JUMMAH_HADITHS.map((hadith, index) => (
          <div
            key={index}
            className="group p-6 rounded-2xl bg-gradient-to-br from-brand-sidebar/85 via-[#081b28]/80 to-brand-depth/95 border border-white/10 hover:border-brand-primary/35 shadow-xl space-y-5 transition-colors"
          >
            <div className="flex justify-between items-center gap-3">
              <span className="text-[10px] font-black text-brand-primary uppercase tracking-[0.2em]">
                {hadith.benefit}
              </span>
              <span className="text-brand-primary/70 group-hover:text-brand-primary transition-colors">
                {index === 0 && <Heart size={16} />}
                {index === 1 && <ShieldCheck size={16} />}
                {index === 2 && <Sparkles size={16} />}
                {index === 3 && <Star size={16} />}
                {index === 4 && <BookOpen size={16} />}
              </span>
            </div>

            {hadith.arabic && (
              <p className="arabic-text text-2xl text-slate-100 leading-relaxed text-right" dir="rtl">
                {hadith.arabic}
              </p>
            )}

            <div className="space-y-3">
              <p className="text-sm text-slate-300 font-medium leading-relaxed italic">
                &quot;{hadith.text}&quot;
              </p>
              <div className="flex items-center gap-2 pt-1">
                <div className="h-px w-4 bg-brand-primary/40" />
                <span className="text-[10px] font-black text-brand-primary uppercase tracking-widest">{hadith.source}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
