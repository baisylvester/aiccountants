import { spawn } from 'node:child_process';
const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port','8101'],{stdio:'inherit',env:{...process.env,APP_URL:process.env.APP_URL||'http://localhost:8101'}});
child.on('exit',code=>process.exit(code??1));
