import {randomBytes,generateKeyPairSync} from 'node:crypto';
import {existsSync,writeFileSync} from 'node:fs';
if(existsSync('.env')){console.log('.env already exists; not overwritten');process.exit(0)}
const random=()=>randomBytes(32).toString('hex');
const {privateKey,publicKey}=generateKeyPairSync('ed25519');
const env={POSTGRES_PASSWORD:random(),JWT_SECRET:random(),SERVICE_API_KEY:random(),WEBHOOK_SECRET:random(),GUEST_SECRET:random(),DEMO_PASSWORD:'DemoCinema!2026',WEB_ORIGIN:'http://localhost:5173',PUBLIC_API_URL:'http://localhost:3000',COOKIE_SECURE:'false',SERVICE_PRIVATE_KEY:privateKey.export({format:'der',type:'pkcs8'}).toString('base64'),SERVICE_PUBLIC_KEY:publicKey.export({format:'der',type:'spki'}).toString('base64')};
writeFileSync('.env',Object.entries(env).map(([k,v])=>`${k}=${v}`).join('\n')+'\n',{mode:0o600,flag:'wx'});console.log('Created .env with random keys. Demo only.');
