import { z } from 'zod';
import { ARGOLINK_API, argolinkApiKey } from '@/service/argolink/client';
import { CANVAS_AGENT_MODEL_ID } from './model';
import type { CanvasAgentGenerate } from './loop';

type Part = {type:string; text?:string; image?:URL; data?:Uint8Array; mediaType?:string; filename?:string};
type Output = {type:string; name?:string; call_id?:string; arguments?:string; content?:{type:string;text?:string}[]};

// Direct Responses transport: accept JSON or terminal SSE events without replaying tool effects.
export async function directResponse(input: unknown[], tools: unknown[] = [], fetcher:typeof fetch=fetch, signal?:AbortSignal) {
  const key=argolinkApiKey();
  if(!key)throw Error('ARGOLINK_API_KEY is missing');
  const response=await fetcher(`${ARGOLINK_API}/v1/responses`,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({model:CANVAS_AGENT_MODEL_ID,input,tools,reasoning:{effort:'low'},max_output_tokens:8192,stream:false}),signal:signal??AbortSignal.timeout(60000)});
  const text=await response.text();
  let data;
  try { data=JSON.parse(text); } catch {
    const events=text.split('\n').filter(line=>line.startsWith('data: ')).map(line=>{try{return JSON.parse(line.slice(6));}catch{return null;}});
    data=events.findLast(event=>event?.type==='response.completed'||event?.type==='response.failed')?.response;
  }
  if(!response.ok || !data || data.error || data.status!=='completed' || !Array.isArray(data.output))throw Error('ArgoLink Assistant request failed: '+(data?.error?.code??response.status));
  return data.output as Output[];
}

export function directContent(content:string|Part[]) {
  return typeof content==='string'?content:content.map(part=>{
    if(part.type==='text')return {type:'input_text',text:part.text};
    if(part.type==='image')return {type:'input_image',image_url:String(part.image)};
    const data=`data:${part.mediaType};base64,${Buffer.from(part.data!).toString('base64')}`;
    return part.mediaType?.startsWith('image/')?{type:'input_image',image_url:data}:{type:'input_file',filename:part.filename,file_data:data};
  });
}

export const directGenerate:CanvasAgentGenerate=async({system,messages,tools={},maxSteps})=>{
  const input:unknown[]=[{role:'developer',content:system},...messages.map(message=>({role:message.role,content:directContent(message.content)}))];
  const schemas=new Map(Object.entries(tools).map(([name,t])=>[name,t.inputSchema as z.ZodType]));
  const definitions=Object.entries(tools).map(([name,t])=>({type:'function',name,description:t.description,parameters:z.toJSONSchema(schemas.get(name)!),strict:false}));
  for(let step=0;step<maxSteps;step++){
    const output=await directResponse(input,definitions);
    const calls=output.filter(item=>item.type==='function_call');
    const text=output.flatMap(item=>item.content??[]).filter(part=>part.type==='output_text').map(part=>part.text??'').join('\n').trim();
    if(!calls.length)return {text,endedOnToolCalls:false};
    input.push(...output);
    let stop=false;
    for(const call of calls){
      let result:unknown;
      try {
        const schema=schemas.get(call.name!);
        const handler=tools[call.name!];
        if(!schema||!handler?.execute)throw Error('Unknown tool');
        const args=schema.parse(JSON.parse(call.arguments??'{}'));
        result=await (handler.execute as (input:unknown,options:{toolCallId:string;messages:[];context:object})=>unknown)(args,{toolCallId:call.call_id!,messages:[],context:{}});
        stop ||= call.name==='ask_user'||call.name==='request_execution';
      }catch(error){result={error:error instanceof Error?error.message:'Tool failed'};}
      input.push({type:'function_call_output',call_id:call.call_id,output:JSON.stringify(result??null)});
      if(stop)break;
    }
    if(stop||step===maxSteps-1)return {text,endedOnToolCalls:true};
  }
  return {text:'',endedOnToolCalls:true};
};
