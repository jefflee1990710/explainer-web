"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/presentation/components/i18n-provider";
import { createMcpKeyAction, revokeMcpKeyAction } from "@/presentation/actions/mcp";
import { installPrompt } from "./install-prompt";
import { ArrowUp, PlugZap } from "lucide-react";
import { CopyButton, McpInstallBlock } from "@/presentation/components/app/mcp/mcp-install-block";
import { McpStatChip } from "@/presentation/components/app/mcp/mcp-stat-chip";
import {
  buildGenerationCurlExample,
  buildPollCurlExample,
  getGenerationApiDocs,
  type GenerationApiFeatureId,
} from "@/service/api/generation-docs";
import { formatUsd } from "@/service/billing/usd";

type KeyRow = {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  createdAt: string;
};

type ToolStat = {
  tool: string;
  calls: number;
  errors: number;
  costUsd: number;
};

export function McpView({
  endpoint,
  keys,
  usage,
}: {
  endpoint: string;
  keys: KeyRow[];
  usage: {
    total: number;
    costUsd: number;
    errorRate: number;
    byTool: ToolStat[];
  };
}) {
  const { t, locale } = useI18n();
  const isEn = !locale.startsWith("zh");
  const isHans = locale === "zh-Hans";
  const tr = (zhHant: string, zhHans: string, en: string) => (isEn ? en : isHans ? zhHans : zhHant);

  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [keyName, setKeyName] = useState("");
  const [freshKey, setFreshKey] = useState<{ id: string; secret: string } | null>(null);
  const newSecret = freshKey?.secret ?? null;
  const [error, setError] = useState<string | null>(null);
  const [includeKey, setIncludeKey] = useState(false);
  const [panel, setPanel] = useState("manual");
  const prompt = installPrompt(locale, endpoint, newSecret, includeKey);
  const panels = [
    ["manual", tr("手動設定", "手动设置", "Manual setup")],
    ["keys", tr("金鑰與授權", "密钥与授权", "Keys & access")],
    ["usage", tr("用量", "用量", "Usage")],
    ["docs", tr("API 文件", "API 文档", "API docs")],
  ];
  const [activeFeatureId, setActiveFeatureId] = useState<GenerationApiFeatureId>("simple");

  const dateLocale = locale === "zh-Hant" ? "zh-TW" : locale === "zh-Hans" ? "zh-CN" : locale;

  const baseUrl = useMemo(() => {
    try {
      return new URL(endpoint).origin;
    } catch {
      return "https://scro.io";
    }
  }, [endpoint]);

  const apiDocs = useMemo(() => getGenerationApiDocs(locale), [locale]);
  const activeDoc = useMemo(
    () => apiDocs.find((d) => d.id === activeFeatureId) ?? apiDocs[0]!,
    [apiDocs, activeFeatureId],
  );

  const displayApiKey = "exp_live_YOUR_API_KEY";

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        explainer: {
          url: endpoint,
          headers: {
            Authorization: `Bearer ${displayApiKey}`,
          },
        },
      },
    },
    null,
    2,
  );

  const claudeDesktopConfig = JSON.stringify(
    {
      mcpServers: {
        explainer: {
          command: "npx",
          args: ["-y", "mcp-remote", endpoint, "--header", "Authorization:${AUTH}"],
          env: {
            AUTH: `Bearer ${displayApiKey}`,
          },
        },
      },
    },
    null,
    2,
  );

  const claudeCode = `claude mcp add --transport http explainer ${endpoint} \\
  --header "Authorization: Bearer ${displayApiKey}"`;

  function createKey() {
    setError(null);
    const trimmedName = keyName.trim() || "Default";
    startTransition(async () => {
      const result = await createMcpKeyAction(trimmedName);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setIncludeKey(false);
      setFreshKey({ id: result.id, secret: result.secret });
      setKeyName("");
      router.refresh();
    });
  }

  function revokeKey(id: string) {
    setError(null);
    startTransition(async () => {
      const result = await revokeMcpKeyAction(id);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (id === freshKey?.id) {
        setFreshKey(null);
        setIncludeKey(false);
      }
      router.refresh();
    });
  }

  const steps = [
    tr(
      "複製提示詞，貼到支援 MCP 的 AI 助理。",
      "复制提示词，粘贴到支持 MCP 的 AI 助手。",
      "Paste the prompt into an AI assistant that supports MCP.",
    ),
    includeKey
      ? tr(
          "確認助理已安全設定金鑰。",
          "确认助手已安全设置密钥。",
          "Confirm your assistant stored the key securely.",
        )
      : tr(
          "在瀏覽器登入 Scro，核對並授權連線。",
          "在浏览器登录 Scro，核对并授权连接。",
          "Sign in to Scro in your browser and approve access.",
        ),
    tr(
      "返回對話，選擇或建立畫布，開始創作。",
      "返回对话，选择或创建画布，开始创作。",
      "Return to the chat and choose or create a canvas.",
    ),
  ];
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl pb-12 [overflow-wrap:anywhere]">
      <div className="flex items-center gap-2 text-sm font-bold">
        <PlugZap size={20} aria-hidden="true" />
        Scro MCP
      </div>
      <h1 className="mt-2 text-balance font-display text-3xl font-bold tracking-tight sm:text-4xl">
        {tr("讓你的 AI 連接 Scro", "让你的 AI 连接 Scro", "Connect your AI to Scro")}
      </h1>
      <section
        aria-labelledby="setup-title"
        className="mt-6 grid min-w-0 overflow-hidden rounded-3xl [--setup-ink:#12141c] bg-(--setup-ink) text-white lg:grid-cols-[minmax(0,1fr)_18rem]"
      >
        <div className="min-w-0 p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="setup-title" tabIndex={-1} className="font-display text-xl font-bold">
              {tr("安裝提示詞", "安装提示词", "Installation prompt")}
            </h2>
            <span className="rounded-full border border-white/30 px-3 py-1 font-mono text-xs text-lime">
              {includeKey ? "API Key" : "OAuth"}
            </span>
          </div>
          <p
            id="prompt"
            data-private={includeKey || undefined}
            tabIndex={0}
            className="my-5 select-all whitespace-pre-wrap rounded-2xl border border-white/15 bg-white/5 p-4 text-base leading-7 focus-visible:outline-lime"
          >
            {prompt}
          </p>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <CopyButton
              key={String(includeKey)}
              text={prompt}
              primary
              label={
                includeKey
                  ? tr("複製提示詞與金鑰", "复制提示词与密钥", "Copy prompt with key")
                  : tr("複製提示詞", "复制提示词", "Copy prompt")
              }
            />
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                role="switch"
                aria-describedby="key-notice"
                checked={includeKey}
                disabled={pending}
                className="peer sr-only"
                onChange={(e) => {
                  if (!newSecret) {
                    setPanel("keys");
                    requestAnimationFrame(() => document.getElementById("key-name")?.focus());
                    return;
                  }
                  setIncludeKey(e.target.checked);
                }}
              />
              <span
                aria-hidden="true"
                className="h-6 w-11 shrink-0 rounded-full bg-neutral-500 p-1 after:block after:size-4 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-lime peer-checked:after:translate-x-5 peer-checked:after:bg-(--setup-ink) peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 motion-reduce:after:transition-none"
              />
              {tr("顯示並複製 API Key", "显示并复制 API Key", "Show & copy API key")}
            </label>
          </div>
          <p id="key-notice" className="mt-3 text-sm leading-6 text-zinc-300" role="status">
            {!newSecret &&
              tr(
                "使用金鑰須先在本頁建立一把新金鑰。",
                "使用密钥须先在本页创建新密钥。",
                "To include a key, create one on this page first. ",
              )}
            {tr(
              "開啟後提示詞含完整金鑰，AI 聊天紀錄可能保存它。",
              "开启后提示词含完整密钥，AI 聊天记录可能保存它。",
              "When enabled, the full key may be saved in AI chat history.",
            )}
          </p>
        </div>
        <aside className="bg-lime p-5 text-(--setup-ink) sm:p-7">
          <h2 className="font-display text-xl font-bold">{tr("連接步驟", "连接步骤", "How to connect")}</h2>
          <ol className="mt-5 space-y-5">
            {steps.map((step, i) => (
              <li key={i} className="flex items-start gap-3 text-base leading-6">
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-(--setup-ink) font-mono text-sm text-lime"
                >
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </aside>
      </section>
      <div
        className="mt-8 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap"
        role="group"
        aria-label={tr("連線管理", "连接管理", "Connection settings")}
      >
        {panels.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={panel === id}
            aria-controls={`panel-${id}`}
            onClick={() => setPanel(id)}
            className={`min-h-11 cursor-pointer rounded-full border px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 sm:px-5 ${panel === id ? "border-accent-ink bg-accent-ink text-paper" : "border-accent-ink/15 bg-paper hover:border-accent-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* 1. API Key Management */}
      <section
        id="panel-keys"
        hidden={panel !== "keys"}
        className="mt-4 min-w-0 rounded-3xl border border-accent-ink/15 bg-paper p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold">{t("mcp.keysTitle")}</h2>
            <p className="mt-0.5 text-xs text-muted">
              {tr(
                "API Key 可用於 /api/v1/* 和 /api/mcp。OAuth 授權僅限 MCP，可在此撤銷。",
                "API Key 可用于 /api/v1/* 和 /api/mcp。OAuth 授权仅限 MCP，可在此撤销。",
                "API keys work with /api/v1/* and /api/mcp. OAuth connections are MCP-only and can be revoked here.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              id="key-name"
              aria-label={tr("金鑰名稱", "密钥名称", "Key name")}
              type="text"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder={tr(
                "金鑰名稱（例：Production API）",
                "密钥名称（例：Production API）",
                "Key name (e.g. Production API)",
              )}
              maxLength={40}
              className="h-11 min-w-0 max-w-full rounded-full border border-accent-ink/15 bg-paper px-3.5 text-sm focus-visible:outline-2"
            />
            <button
              type="button"
              disabled={pending}
              onClick={createKey}
              className="min-h-11 cursor-pointer rounded-full bg-accent-ink px-4 py-2 text-sm font-semibold text-lime disabled:opacity-40"
            >
              {pending ? t("common.loading") : t("mcp.createKey")}
            </button>
          </div>
        </div>

        {newSecret ? (
          <div
            className="mt-4 rounded-[1rem] border border-accent-ink/15 bg-lime/40 p-4"
            data-private="true"
          >
            <p className="text-sm font-medium">{t("mcp.keyOnce")}</p>
            <p className="mt-2 break-all font-mono text-sm">{newSecret}</p>
            <div className="mt-3 flex flex-wrap gap-3">
              <CopyButton key={freshKey?.id} text={newSecret} label={t("mcp.copyKey")} />
              <a
                href="#setup-title"
                className="flex min-h-11 items-center gap-2 text-sm font-semibold underline"
              >
                <ArrowUp size={16} aria-hidden="true" />
                {tr("回到提示詞開啟金鑰", "回到提示词开启密钥", "Return to prompt to enable key")}
              </a>
            </div>
          </div>
        ) : null}

        {keys.length === 0 ? (
          <p className="mt-4 text-sm text-muted">{t("mcp.keysEmpty")}</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {keys.map((key) => (
              <li
                key={key.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-[1rem] border border-accent-ink/10 px-4 py-3"
              >
                <div>
                  <p className="font-semibold">{key.name}</p>
                  <p className="font-mono text-xs text-muted">{key.keyPrefix}…</p>
                  <p className="mt-1 text-xs text-muted">
                    {tr("建立於 ", "创建于 ", "Created ")}{" "}
                    {new Date(key.createdAt).toLocaleDateString(dateLocale)} ·{" "}
                    {key.lastUsedAt
                      ? t("mcp.lastUsed", {
                          date: new Date(key.lastUsedAt).toLocaleString(dateLocale),
                        })
                      : t("mcp.neverUsed")}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => revokeKey(key.id)}
                  className="min-h-11 cursor-pointer rounded-full border border-accent-ink/15 px-3 py-1.5 text-xs font-semibold hover:bg-red-500/10 hover:text-red-500"
                >
                  {t("mcp.revokeKey")}
                </button>
              </li>
            ))}
          </ul>
        )}
        {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
      </section>

      {/* 2. REST API Documentation for All 8 Generation Features */}
      <section
        id="panel-docs"
        hidden={panel !== "docs"}
        className="mt-4 min-w-0 rounded-3xl border border-accent-ink/15 bg-paper p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold">
              {tr(
                "REST API v1 生成端點文件（8 大創作功能）",
                "REST API v1 生成端点文档（8 大创作功能）",
                "REST API v1 Generation Documentation (8 Studio Features)",
              )}
            </h2>
            <p className="mt-1 text-xs text-muted">
              {tr(
                "點選下方功能查看對應的 REST 端點、請求參數與可一鍵複製的 cURL 範例。",
                "点选下方功能查看对应的 REST 端点、请求参数与可一键复制的 cURL 范例。",
                "Select a studio feature below to inspect its endpoint, parameters, and ready-to-run cURL examples.",
              )}
            </p>
          </div>
          <span className="rounded-full bg-accent-ink px-3 py-1 font-mono text-xs font-semibold text-lime">
            {baseUrl}/api/v1
          </span>
        </div>

        {/* 8 Feature Selector Pills */}
        <div className="mt-4 flex flex-wrap gap-2">
          {apiDocs.map((doc) => {
            const active = doc.id === activeDoc.id;
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => setActiveFeatureId(doc.id)}
                aria-pressed={active}
                className={`min-h-11 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-bold uppercase tracking-wide transition ${
                  active
                    ? "border-accent-ink bg-accent-ink text-lime"
                    : "border-accent-ink/15 bg-paper text-foreground hover:border-accent-ink/40"
                }`}
              >
                {doc.id}
              </button>
            );
          })}
        </div>

        {/* Active Feature Endpoint Specification */}
        <div className="mt-5 rounded-2xl border border-accent-ink/12 bg-paper/60 p-3 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-lime px-2 py-0.5 font-mono text-xs font-extrabold text-accent-ink">
                  {activeDoc.method}
                </span>
                <code className="font-mono text-sm font-bold">{activeDoc.endpoint}</code>
                <span className="rounded-full border border-accent-ink/15 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                  {activeDoc.badge}
                </span>
              </div>
              <h3 className="mt-2 font-display text-lg font-bold">{activeDoc.title}</h3>
              <p className="mt-1 text-sm text-muted">{activeDoc.summary}</p>
            </div>
            <div className="rounded-xl border border-accent-ink/10 bg-paper px-3.5 py-2 text-right text-xs">
              <span className="block font-semibold text-muted">{tr("生成", "生成", "Generation")}</span>
              <span className="mt-0.5 block font-bold">{t("common.usesCredits")}</span>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted">
            <span>
              <strong className="text-foreground">
                {tr("狀態查詢 (Poll)：", "状态查询 (Poll)：", "Poll Status: ")}
              </strong>
              <code className="ml-1 font-mono">GET {activeDoc.pollEndpoint}</code>
            </span>
            {activeDoc.actionEndpoint ? (
              <span>
                <strong className="text-foreground">
                  {tr("後續操作 (Actions)：", "后续操作 (Actions)：", "Follow-up Actions: ")}
                </strong>
                <code className="ml-1 font-mono">POST {activeDoc.actionEndpoint}</code>
              </span>
            ) : null}
          </div>

          {/* Parameters Table */}
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-accent-ink/15 text-muted">
                  <th className="py-2 pr-3 font-semibold">{tr("參數名稱", "参数名称", "Parameter")}</th>
                  <th className="py-2 pr-3 font-semibold">{tr("型別", "类型", "Type")}</th>
                  <th className="py-2 pr-3 font-semibold">{tr("必填", "必填", "Required")}</th>
                  <th className="py-2 font-semibold">{tr("說明", "说明", "Description")}</th>
                </tr>
              </thead>
              <tbody>
                {activeDoc.parameters.map((param) => (
                  <tr key={param.name} className="border-b border-accent-ink/8 align-top">
                    <td className="py-2 pr-3 font-mono font-bold">{param.name}</td>
                    <td className="py-2 pr-3 font-mono text-muted">{param.type}</td>
                    <td className="py-2 pr-3">
                      {param.required ? (
                        <span className="rounded bg-accent-ink px-1.5 py-0.5 text-[10px] font-bold text-lime">
                          {tr("必填", "必填", "Required")}
                        </span>
                      ) : (
                        <span className="text-muted">{tr("選填", "选填", "Optional")}</span>
                      )}
                    </td>
                    <td className="py-2 text-muted">{param.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Copyable cURL & Response Blocks */}
          <McpInstallBlock
            title={tr(
              `1. 發起生成請求 (${activeDoc.method} ${activeDoc.endpoint})`,
              `1. 发起生成请求 (${activeDoc.method} ${activeDoc.endpoint})`,
              `1. Create Generation Job (${activeDoc.method} ${activeDoc.endpoint})`,
            )}
            code={buildGenerationCurlExample(activeDoc, baseUrl, displayApiKey)}
          />

          <McpInstallBlock
            title={tr(
              `2. 查詢任務狀態 (GET ${activeDoc.pollEndpoint})`,
              `2. 查询任务状态 (GET ${activeDoc.pollEndpoint})`,
              `2. Poll Job Status (GET ${activeDoc.pollEndpoint})`,
            )}
            code={buildPollCurlExample(activeDoc, baseUrl, displayApiKey)}
          />

          <McpInstallBlock
            title={tr("回應範例 (201 Created)", "响应范例 (201 Created)", "Sample Response (201 Created)")}
            // Omit example charges without changing API responses or usage history.
            code={JSON.stringify(
              activeDoc.sampleResponse,
              (key, value) => (key === "costUsd" ? undefined : value),
              2,
            )}
          />
        </div>
      </section>

      {/* 3. MCP Server Configuration */}
      <section
        id="panel-manual"
        hidden={panel !== "manual"}
        className="mt-4 min-w-0 rounded-3xl border border-accent-ink/15 bg-paper p-4 sm:p-6"
      >
        <h2 className="font-display text-lg font-bold">{t("mcp.installTitle")}</h2>
        <p className="mt-2 break-all font-mono text-xs text-muted">{endpoint}</p>

        <p className="mt-4 text-sm leading-6">
          {tr(
            "支援 OAuth 的客戶端：只需新增上方網址，請助理「登入 Scro」，然後在瀏覽器確認授權。以下 API Key 設定供手動連接使用。",
            "支持 OAuth 的客户端：只需添加上方网址，请助手「登录 Scro」，然后在浏览器确认授权。以下 API Key 配置供手动连接使用。",
            "For OAuth clients, add just the URL above and ask your agent to “Sign in to Scro”. Approve access in your browser. The examples below use manual API keys.",
          )}
        </p>
        <McpInstallBlock title={t("mcp.installCursor")} code={cursorConfig} />
        <McpInstallBlock title={t("mcp.installClaudeDesktop")} code={claudeDesktopConfig} />
        <McpInstallBlock title={t("mcp.installClaudeCode")} code={claudeCode} />
      </section>

      {/* 4. 30-Day API & MCP Usage Stats */}
      <section
        id="panel-usage"
        hidden={panel !== "usage"}
        className="mt-4 min-w-0 rounded-3xl border border-accent-ink/15 bg-paper p-4 sm:p-6"
      >
        <h2 className="font-display text-lg font-bold">{t("mcp.dashboardTitle")}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <McpStatChip label={t("mcp.calls30d", { count: String(usage.total) })} />
          <McpStatChip
            label={tr(
              `經 MCP 消耗 ${formatUsd(usage.costUsd)} USD Credit`,
              `经 MCP 消耗 ${formatUsd(usage.costUsd)} USD Credit`,
              `${formatUsd(usage.costUsd)} USD Credit via MCP`,
            )}
          />
          <McpStatChip label={t("mcp.errorRate", { rate: String(usage.errorRate) })} />
        </div>

        {usage.byTool.length === 0 ? (
          <p className="mt-4 text-sm text-muted">{t("mcp.noUsage")}</p>
        ) : (
          <div className="mt-4">
            <h3 className="text-sm font-semibold">{t("mcp.byTool")}</h3>
            <ul className="mt-2 space-y-2 text-sm">
              {usage.byTool.map((row) => (
                <li
                  key={row.tool}
                  className="flex flex-wrap justify-between gap-2 border-t border-accent-ink/10 py-2"
                >
                  <span className="font-mono">{row.tool}</span>
                  <span className="text-muted">
                    {row.calls} calls · {formatUsd(row.costUsd)} · {row.errors} err
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
