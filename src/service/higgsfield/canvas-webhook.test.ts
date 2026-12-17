import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { canvasWebhook, receiveCanvasWebhook } from './canvas-webhook';

test('callbacks are signed per job, ignore forged results and only trigger trusted polling', async()=>{
  const id = new ObjectId().toHexString();
  assert.equal(canvasWebhook(id,'secret','http://localhost:3000'), undefined);
  assert.equal(canvasWebhook(id,'','https://scro.io'), undefined);
  const callback = canvasWebhook(id,'secret','https://scro.io')!;
  assert.ok(!callback.url.includes('secret'));
  const params = new URL(callback.url).searchParams;
  const polled:string[]=[];
  const poll = async(jobId:ObjectId)=>{polled.push(String(jobId));return null;};
  assert.equal(await receiveCanvasWebhook(params,'wrong',poll),false);
  assert.equal(await receiveCanvasWebhook(params,'secret',poll),true);
  params.set('canvasJob',String(new ObjectId()));
  assert.equal(await receiveCanvasWebhook(params,'secret',poll),false);
  assert.deepEqual(polled,[id]);
});
