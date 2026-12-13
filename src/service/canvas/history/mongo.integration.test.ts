import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { MongoClient, ObjectId, type Collection } from 'mongodb';
import type { CanvasProject } from '@/model/canvas';
import { recordCanvasRevision, type RevisionRecord } from '@/dao/canvas-revisions';

test('disposable local replica set: concurrent histories serialize and revision failures roll back canvas saves', {timeout:60_000,skip:!existsSync('/usr/local/bin/mongod') && 'Local mongod is unavailable; no downloads permitted'}, async () => {
 const server=createServer();server.listen(0,'127.0.0.1');await once(server,'listening');
 const address=server.address();assert.ok(address && typeof address!=='string');const port=address.port;
 await new Promise<void>(resolve=>server.close(()=>resolve()));
 const dir=await mkdtemp(join(tmpdir(),'scro-history-test-'));
 const process=spawn('/usr/local/bin/mongod',['--dbpath',dir,'--port',String(port),'--bind_ip','127.0.0.1','--replSet','historyTest','--nounixsocket','--quiet'],{stdio:'ignore'});
 let client:MongoClient|undefined;
 const direct=new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`,{serverSelectionTimeoutMS:300});
 try {
  let started=false;
  for(let attempt=0;attempt<80;attempt++) {try {await direct.connect();started=true;break;} catch {await new Promise(resolve=>setTimeout(resolve,100));}}
  assert.ok(started,'local mongod did not start');
  await direct.db('admin').command({replSetInitiate:{_id:'historyTest',members:[{_id:0,host:`127.0.0.1:${port}`}]}});
  client=new MongoClient(`mongodb://127.0.0.1:${port}/?replicaSet=historyTest`,{serverSelectionTimeoutMS:15_000});await client.connect();
  const projects=client.db('isolated_history').collection<CanvasProject>('projects');
  const revisions=client.db('isolated_history').collection<RevisionRecord>('revisions');
  await revisions.createIndex({canvasId:1,version:1},{unique:true});
  const project={_id:new ObjectId(),clerkUserId:'fixture-owner',title:'Initial',nodes:[],edges:[],viewport:{x:0,y:0,zoom:1},createdAt:new Date(),updatedAt:new Date()} satisfies CanvasProject;
  await projects.insertOne(project);
  const save=async(title:string, fail=false)=> {
   const session=client!.startSession();
   try {await session.withTransaction(async()=>{
    const before=await projects.findOne({_id:project._id},{session});assert.ok(before);
    const after=await projects.findOneAndUpdate({_id:project._id},{$set:{title}},{session,returnDocument:'after'});assert.ok(after);
    await recordCanvasRevision(before,after,'fixture-owner','manual',session,{projects,revisions:fail?{insertOne:async()=>{throw new Error('injected revision failure');}} as unknown as Collection<RevisionRecord>:revisions});
   });} finally {await session.endSession();}
  };
  await Promise.all([save('Concurrent A'),save('Concurrent B')]);
  const rows=await revisions.find().sort({version:1}).toArray();
  assert.deepEqual(rows.map(row=>row.version),[1,2,3]);
  const saved=await projects.findOne({_id:project._id});assert.ok(saved);
  assert.equal((saved as CanvasProject & {historyVersion:number}).historyVersion,3);
  assert.equal(rows[2].changes[0].after,saved.title);
  assert.equal(rows[2].changes[0].before,rows[1].changes[0].after);
  await assert.rejects(save('Must roll back',true),/injected revision failure/);
  assert.equal((await projects.findOne({_id:project._id}))?.title,saved.title);
  assert.equal(await revisions.countDocuments(),3);
 } finally {
  await client?.close();await direct.close();
  if(process.exitCode===null) {const exited=once(process,'exit');process.kill('SIGTERM');await exited;}
  await rm(dir,{recursive:true,force:true});
 }
});
