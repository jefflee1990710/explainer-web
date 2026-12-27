import { redirect } from 'next/navigation';
import { getAuthSession, requireAppUser } from '@/service/auth';
import { resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { dashboardStarters, trialTemplate } from '@/service/canvas/core/starter-cards';
import { serializeCanvasProjectSummary } from '@/presentation/serialize/canvas';
import { listCanvasFolders, serializeCanvasFolder } from '@/service/canvas/use-cases/folders';
import { listCanvasProjects } from '@/service/canvas/use-cases/projects';
import { listRecentCanvasOpens } from '@/service/canvas/use-cases/recent-canvases';
import { createCanvasFromStarterTemplate } from '@/service/canvas/use-cases/workspace';
import { getRequestLocale } from '@/util/i18n/request-locale';
import { canvasPageHref } from './canvas-href';
import { CanvasDashboard } from './canvas-dashboard';

export const dynamic = 'force-dynamic';
export const maxDuration = 800;

export default async function CanvasPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  // Keep links from old shares and notifications working without opening a default canvas.
  const id = Array.isArray(params.id) ? params.id[0] : params.id;
  if (id) redirect(/^[a-f\d]{24}$/i.test(id) ? canvasPageHref(id, params) : '/app/canvas');
  if (!(await getAuthSession())) {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string') next.set(key, value);
    }
    const destination = `/app/canvas${next.size ? `?${next}` : ''}`;
    redirect(`/sign-in?next=${encodeURIComponent(destination)}`);
  }
  const user = await requireAppUser();
  const { clerkUserId } = user;
  const requestedLocale = await getRequestLocale();
  // Retain launch intent through sign-in, but never forward it to the editor.
  const { trial, template: raw, ...editorParams } = params;
  const template = (Array.isArray(raw) ? raw[0] : raw) ?? trialTemplate(trial);
  if (template) {
    const created = await createCanvasFromStarterTemplate(clerkUserId, template, requestedLocale);
    if (created) redirect(canvasPageHref(created, editorParams));
  }
  const [projects, folders, opened] = await Promise.all([
    listCanvasProjects(clerkUserId), listCanvasFolders(clerkUserId), listRecentCanvasOpens(clerkUserId),
  ]);
  return <CanvasDashboard locale={requestedLocale} folders={folders.map(serializeCanvasFolder)}
    cards={dashboardStarters()} verifyWelcome={user.welcomeCreditPending === true}
    empty={user.welcomeCreditPending === undefined && !user.welcomeCreditGrantedAt && !user.trialExpiresAt && resolveUserUsdBalance(user).creditUsd <= 0}
    projects={projects.map(project => serializeCanvasProjectSummary(project, clerkUserId))}
    opened={Object.fromEntries(projects.flatMap(({ _id }) => {
      const key = _id.toHexString();
      return opened[key] ? [[key, opened[key]]] : [];
    }))} />;
}
