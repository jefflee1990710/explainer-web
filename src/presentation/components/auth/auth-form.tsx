"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  getAdditionalUserInfo,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
} from "firebase/auth";
import { useI18n } from "@/presentation/components/i18n-provider";
import { firebaseAuth } from "@/presentation/components/auth/firebase-client";
import { establishSessionAction } from "@/presentation/actions/auth";
import { referralCodeOrNull } from "@/service/affiliate/referral-code";
import {
  detectInAppBrowser,
  getOrCreateAnonId,
  getOrCreateSessionId,
  track,
  trackAsync,
} from "@/presentation/components/analytics/track";
import { trackXSignUp } from "@/presentation/components/analytics/x-pixel";

// Studio home is the canvas, not the old /app landing page.
const STUDIO_HOME = "/app/canvas";

function isStudioHome(path: string) {
  return path === "/app" || path === "/app/" || path === "/app/canvas" || path === "/app/canvas/";
}

// Only same-site paths. A full URL in ?next= must not leave the app.
function safeNext(value: string | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return STUDIO_HOME;
  if (isStudioHome(value)) return STUDIO_HOME;
  return value;
}

// Keep the affiliate code when the visitor switches between sign-in and sign-up.
function authSwitchHref(
  path: "/sign-in" | "/sign-up",
  nextPath: string | undefined,
  referralCode: string | undefined,
) {
  const params = new URLSearchParams();
  if (nextPath) params.set("next", nextPath);
  const code = referralCodeOrNull(referralCode);
  if (code) params.set("ref", code);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

// Prop from the page, or ?ref= still on this URL if the cookie was dropped.
function referralOnThisPage(explicit: string | undefined) {
  const fromProp = referralCodeOrNull(explicit);
  if (fromProp) return fromProp;
  if (typeof window === "undefined") return undefined;
  return referralCodeOrNull(new URLSearchParams(window.location.search).get("ref"));
}

function classifyAuthEntryReason(nextPath: string | undefined): string {
  if (!nextPath || isStudioHome(nextPath)) return "direct_or_cta";
  if (nextPath.startsWith("/academy")) return "academy_lock";
  if (nextPath.startsWith("/scroadmin")) return "admin_redirect";
  if (nextPath.startsWith("/app/")) return "protected_deep_link";
  return "direct_or_cta";
}

function authErrorKey(code: string) {
  if (code === "auth/email-already-in-use") return "auth.emailInUse";
  if (code === "auth/weak-password") return "auth.weakPassword";
  if (code === "auth/invalid-email") return "auth.invalidEmail";
  if (
    code === "auth/invalid-credential" ||
    code === "auth/wrong-password" ||
    code === "auth/user-not-found"
  ) {
    return "auth.invalidCredential";
  }
  if (code === "auth/unauthorized-domain") return "auth.unauthorizedDomain";
  if (code === "auth/popup-blocked") return "auth.popupBlocked";
  if (code === "auth/user-disabled") return "auth.accountBlocked";
  return "auth.genericError";
}

// Email/password and Google sign-in. The server session is what later pages trust.
export function AuthForm({
  mode,
  nextPath,
  referralCode,
  onAuthSuccess,
  onSwitchMode,
  tone = "light",
}: {
  mode: "sign-in" | "sign-up";
  nextPath?: string;
  referralCode?: string;
  onAuthSuccess?: () => void | Promise<void>;
  onSwitchMode?: (nextMode: "sign-in" | "sign-up") => void;
  // Sign-in pages sit on the dark site shell. The studio dialog stays light.
  tone?: "light" | "dark";
}) {
  const { t } = useI18n();
  const dark = tone === "dark";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const termsRef = useRef<HTMLInputElement>(null);
  const termsErrorId = useId();
  const [termsMissing, setTermsMissing] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [marketingOptIn, setMarketingOptIn] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const engagedRef = useRef(false);
  const startedRef = useRef({ email: false, password: false });
  const register = mode === "sign-up";
  const resolvedNext = safeNext(nextPath);

  useEffect(() => {
    const inAppBrowser = detectInAppBrowser();
    track("auth_page_loaded", {
      mode,
      nextPath: resolvedNext,
      entryReason: classifyAuthEntryReason(nextPath),
      inAppBrowser,
    });
  }, [mode, nextPath, resolvedNext]);

  function markFormEngaged(field: "email" | "password") {
    if (engagedRef.current) return;
    engagedRef.current = true;
    track("auth_form_engaged", {
      mode,
      field,
      nextPath: resolvedNext,
    });
  }

  // Focus is engagement, but only a non-empty edit starts a field.
  function markInputStarted(field: "email" | "password", hasValue: boolean) {
    markFormEngaged(field);
    if (!hasValue || startedRef.current[field]) return;
    startedRef.current[field] = true;
    track(`${field}_input_started`, { mode, method: "email", field });
  }

  function markInvalid(field: "email" | "password", validity: ValidityState) {
    if (!register) return;
    // Never forward entered text or the browser's validation message.
    const reason = validity.valueMissing ? "required" : validity.typeMismatch ? "invalid_format"
      : validity.tooShort ? "too_short" : "invalid";
    track("signup_validation_failed", { mode, method: "email", field, reason });
  }

  function missingTerms(method: "email" | "google") {
    if (!register || acceptedLegal) return false;
    track("legal_accept_error", { mode, method });
    track("signup_validation_failed", { mode, method, field: "terms", reason: "required" });
    setError("");
    setTermsMissing(true);
    termsRef.current?.focus();
    return true;
  }

  async function finish(idToken: string, event: "login" | "sign_up", method: "email" | "google") {
    const path =
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search || ""}`
        : `/${mode}`;
    const referrer = typeof document !== "undefined" ? document.referrer || null : null;
    const locale = typeof document !== "undefined" ? document.documentElement.lang || null : null;

    try {
      await establishSessionAction(idToken, {
        event,
        method,
        mode,
        nextPath: resolvedNext,
        anonId: getOrCreateAnonId(),
        sessionId: getOrCreateSessionId(),
        path,
        referrer,
        locale,
        ...(register && acceptedLegal
          ? { acceptedLegal: true, marketingOptIn }
          : {}),
        referralCode: referralOnThisPage(referralCode),
      });
    } catch (sessionErr) {
      const msg = sessionErr instanceof Error ? sessionErr.message : "session_failed";
      await trackAsync("auth_session_failed", {
        mode,
        method,
        nextPath: resolvedNext,
        message: msg.slice(0, 120),
      });
      throw sessionErr;
    }

    await trackAsync(event, { method, nextPath: resolvedNext });
    if (event === "sign_up") {
      const user = firebaseAuth().currentUser;
      trackXSignUp({
        conversionId: user?.uid || crypto.randomUUID(),
        email: user?.email,
      });
    }
    if (onAuthSuccess) {
      await onAuthSuccess();
      return;
    }
    window.location.assign(resolvedNext);
  }

  async function onEmail(event: React.FormEvent) {
    event.preventDefault();
    if (missingTerms("email")) return;
    setPending(true);
    setError("");
    track("auth_submit_attempt", {
      mode,
      method: "email",
      nextPath: resolvedNext,
    });
    try {
      const cred = register
        ? await createUserWithEmailAndPassword(firebaseAuth(), email.trim(), password)
        : await signInWithEmailAndPassword(firebaseAuth(), email.trim(), password);
      if (register && !cred.user.emailVerified) {
        // A delivery failure must not strand a created account; the trial page offers resend.
        await sendEmailVerification(cred.user, { url: `${window.location.origin}/free-trial#claim` }).catch(() => {
          track('auth_verification_send_failed', { mode, method: 'email' });
        });
      }
      const idToken = await cred.user.getIdToken();
      await finish(idToken, register ? "sign_up" : "login", "email");
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "";
      if (msg.includes("停權") || msg.toLowerCase().includes("blocked") || msg.toLowerCase().includes("suspended")) {
        setError(msg);
        setPending(false);
        return;
      }
      const code = caught && typeof caught === "object" && "code" in caught ? String(caught.code) : "";
      track("auth_failed", {
        mode,
        method: "email",
        code: code || "unknown",
        nextPath: resolvedNext,
      });
      setError(t(authErrorKey(code)));
      setPending(false);
    }
  }

  async function onGoogle() {
    track("google_button_click", { mode, method: "google" });
    if (missingTerms("google")) return;
    setPending(true);
    setError("");
    const inAppBrowser = detectInAppBrowser();
    track("auth_submit_attempt", {
      mode,
      method: "google",
      nextPath: resolvedNext,
      inAppBrowser,
    });
    try {
      const cred = await signInWithPopup(firebaseAuth(), new GoogleAuthProvider());
      const created = getAdditionalUserInfo(cred)?.isNewUser === true;
      const idToken = await cred.user.getIdToken();
      await finish(idToken, created ? "sign_up" : "login", "google");
    } catch (caught) {
      const msg = caught instanceof Error ? caught.message : "";
      if (msg.includes("停權") || msg.toLowerCase().includes("blocked") || msg.toLowerCase().includes("suspended")) {
        setError(msg);
        setPending(false);
        return;
      }
      const code = caught && typeof caught === "object" && "code" in caught ? String(caught.code) : "";
      if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
        track("auth_google_cancelled", {
          mode,
          method: "google",
          code,
          nextPath: resolvedNext,
          inAppBrowser,
        });
        setPending(false);
        return;
      }
      track("auth_failed", {
        mode,
        method: "google",
        code: code || "unknown",
        nextPath: resolvedNext,
        inAppBrowser,
      });
      setError(t(authErrorKey(code)));
      setPending(false);
    }
  }

  return (
    <div data-signup-form={register || undefined} className="w-full max-w-md">
      <h1 className={`text-3xl font-bold tracking-tight ${dark ? "text-white" : "text-[#12141c]"}`}>
        {register ? t("auth.signUpTitle") : t("auth.signInTitle")}
      </h1>
      {register ? (
        <div
          className={`mt-4 space-y-2.5 rounded-2xl border p-3.5 text-xs leading-5 ${
            dark
              ? "border-white/15 bg-white/5 text-white"
              : "border-zinc-200 bg-zinc-50/70 text-zinc-700"
          }`}
        >
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              ref={termsRef}
              aria-required="true"
              aria-invalid={termsMissing}
              aria-describedby={termsMissing ? termsErrorId : undefined}
              checked={acceptedLegal}
              onChange={(event) => {
                if (event.currentTarget.checked) track("terms_checked", { mode });
                setTermsMissing(false);
                setAcceptedLegal(event.target.checked);
                if (error) setError("");
              }}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#12141c]"
            />
            <span>
              {t("legal.signUpAcceptPrefix")}{" "}
              <Link
                href="/terms"
                target="_blank"
                onClick={() => track("legal_link_click", { target: "terms" })}
                className={`font-semibold underline ${dark ? "text-white" : "text-[#12141c]"}`}
              >
                {t("legal.terms")}
              </Link>{" "}
              {t("legal.signUpAcceptAnd")}{" "}
              <Link
                href="/privacy"
                target="_blank"
                onClick={() => track("legal_link_click", { target: "privacy" })}
                className={`font-semibold underline ${dark ? "text-white" : "text-[#12141c]"}`}
              >
                {t("legal.privacy")}
              </Link>
              .
            </span>
          </label>
          {termsMissing && <p id={termsErrorId} role="alert" className={`text-sm ${dark ? "text-red-300" : "text-red-700"}`}>{t("legal.mustAccept")}</p>}
          <label className={`flex cursor-pointer items-start gap-2.5 ${dark ? "text-white" : "text-zinc-600"}`}>
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(event) => setMarketingOptIn(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#12141c]"
            />
            <span>{t("legal.acceptMarketing")}</span>
          </label>
        </div>
      ) : null}
      <button
        type="button"
        onClick={() => void onGoogle()}
        disabled={pending}
        className="mt-4 flex w-full items-center justify-center gap-3 rounded-full border border-[#12141c]/15 bg-white px-6 py-3 text-sm font-semibold text-[#12141c] transition-colors hover:bg-zinc-50 disabled:opacity-60"
      >
        <GoogleMark />
        {t("auth.google")}
      </button>
      <p className={`my-6 text-center text-xs uppercase tracking-wide ${dark ? "text-white" : "text-zinc-400"}`}>
        {t("auth.or")}
      </p>
      <form onSubmit={(event) => void onEmail(event)} className="flex flex-col gap-4">
        <label className={`flex flex-col gap-1.5 text-sm font-medium ${dark ? "text-white" : "text-[#12141c]"}`}>
          {t("auth.email")}
          <input
            type="email"
            autoComplete="email"
            required
            placeholder={t("auth.emailPlaceholder")}
            value={email}
            onFocus={() => markFormEngaged("email")}
            onInvalid={(event) => markInvalid("email", event.currentTarget.validity)}
            onChange={(event) => {
              markInputStarted("email", Boolean(event.currentTarget.value));
              setEmail(event.target.value);
            }}
            className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 font-normal text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-[#12141c]"
          />
        </label>
        <label className={`flex flex-col gap-1.5 text-sm font-medium ${dark ? "text-white" : "text-[#12141c]"}`}>
          {t("auth.password")}
          <input
            type="password"
            autoComplete={register ? "new-password" : "current-password"}
            required
            minLength={6}
            placeholder={t("auth.passwordPlaceholder")}
            value={password}
            onFocus={() => markFormEngaged("password")}
            onInvalid={(event) => markInvalid("password", event.currentTarget.validity)}
            onChange={(event) => {
              markInputStarted("password", Boolean(event.currentTarget.value));
              setPassword(event.target.value);
            }}
            className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 font-normal text-zinc-900 outline-none placeholder:text-zinc-400 focus:border-[#12141c]"
          />
        </label>
        {error ? (
          <p className={`text-sm font-medium ${dark ? "text-red-300" : "text-red-600"}`}>{error}</p>
        ) : null}
        <button
          type="submit"
          disabled={pending}
          className={
            dark
              ? "rounded-full border border-white/30 bg-white/10 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/15 disabled:opacity-60"
              : "rounded-full bg-[#12141c] px-6 py-3 text-sm font-semibold text-[#c6f24b] transition-colors hover:bg-black disabled:opacity-60"
          }
        >
          {pending ? t("common.loading") : register ? t("auth.signUpSubmit") : t("auth.signInSubmit")}
        </button>
      </form>
      <p className={`mt-6 text-sm ${dark ? "text-white" : "text-zinc-600"}`}>
        {register ? (
          onSwitchMode ? (
            <button
              type="button"
              onClick={() => {
                track("auth_mode_switch", {
                  from: "sign-up",
                  to: "sign-in",
                  nextPath: resolvedNext,
                });
                onSwitchMode("sign-in");
              }}
              className={`cursor-pointer font-semibold underline ${dark ? "text-white" : "text-[#12141c]"}`}
            >
              {t("auth.haveAccount")}
            </button>
          ) : (
            <Link
              href={authSwitchHref("/sign-in", nextPath, referralCode)}
              onClick={() =>
                track("auth_mode_switch", {
                  from: "sign-up",
                  to: "sign-in",
                  nextPath: resolvedNext,
                })
              }
              className={`font-semibold underline ${dark ? "text-white" : "text-[#12141c]"}`}
            >
              {t("auth.haveAccount")}
            </Link>
          )
        ) : onSwitchMode ? (
          <button
            type="button"
            onClick={() => {
              track("auth_mode_switch", {
                from: "sign-in",
                to: "sign-up",
                nextPath: resolvedNext,
              });
              onSwitchMode("sign-up");
            }}
            className={`cursor-pointer font-semibold underline ${dark ? "text-white" : "text-[#12141c]"}`}
          >
            {t("auth.needAccount")}
          </button>
        ) : (
          <Link
            href={authSwitchHref("/sign-up", nextPath, referralCode)}
            onClick={() =>
              track("auth_mode_switch", {
                from: "sign-in",
                to: "sign-up",
                nextPath: resolvedNext,
              })
            }
            className={`font-semibold underline ${dark ? "text-white" : "text-[#12141c]"}`}
          >
            {t("auth.needAccount")}
          </Link>
        )}
      </p>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden>
      <path fill="#4285F4" d="M17.6 9.2c0-.6-.1-1.2-.2-1.8H9v3.4h4.8a4.1 4.1 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.5z" />
      <path fill="#34A853" d="M9 18c2.4 0 4.5-.8 6-2.2l-2.9-2.2c-.8.6-1.9.9-3.1.9-2.4 0-4.4-1.6-5.1-3.8H.9v2.3A9 9 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.9 10.7A5.4 5.4 0 0 1 3.6 9c0-.6.1-1.2.3-1.7V5H.9a9 9 0 0 0 0 8l3-2.3z" />
      <path fill="#EA4335" d="M9 3.6c1.3 0 2.5.5 3.4 1.3L15.1 2A9 9 0 0 0 .9 5l3 2.3C4.6 5.2 6.6 3.6 9 3.6z" />
    </svg>
  );
}
