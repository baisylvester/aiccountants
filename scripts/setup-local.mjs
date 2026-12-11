import { readFile,writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
const demo=process.argv.includes('--demo');
let existing;try{existing=await readFile('.env','utf8');}catch{}
if(existing){
  if(demo){const next=/^RUNNER_MODE=/m.test(existing)?existing.replace(/^RUNNER_MODE=.*$/m,'RUNNER_MODE=demo'):`${existing}\nRUNNER_MODE=demo\n`;await writeFile('.env',next);console.log('Existing configuration preserved; synthetic demo mode enabled.');}
  else console.log('Existing .env preserved.');
  console.log('Use the existing APP_SETUP_TOKEN in .env if first-owner setup is still required.');
}else{
  const token=randomBytes(32).toString('base64url');const key=randomBytes(32).toString('base64');const password=randomBytes(24).toString('base64url');
  let text=await readFile('.env.example','utf8');
  text=text.replace(/^APP_SETUP_TOKEN=.*$/m,`APP_SETUP_TOKEN=${token}`).replace(/^TOKEN_ENCRYPTION_KEY=.*$/m,`TOKEN_ENCRYPTION_KEY=${key}`).replace(/^POSTGRES_PASSWORD=.*$/m,`POSTGRES_PASSWORD=${password}`).replace('CHANGE_ME',password);
  if(demo)text=text.replace('RUNNER_MODE=live','RUNNER_MODE=demo');
  await writeFile('.env',text,{flag:'wx',mode:0o600});
  console.log(`Created private .env (${demo?'synthetic demo':'live'} mode).`);
  console.log(`First-owner setup token: ${token}`);
  console.log('Keep this token private. It is needed only for the first workspace owner.');
}
