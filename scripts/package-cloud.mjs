import { readdir,mkdir,copyFile,readFile,writeFile,mkdtemp,rm } from 'node:fs/promises';
import { createReadStream,createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const version=JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version;
const args=process.argv.slice(2);const withImages=args.includes('--with-images');
const position=args.indexOf('--output');if(position<0||!args[position+1])throw new Error('Use node scripts/package-cloud.mjs --output DIRECTORY [--with-images].');
const output=path.resolve(args[position+1]);await mkdir(output,{recursive:true});
const stage=await mkdtemp(path.join(tmpdir(),'aicc-release-'));
const allowed=['Dockerfile','.dockerignore','.gitignore','.gitattributes','.env.example','README.md','next.config.ts','next-env.d.ts','package.json','package-lock.json','tsconfig.json','vitest.config.ts','app','components','server','worker','db','public','scripts','cloud','docs','legacy','site','.github'];
const excluded=new Set(['cloud.env','backup-private-key.pem','backup-legacy-key.txt','backups','diagnostics','node_modules','.next','.git','.data','.agent-home']);
const files=[];
async function copy(relative){
  const segments=relative.split('/');const name=segments.at(-1);
  if(segments.some(s=>excluded.has(s)||s.startsWith('.backup-'))||(name.startsWith('.env')&&name!=='.env.example')||/\.(?:aiccbackup|log|tsbuildinfo|zip|tar\.gz)$/.test(name))return;
  const source=path.join(root,relative);const entries=await readdir(source,{withFileTypes:true}).catch(error=>{if(error.code==='ENOTDIR')return null;throw error;});
  if(entries){for(const entry of entries){if(entry.isSymbolicLink())throw new Error('Release source contains a symbolic link.');await copy(`${relative}/${entry.name}`);}return;}
  const bytes=await readFile(source);const target=path.join(stage,relative);await mkdir(path.dirname(target),{recursive:true});await copyFile(source,target);
  files.push({path:relative,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
}
async function run(command,arguments_){await new Promise((resolve,reject)=>{const child=spawn(command,arguments_,{stdio:'inherit'});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(`${command} failed (${code}).`)));});}
async function digest(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest('hex');}
try{
  for(const relative of allowed)await copy(relative);
  if(files.some(f=>f.path==='cloud/cloud.env'||f.path.startsWith('cloud/backup-')||f.path.includes('/backups/')||f.path==='.env'))throw new Error('Private configuration entered the release.');
  const manifest={name:'AIccountants cloud source release',version,target:'Existing Linux VM with Docker Compose',containsCredentials:false,includesPrebuiltImages:withImages,files:files.sort((a,b)=>a.path.localeCompare(b.path))};
  await writeFile(path.join(stage,'RELEASE-MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');
  const archive=path.join(output,`AIccountants-Cloud-${version}.tar.gz`);
  await run('tar',['-czf',archive,'-C',stage,'.']);
  const checksums=[`${await digest(archive)}  ${path.basename(archive)}`];
  if(withImages){
    const imageArchive=path.join(output,`AIccountants-Images-${version}.tar.gz`);
    const child=spawn('docker',['save',`aiccountants-launcher:${version}`,`aiccountants-worker:${version}`],{stdio:['ignore','pipe','inherit']});
    const exit=new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(`docker save failed (${code}).`)));});
    await Promise.all([pipeline(child.stdout,createGzip(),createWriteStream(imageArchive)),exit]);checksums.push(`${await digest(imageArchive)}  ${path.basename(imageArchive)}`);
  }
  await writeFile(path.join(output,'SHA256SUMS.txt'),checksums.join('\n')+'\n');
  await copyFile(path.join(root,'cloud','README.md'),path.join(output,'Cloud-Launch-Guide.md'));
  console.log(`Packaged AIccountants ${version}: ${files.length} source files; credentials excluded; prebuilt app images ${withImages?'included separately':'not included (build on VM or use the release workflow)'}.`);
}finally{await rm(stage,{recursive:true,force:true});}
