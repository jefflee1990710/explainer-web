import { apiError, apiJson, fromResult, withApiUser } from '@/service/api/respond';
import { createCanvasProject, getCanvasProject, listCanvasProjects, saveCanvasProject } from '@/service/canvas/use-cases/projects';
import { uploadCanvasMediaFromFormData } from '@/service/canvas/use-cases/media-upload';
import { desktopPatch } from '@/service/canvas/use-cases/desktop';
import { serializeCanvasProject } from '@/presentation/serialize/canvas';
import { pollCanvasJobsAction, runCanvasNodeAction } from '@/presentation/actions/canvas';
import { getCanvasModelCatalog } from '@/service/canvas/catalog/model-catalog';
import type { CanvasProject } from '@/model/canvas';

function snapshot(project: CanvasProject, user: string) {
  const {id,title,updatedAt,nodes,edges,groups,viewport} = serializeCanvasProject(project,user);
  return apiJson({id,title,updatedAt,nodes,edges,groups,viewport,
    readOnly: project.clerkUserId !== user || !!project.editorUserIds?.length});
}

export const GET = withApiUser(async ({auth,request}) => {
  const user = auth.user.clerkUserId;
  const id = new URL(request.url).searchParams.get('id');
  if (id === null) {
    const projects = await listCanvasProjects(user);
    const catalog = await getCanvasModelCatalog();
    const models = catalog.filter(m=>!m.hiddenInSidebar && m.available !== false && m.basePriceUsd !== null)
      .map(({id,name,inputs,output,presets,defaultPresetId,basePriceUsd})=>({id,name,inputs,output,presets,defaultPresetId,basePriceUsd}));
    return apiJson({models,projects:projects.map(p=>({id:String(p._id),title:p.title,thumbnail:p.thumbnailUrl,count:p.nodeCount}))});
  }
  const project = await getCanvasProject(user,id);
  return project ? snapshot(project,user) : apiError('Canvas not found',404);
});

export const POST = withApiUser(async ({auth,request}) => {
  const user = auth.user.clerkUserId;
  if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
    const form = await request.formData().catch(()=>null);
    if (!form) return apiError('Invalid upload');
    return fromResult(await uploadCanvasMediaFromFormData(user,form),201);
  }
  const body = await request.json().catch(()=>null);
  if (body?.action) {
    if (typeof body.id !== 'string') return apiError('Canvas required');
    const project = await getCanvasProject(user,body.id);
    if (!project || project.clerkUserId !== user || project.editorUserIds?.length) return apiError('Private canvas required',403);
    if (body.action === 'poll' && typeof body.jobId === 'string') {
      const {jobs} = await pollCanvasJobsAction({canvasId:body.id,jobIds:[body.jobId]});
      const job = jobs.find(j=>j.id === body.jobId && j.canvasId === body.id);
      return job ? apiJson({status:job.status}) : apiError('Job not found',404);
    }
    if (body.action !== 'run' || body.confirmed !== true || !project.nodes.some(n=>n.id === body.nodeId && n.type === 'model')) return apiError('Confirm a model node');
    if (project.updatedAt.toISOString() !== body.updatedAt) return apiError('Canvas changed',409);
    const result = await runCanvasNodeAction({canvasId:body.id,nodeId:body.nodeId});
    if (!result.ok) return apiError(result.error);
    if ('job' in result) return apiJson({jobId:result.job.id,status:result.job.status});
    return apiJson({status:'waitingForUpstream'});
  }
  if (typeof body?.title !== 'string' || !body.title.trim()) return apiError('Title required');
  let patch;
  if (body.graph) {
    try { patch = desktopPatch({nodes:[],edges:[]},{...body.graph,updatedAt:new Date().toISOString()},user); }
    catch { return apiError('Unsupported nodes, media or connections. Check local project.',422); }
  }
  const thumbnailUrl = patch?.nodes.find(n=>n.data.mediaKind === 'image')?.data.mediaUrl;
  return snapshot(await createCanvasProject(user,{title:body.title.trim().slice(0,120),...patch,thumbnailUrl}),user);
});

export const PUT = withApiUser(async ({auth,request}) => {
  const user = auth.user.clerkUserId;
  const id = new URL(request.url).searchParams.get('id') ?? '';
  const project = await getCanvasProject(user,id);
  if (!project) return apiError('Canvas not found',404);
  if (project.clerkUserId !== user || project.editorUserIds?.length) return apiError('Edit shared canvases on the web',403);
  const body = await request.json().catch(()=>null);
  if (body?.updatedAt !== project.updatedAt.toISOString()) return apiError('Canvas changed',409);
  let patch;
  try { patch = desktopPatch(project,body,user); }
  catch { return apiError('Check node types and connection ports',422); }
  const saved = await saveCanvasProject(user,id,patch,undefined,project.updatedAt);
  return saved ? snapshot(saved,user) : apiError('Canvas changed',409);
});
