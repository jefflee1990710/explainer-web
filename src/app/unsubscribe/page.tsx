import type { Metadata } from "next";
import Link from "next/link";
import { PolicyLayout } from "@/presentation/components/legal/policy-layout";
import { findUnsubscribeUser } from "@/service/notify/unsubscribe";
import { getRequestLocale } from "@/util/i18n/request-locale";
import { UnsubscribeForm } from "./unsubscribe-form";

export const metadata: Metadata = {
  title: "Unsubscribe | Scro",
  robots: { index: false, follow: false },
};

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const zh = (await getRequestLocale()).startsWith("zh");
  const token = (await searchParams).token?.trim() || "";
  const user = token ? await findUnsubscribeUser(token) : null;

  return (
    <PolicyLayout>
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-5 py-16">
        <p className="font-mono text-sm tracking-widest text-[#c6f24b]">SCRO</p>
        <h1 className="mt-4 text-4xl font-bold tracking-tight">
          {zh ? "退訂行銷電郵" : "Unsubscribe"}
        </h1>
        <div className="mt-8 rounded-3xl border border-white/15 bg-[#13161c] p-6 sm:p-8">
          {user ? (
            <UnsubscribeForm
              token={token}
              email={user.email}
              already={!user.marketingEmailsAllowed}
              zh={zh}
            />
          ) : (
            <p className="text-base leading-7 text-white/80">
              {zh ? "這條退訂連結無效。你也可以登入後到 " : "This unsubscribe link is invalid. You can also sign in and use "}
              <Link href="/app/settings" className="font-semibold text-[#c6f24b] underline">
                Settings
              </Link>
              {zh ? " 關閉行銷電郵。" : " to turn marketing emails off."}
            </p>
          )}
        </div>
      </main>
    </PolicyLayout>
  );
}
