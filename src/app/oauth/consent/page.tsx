import { Decision } from "./decision";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { PolicyLayout } from "@/presentation/components/legal/policy-layout";
import { AcceptPoliciesDialog } from "@/presentation/components/legal/accept-policies-dialog";
import { getAuthSession, requireAppUser } from "@/service/auth";
import { needsPolicyAcceptance } from "@/service/legal/versions";
import { cookieName, decide, getConsent, issuer } from "@/service/mcp/oauth";
import { getRequestLocale } from "@/util/i18n/request-locale";

export const metadata = { title: "Scro MCP", robots: { index: false, follow: false } };
export default async function Consent({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const locale = await getRequestLocale();
  const zh = locale.startsWith("zh");
  const expired = (
    <PolicyLayout>
      <main className="mx-auto max-w-md px-6 py-20">
        <h1 className="text-2xl font-bold">{zh ? "授權請求已失效" : "Authorization unavailable"}</h1>
        <p className="mt-4">
          {zh
            ? "請返回 MCP 客戶端，重新登入 Scro。"
            : "Return to your MCP client and start Scro sign-in again."}
        </p>
      </main>
    </PolicyLayout>
  );
  if (typeof id !== "string" || !/^[\w-]{43}$/.test(id)) return expired;
  const cookie = cookieName(id);
  const nonce = (await cookies()).get(cookie)?.value;
  if (!nonce) return expired;
  const request = await getConsent(id, nonce);
  if (!request) return expired;
  const next = `/oauth/consent?id=${id}`;
  const session = await getAuthSession();
  if (!session) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  const user = await requireAppUser();
  if (needsPolicyAcceptance(user))
    return (
      <AcceptPoliciesDialog
        firstTime={!user.legalAcceptance}
        initialMarketingOptIn={user.marketingEmailsAllowed ?? true}
        resumeConsent
      />
    );
  const account = user.clerkUserId;
  const requestId = id;
  async function respond(form: FormData) {
    "use server";
    const jar = await cookies();
    const value = jar.get(cookie)?.value;
    const action = form.get("decision");
    if (
      !value ||
      (await headers()).get("origin") !== issuer ||
      (action !== "allow" && action !== "deny") ||
      (await getAuthSession())?.uid !== account
    )
      redirect("/oauth/consent");
    const current = await requireAppUser();
    if (needsPolicyAcceptance(current)) redirect(next);
    const callback = await decide(requestId, value, current, action === "allow");
    // The transaction is consumed. Let the short-lived cookie expire so Next does not rerender the expired consent page.
    if (!callback) redirect("/oauth/consent");
    if (action === "deny") redirect(callback.href);
    return callback.href;
  }
  return (
    <PolicyLayout>
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-6 py-16">
        <p className="text-sm font-semibold text-zinc-300">Scro MCP</p>
        <Decision respond={respond} zh={zh}>
          <h1 className="mt-3 text-3xl font-bold">{zh ? "允許連接 Scro？" : "Allow access to Scro?"}</h1>
          <dl className="mt-6 space-y-4 rounded-2xl border border-white/20 bg-white/5 p-5">
            <div>
              <dt className="text-sm text-zinc-300">
                {zh ? "客戶端自報名稱" : "Client name (self-reported)"}
              </dt>
              <dd className="break-all">
                <bdi>{request.name}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-sm text-zinc-300">{zh ? "授權後返回" : "Return destination"}</dt>
              <dd className="break-all font-mono" dir="ltr">
                {request.origin}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-zinc-300">{zh ? "登入帳號" : "Signed in as"}</dt>
              <dd className="break-all">{user.email}</dd>
            </div>
          </dl>
          <p className="mt-6 leading-7">
            {zh
              ? "此客戶端可透過 MCP 讀取帳戶和素材，編輯畫布、建立或刪除作品，並使用可能扣款的生成功能。"
              : "This client can read your account and assets, edit canvases, create or delete projects, and run generation tools that may incur charges."}
          </p>
          <p className="mt-3 text-sm leading-6 text-zinc-300">
            {zh
              ? "請核對返回網址，只授權信任的客戶端。授權可自動續期，你可隨時在 Scro 的 MCP 設定撤銷。"
              : "Check the destination and only allow clients you trust. Access renews automatically until you revoke it in Scro MCP settings."}
          </p>
        </Decision>
      </main>
    </PolicyLayout>
  );
}
