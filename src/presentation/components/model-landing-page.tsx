import Link from "next/link";
import { PolicyLayout } from "@/presentation/components/legal/policy-layout";

type ModelLandingPageProps = {
  model: string;
  eyebrow: string;
  title: string;
  description: string;
  href: string;
  price: string;
  steps: string[];
  zh?: boolean;
};

// Shared SEO landing layout for model-specific creation workflows.
export function ModelLandingPage({ model, eyebrow, title, description, href, price, steps, zh }: ModelLandingPageProps) {
  return (
    <PolicyLayout>
      <main className="bg-[#0d0e13] px-5 py-20 text-white md:px-10">
        <section className="mx-auto max-w-5xl">
          <p className="mb-5 text-sm font-bold uppercase tracking-[0.24em] text-[#c6f24b]">{eyebrow}</p>
          <h1 className="max-w-4xl font-display text-5xl font-bold tracking-tight md:text-7xl">{title}</h1>
          <p className="mt-7 max-w-2xl text-lg leading-8 text-white/70">{description}</p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Link href={href} className="rounded-full bg-[#c6f24b] px-7 py-4 font-bold text-[#12141c] hover:bg-white">{zh ? "立即開始創作" : "Start creating"}</Link>
            <span className="rounded-full border border-white/15 px-5 py-3 text-sm text-white/60">{price}</span>
          </div>
        </section>
        <section className="mx-auto mt-20 grid max-w-5xl gap-4 md:grid-cols-3">
          {steps.map((step, index) => <article key={step} className="rounded-3xl border border-white/10 bg-white/[0.04] p-7"><span className="text-sm font-bold text-[#c6f24b]">0{index + 1}</span><h2 className="mt-5 text-xl font-bold">{step}</h2><p className="mt-3 text-sm leading-6 text-white/55">{model} workflow, with editable results in Scro Canvas.</p></article>)}
        </section>
        <p className="mx-auto mt-12 max-w-5xl text-sm text-white/40">{zh ? "價格會在執行前清楚確認；示例與教學以實際可用功能為準。" : "Pricing is confirmed before execution; examples and tutorials reflect currently available features."}</p>
      </main>
    </PolicyLayout>
  );
}
