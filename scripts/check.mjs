import {spawnSync} from 'node:child_process';
import {readdir} from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const files=['server.mjs'];
for(const dir of ['lib','scripts','dist'])for(const name of await readdir(path.join(root,dir)))if(/\.(mjs|js)$/.test(name))files.push(`${dir}/${name}`);
for(const file of files){const result=spawnSync(process.execPath,['--check',path.join(root,file)],{stdio:'inherit',windowsHide:true});if(result.status!==0)process.exit(result.status||1);}
const tests=(await readdir(path.join(root,'tests'))).filter(f=>f.endsWith('.test.mjs')).map(f=>path.join(root,'tests',f));
const result=spawnSync(process.execPath,['--test','--test-concurrency=1',...tests],{stdio:'inherit',windowsHide:true});process.exitCode=result.status??1;
