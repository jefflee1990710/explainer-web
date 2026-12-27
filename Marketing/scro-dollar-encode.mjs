import {readFile,writeFile} from 'node:fs/promises';
for (const id of process.argv.slice(2)) {
 const bytes=await readFile(`Marketing/scro-dollar-${id}.${id==='C'?'mp4':'jpg'}`);
 for(let offset=0;offset<bytes.length;offset+=3600000) await writeFile(`/tmp/scro-dollar-${id}-${offset/3600000}.b64`,bytes.subarray(offset,offset+3600000).toString('base64'),{flag:'wx'});
 console.log(id,bytes.length);
}
