import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { Block, Kpi, WeeklyReport } from '@/lib/weekly-reports';
import { listWeeks, loadWeeklyReport } from '@/lib/weekly-reports';

// Public, unlisted, static: only weeks that exist as content/weekly-reports/<week>.json are pre-rendered; everything else is a 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return listWeeks().map((week) => ({ week }));
}

type Props = { params: Promise<{ week: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const report = loadWeeklyReport((await params).week);
  if (!report) notFound(); // resolved before the shell streams, so the status is a real 404
  return { title: report.title, robots: { index: false, follow: false } };
}

const card = 'rounded-[14px] border border-[#eaedf1] bg-white p-5 shadow-sm';

function Kpis({ items }: { items: Kpi[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map((k, i) => (
        <li key={i} className="rounded-xl border border-[#eaedf1] bg-[#fcfdfe] p-4">
          <div className="text-2xl font-bold text-[#16a34a]">{k.value}</div>
          <div className="mt-1 text-sm text-slate-600">{k.label}</div>
        </li>
      ))}
    </ul>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case 'paragraph': return <p className="leading-relaxed text-slate-700">{block.text}</p>;
    case 'note': return <p className="rounded-xl border-l-4 border-[#16a34a] bg-[#f0fdf4] p-4 text-sm text-slate-700">{block.text}</p>;
    case 'list': return <ul className="list-disc space-y-1 pl-5 text-slate-700">{block.items.map((t, i) => <li key={i}>{t}</li>)}</ul>;
    case 'kpis': return <Kpis items={block.items} />;
    case 'timeline': return (
      <ol className="space-y-3">
        {block.days.map((d, i) => (
          <li key={i} className={`flex flex-col gap-2 rounded-xl border border-[#eaedf1] p-3 sm:flex-row sm:items-start sm:gap-4 ${d.empty ? 'bg-slate-50 text-slate-400' : 'bg-white'}`}>
            <div className="w-28 shrink-0"><div className="font-semibold text-[#112238]">{d.date}</div><div className="text-sm text-slate-500">{d.label}</div></div>
            <div className="flex flex-wrap gap-2">
              {d.chips.length === 0 ? <span className="text-sm italic">Không có hoạt động</span> : d.chips.map((c, j) => <span key={j} className="rounded-full bg-[#dcfce7] px-3 py-1 text-sm text-[#14532d]">{c}</span>)}
            </div>
          </li>
        ))}
      </ol>
    );
    case 'cards': return (
      <div className="grid gap-3 md:grid-cols-2">
        {block.cards.map((c, i) => (
          <div key={i} className="rounded-xl border border-[#eaedf1] p-4">
            <div className="flex items-start justify-between gap-2"><h4 className="font-semibold text-[#112238]">{c.title}</h4>{c.tag ? <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{c.tag}</span> : null}</div>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">{c.items.map((t, j) => <li key={j}>{t}</li>)}</ul>
          </div>
        ))}
      </div>
    );
    case 'figure': return (
      <figure>
        <img src={block.src} alt={block.alt} width={block.width} height={block.height} loading="lazy" className="h-auto max-w-full rounded-xl border border-[#eaedf1]" />
        <figcaption className="mt-2 text-sm text-slate-500">{block.caption}</figcaption>
      </figure>
    );
  }
}

function Summary({ report }: { report: WeeklyReport }) {
  const s = report.summary;
  return (
    <section id="tom-tat-nhanh" className={`${card} space-y-4`} aria-labelledby="tom-tat-title">
      <h2 id="tom-tat-title" className="text-xl font-bold text-[#112238]">Tóm tắt nhanh</h2>
      <p className="text-lg text-slate-800">{s.headline}</p>
      {s.kpis.length > 0 ? <Kpis items={s.kpis} /> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <div><h3 className="mb-2 font-semibold text-[#14532d]">Đã hoàn thành</h3><ul className="list-disc space-y-1 pl-5 text-slate-700">{s.done.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
        <div><h3 className="mb-2 font-semibold text-[#b45309]">Còn lại</h3><ul className="list-disc space-y-1 pl-5 text-slate-700">{s.remaining.map((t, i) => <li key={i}>{t}</li>)}</ul></div>
      </div>
    </section>
  );
}

export default async function WeeklyReportPage({ params }: Props) {
  const report = loadWeeklyReport((await params).week);
  if (!report) notFound();
  return (
    <div className="min-h-screen bg-[#fcfdfe] text-slate-800">
      <header className="bg-[#112238] text-white">
        <div className="mx-auto max-w-5xl px-6 py-8">
          <p className="text-sm font-semibold uppercase tracking-wide text-[#4ade80]">DT ENERGY AI · Báo cáo tiến độ</p>
          <h1 className="mt-2 text-3xl font-bold">{report.title}</h1>
          <p className="mt-3 text-lg font-semibold">{report.weekLabel}</p>
          <p className="mt-1 text-sm text-slate-300">Phạm vi: {report.coverage} · Phát hành {report.publishedAt}</p>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        <Summary report={report} />
        {report.sections.map((sec) => (
          <section key={sec.id} id={sec.id} className={`${card} space-y-4`} aria-labelledby={`${sec.id}-title`}>
            <h2 id={`${sec.id}-title`} className="text-xl font-bold text-[#112238]">{sec.title}</h2>
            {sec.intro ? <p className="text-slate-600">{sec.intro}</p> : null}
            {sec.blocks.map((b, i) => <BlockView key={i} block={b} />)}
          </section>
        ))}
      </main>
    </div>
  );
}
