// Offline release tool. Never include this directory or the signing key in an update.
import {generateKeyPairSync,createPublicKey,createHash,sign} from 'node:crypto';
import {lstatSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,basename,dirname} from 'node:path';
import {releaseNotes} from './release-notes.mjs';
import {localDesktopRelease} from '../../database/desktop-local-release.mjs';

const folder=join(homedir(),'.niuma-release-signing'),key=join(folder,'stable-ed25519.pem');
const archive=process.argv[2];
if(!lstatSync(folder,{throwIfNoEntry:false})&&archive==='--init')mkdirSync(folder,{mode:0o700});
const dir=lstatSync(folder);
if(!dir.isDirectory()||dir.uid!==process.getuid()||dir.mode&0o077)throw Error('签名目录权限异常');
if(archive==='--init'&&!lstatSync(key,{throwIfNoEntry:false})){
  const {privateKey}=generateKeyPairSync('ed25519');
  writeFileSync(key,privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o600});
}
const file=lstatSync(key);
if(!file.isFile()||file.uid!==process.getuid()||file.nlink!==1||file.mode&0o077)throw Error('签名文件权限异常');
const privateKey=readFileSync(key);
const publicKey=createPublicKey(privateKey).export({type:'spki',format:'pem'});
if(archive==='--init')console.log(publicKey);
else{
  const {updateKey,verifyManifest}=await import('../../database/update-feed.mjs');
  if(publicKey.trim()!==updateKey.trim())throw Error('签名身份与已安装客户端不一致');
  const bytes=readFileSync(archive),version=localDesktopRelease.version;
  const payload=JSON.stringify({format:1,version,notes:releaseNotes(version),asset:basename(archive),size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
  const envelope={payload,signature:sign(null,Buffer.from(payload),privateKey).toString('base64')};
  verifyManifest(envelope);
  const output=join(dirname(archive),'niuma-stable.json');
  writeFileSync(output,JSON.stringify(envelope)+'\n',{flag:'wx'});
  console.log(output);
}
