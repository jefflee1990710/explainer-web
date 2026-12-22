import { after } from "next/server";
import { usersCollection } from "@/dao";
import type { CanvasJob, CanvasProject } from "@/model/canvas";
import { isSmtpConfigured, sendMail } from "@/service/notify/smtp";
import {
  OPERATOR_NOTIFY_EMAIL,
  operatorActivitySubject,
  operatorActivityText,
  operatorActivityHtml,
  type OperatorActivityCopy,
  operatorAccountHtml,
  operatorAccountSubject,
  operatorAccountText,
  operatorSubscriptionHtml,
  operatorSubscriptionSubject,
  operatorSubscriptionText,
  type OperatorAccountCopy,
  type OperatorSubscriptionCopy,
} from "@/service/notify/operator-notice";

// Keep SMTP off the sign-in and Stripe webhook response.
function schedule(run: () => Promise<void>, label: string) {
  const safe = () =>
    run().catch((error) => {
      console.error(`[notify] operator ${label} email failed`, error);
    });
  try {
    after(safe);
  } catch {
    void safe();
  }
}

export function scheduleOperatorVideoEmail(job: CanvasJob) {
  schedule(async () => {
    if (!isSmtpConfigured()) return;
    const user = await (await usersCollection()).findOne({ clerkUserId: job.clerkUserId });
    if (!user?.email) return;
    await sendOperatorActivityEmail({
      kind: "video_generated", name: user.name, email: user.email, at: job.updatedAt,
      source: job.modelId, referenceId: job._id.toHexString(), canvasId: job.canvasId.toHexString(),
    });
  }, "video_generated");
}

export function scheduleOperatorCanvasEmail(project: CanvasProject) {
  schedule(async () => {
    if (!isSmtpConfigured()) return;
    const user = await (await usersCollection()).findOne({ clerkUserId: project.clerkUserId });
    if (!user?.email) return;
    const copy: OperatorActivityCopy = {
      kind: "canvas_created", name: user.name, email: user.email,
      at: project.createdAt, canvasId: project._id.toHexString(), canvasTitle: project.title,
    };
    await sendOperatorActivityEmail(copy);
  }, "canvas_created");
}

export async function sendOperatorActivityEmail(copy: OperatorActivityCopy) {
  await sendMail({
    to: OPERATOR_NOTIFY_EMAIL,
    subject: operatorActivitySubject(copy),
    text: operatorActivityText(copy),
    html: operatorActivityHtml(copy),
  });
}

export function scheduleOperatorActivityEmail(copy: OperatorActivityCopy) {
  if (!copy.email) return;
  schedule(() => sendOperatorActivityEmail(copy), copy.kind);
}

export function scheduleOperatorAccountEmail(copy: OperatorAccountCopy) {
  if (!copy.email) return;
  schedule(async () => {
    if (!isSmtpConfigured()) return;
    await sendMail({
      to: OPERATOR_NOTIFY_EMAIL,
      subject: operatorAccountSubject(copy),
      text: operatorAccountText(copy),
      html: operatorAccountHtml(copy),
    });
  }, "account");
}

export function scheduleOperatorSubscriptionEmail(copy: OperatorSubscriptionCopy) {
  if (!copy.email) return;
  schedule(async () => {
    if (!isSmtpConfigured()) return;
    await sendMail({
      to: OPERATOR_NOTIFY_EMAIL,
      subject: operatorSubscriptionSubject(copy),
      text: operatorSubscriptionText(copy),
      html: operatorSubscriptionHtml(copy),
    });
  }, "subscription");
}
