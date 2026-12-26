import { redirect } from 'next/navigation';
import { getAuthSession, requireAppUser } from '@/service/auth';
import { resolveUserUsdBalance } from '@/service/billing/credit-balance';
import { safeCanvasAgentMessage, serializeCanvasProject, serializeCanvasProjectSummary } from '@/presentation/serialize/canvas';
import { loadCanvasWorkspaceData, openCanvasProject } from '@/service/canvas/use-cases/workspace';
import { canvasPageHref } from '../canvas-href';
import { CanvasWorkspace } from '../canvas-workspace';
import { ChallengeProvider } from '../challenge-context';
import { campaign } from '@/service/challenge/entries';

export const dynamic = 'force-dynamic';
export const maxDuration = 800;

export default async function CanvasEditorPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const search = await searchParams;
  if (!/^[a-f\d]{24}$/i.test(id)) redirect('/app/canvas');
  if (!(await getAuthSession())) {
    redirect(`/sign-in?next=${encodeURIComponent(canvasPageHref(id, search))}`);
  }
  const user = await requireAppUser();
  const activeProject = await openCanvasProject(user.clerkUserId, id);
  if (!activeProject) redirect('/app/canvas');
  const { catalog, assets, projects, agentPage } = await loadCanvasWorkspaceData(user.clerkUserId, activeProject);
  const balance = resolveUserUsdBalance(user);
  return (
    <ChallengeProvider open={campaign()?.open ?? false}>
    <CanvasWorkspace
      key={activeProject._id.toHexString()}
      initialProject={serializeCanvasProject(activeProject, user.clerkUserId)}
      initialProjects={projects.map(project => serializeCanvasProjectSummary(project, user.clerkUserId))}
      initialModels={catalog}
      initialAssets={assets}
      initialCreditUsd={balance.creditUsd}
      initialCreditLimitUsd={balance.creditLimitUsd}
      initialAgentMessages={agentPage.messages.map(safeCanvasAgentMessage)}
      initialAgentHasMore={agentPage.hasMore}
    />
    </ChallengeProvider>
  );
}
