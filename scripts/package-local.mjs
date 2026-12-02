import {execFileSync} from 'node:child_process';
import {mkdtempSync,renameSync,rmSync} from 'node:fs';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
const archive=path.resolve(root,'../orbit-workbench-local.tar.gz');
const include=['.gitignore','.gitattributes','README.md','README.zh-CN.md','package.json','server.mjs','lib','scripts','dist','config/integrations.json','deploy','docs/local-deployment-design.md','docs/deployment.zh-CN.md','docs/service-integration.md','tests'];
const options={cwd:root,windowsHide:true,encoding:'utf8'};
const stage=mkdtempSync(path.join(path.dirname(archive),'.orbit-package-'));
const temporary=path.join(stage,'release.tar.gz');
try {
  if (execFileSync('tar',['--version'],options).includes('bsdtar')) {
    // Windows file modes do not express Unix group or other write permissions reliably.
    const inventory=execFileSync('tar',['--format','mtree','--options','mtree:!all,mtree:type','-cf','-',...include],options);
    const entries=inventory.trimEnd().split(/\r?\n/).slice(1).map(line=>{
      if (line.endsWith(' type=dir')) return line+' mode=0755';
      if (!line.endsWith(' type=file')) throw new Error('部署包包含非普通文件：'+line);
      return line+(line.endsWith('.sh type=file')?' mode=0755':' mode=0644');
    });
    execFileSync('tar',['-czf',temporary,'@-'],{...options,input:['#mtree',...entries,''].join('\n')});
  } else {
    execFileSync('tar',['--mode=u=rwX,go=rX','-czf',temporary,...include],options);
  }
  renameSync(temporary,archive);
} finally {
  rmSync(stage,{recursive:true,force:true});
}
console.log(archive);
