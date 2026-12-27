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
  operatorUnsubscribeHtml,
  operatorUnsubscribeSubject,
  operatorUnsubscribeText,
  type OperatorAccountCopy,
  type OperatorSubscriptionCopy,
  type OperatorUnsubscribeCopy,
} from "@/service/notify/operator-notice";

// Await SMTP in the current request. after() can be dropped on Vercel without a log.
async function deliver(run: () => Promise<void>, label: string) {
  try {
    await run();
  } catch (error) {
    console.error(`[notify] operator ${label} email failed`, error);
  }
}

async function sendOperatorMail(label: string, mail: { subject: string; text: string; html: string }) {
  if (!isSmtpConfigured()) {
    console.error(`[notify] operator ${label} email skipped: SMTP is not configured`);
    return;
  }
  await sendMail({ to: OPERATOR_NOTIFY_EMAIL, ...mail });
  console.info(`[notify] operator ${label} email sent`);
}

export async function scheduleOperatorVideoEmail(job: CanvasJob) {
  await deliver(async () => {
    const user = await (await usersCollection()).findOne({ clerkUserId: job.clerkUserId });
    if (!user?.email) return;
    await sendOperatorActivityEmail({
      kind: "video_generated", name: user.name, email: user.email, at: job.updatedAt,
      source: job.modelId, referenceId: job._id.toHexString(), canvasId: job.canvasId.toHexString(),
    });
  }, "video_generated");
}

export async function scheduleOperatorCanvasEmail(project: CanvasProject) {
  await deliver(async () => {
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
  await sendOperatorMail(copy.kind, {
    subject: operatorActivitySubject(copy),
    text: operatorActivityText(copy),
    html: operatorActivityHtml(copy),
  });
}

export async function scheduleOperatorActivityEmail(copy: OperatorActivityCopy) {
  if (!copy.email) return;
  await deliver(() => sendOperatorActivityEmail(copy), copy.kind);
}

export async function scheduleOperatorAccountEmail(copy: OperatorAccountCopy) {
  if (!copy.email) return;
  await deliver(() => sendOperatorMail("account", {
    subject: operatorAccountSubject(copy),
    text: operatorAccountText(copy),
    html: operatorAccountHtml(copy),
  }), "account");
}

export async function scheduleOperatorSubscriptionEmail(copy: OperatorSubscriptionCopy) {
  if (!copy.email) return;
  await deliver(() => sendOperatorMail("subscription", {
    subject: operatorSubscriptionSubject(copy),
    text: operatorSubscriptionText(copy),
    html: operatorSubscriptionHtml(copy),
  }), "subscription");
}

export async function sendOperatorUnsubscribeEmail(copy: OperatorUnsubscribeCopy) {
  if (!copy.email) return;
  await sendOperatorMail("unsubscribe", {
    subject: operatorUnsubscribeSubject(copy),
    text: operatorUnsubscribeText(copy),
    html: operatorUnsubscribeHtml(copy),
  });
}
