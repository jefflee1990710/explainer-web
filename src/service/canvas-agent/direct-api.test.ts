import test from 'node:test';
import assert from 'node:assert/strict';
import { tool } from 'ai';
import { z } from 'zod';
import { directGenerate } from './direct-api';

test('direct API validates tool arguments, returns outputs, and parses terminal SSE', async()=>{
  const original=globalThis.fetch, key=process.env.ARGOLINK_API_KEY;
  process.env.ARGOLINK_API_KEY='test';
  let requests=0, executed=0;
  globalThis.fetch=async(_,init)=>{
    const body=JSON.parse(String(init?.body));
    assert.equal(body.model,'gpt-6.3-astra');
    requests++;
    if(requests===1)return Response.json({status:'completed',output:[{type:'function_call',name:'check',call_id:'a',arguments:'{"value":"invalid"}'}]});
    if(requests===2){
      assert.match(body.input.at(-1).output,/error/);
      return Response.json({status:'completed',output:[{type:'function_call',name:'check',call_id:'b',arguments:'{"value":2}'}]});
    }
    assert.equal(body.input.at(-1).output,'{"value":2}');
    return new Response('event: response.completed\ndata: '+JSON.stringify({type:'response.completed',response:{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'Done'}]}]}})+'\n\n');
  };
  try {
    const result=await directGenerate({system:'test',messages:[{role:'user',content:'test'}],maxSteps:3,tools:{check:tool({inputSchema:z.object({value:z.number()}),execute:async args=>{executed++;return args;}})}});
    assert.equal(executed,1);assert.equal(requests,3);assert.deepEqual(result,{text:'Done',endedOnToolCalls:false});
    let later=0;
    globalThis.fetch=async()=>Response.json({status:'completed',output:[
      {type:'function_call',name:'request_execution',call_id:'c',arguments:'{}'},
      {type:'function_call',name:'later',call_id:'d',arguments:'{}'},
    ]});
    const stopped=await directGenerate({system:'test',messages:[],maxSteps:3,tools:{
      request_execution:tool({inputSchema:z.object({}),execute:async()=>({pending:true})}),
      later:tool({inputSchema:z.object({}),execute:async()=>{later++;return {};}}),
    }});
    assert.equal(stopped.endedOnToolCalls,true);assert.equal(later,0);
  }finally{globalThis.fetch=original;if(key===undefined)delete process.env.ARGOLINK_API_KEY;else process.env.ARGOLINK_API_KEY=key;}
});
