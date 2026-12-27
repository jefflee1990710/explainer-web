import { WebsiteAnalyticsDashboard } from "@/app/scroadmin/website/website-analytics-dashboard";
import { requireScroAdmin } from "@/service/academy/admin";
import { AdFunnel } from './ad-funnel';
import { getAdFunnel, getWebsiteAnalyticsReport } from "@/service/analytics/website-analytics";

export const dynamic = "force-dynamic";

// Admin Website Entry & Registration/Login Funnel page (`/scroadmin/website`).
export default async function ScroAdminWebsiteAnalyticsPage() {
  await requireScroAdmin();
  const [report, clicks] = await Promise.all([getWebsiteAnalyticsReport(), getAdFunnel()]);

  return (
    <main className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          Website Traffic & Registration / Login Funnel
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold text-[#12141c]">
          官網進站與註冊 / 登入轉換分析
        </h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-600">
          觀察官網來源、註冊與回訪登入，以及 畫布總覽或編輯器的到達情況。保留驗證與流失診斷；Canvas 到達不代表啟用成功或完成創作。
        </p>
      </div>
      <section className="rounded-2xl border border-zinc-200 bg-white p-5">
        <h2 className="font-display text-xl font-bold">近 7 日新註冊來源</h2>
        <p className="mt-1 text-sm text-zinc-500">依新帳號首次來源分組；舊資料未記錄者列為 unknown。</p>
        <div className="mt-4 flex flex-wrap gap-3">
          {report.signupSources7d?.map((item) => <div key={item.source} className="rounded-xl bg-zinc-50 px-4 py-3"><div className="text-xs text-zinc-500">{item.source}</div><strong className="text-lg">{item.count}</strong></div>)}
        </div>
      </section>
      <AdFunnel clicks={clicks} />
      <WebsiteAnalyticsDashboard report={report} />
    </main>
  );
}
