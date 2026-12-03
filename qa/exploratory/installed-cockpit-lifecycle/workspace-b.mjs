import { existsSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { member } from './accounts.mjs';

const directory=process.env.QA_PWA_COORDINATION;
const account=await member(process.env.QA_BASE,process.env.QA_FIRST_BOOTSTRAP,'Synthetic PWA B');
account.origin=account.origin.replace('127.0.0.1','localhost');
writeFileSync(directory+'/workspace-b.json',JSON.stringify(account),{mode:0o600});
for(let i=0;i<300&&!existsSync(directory+'/done');i++)await delay(1000);
