import crypto from 'node:crypto';import AppError from '../errors/AppError.js';
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buffer){let bits=0,value=0,result='';for(const byte of buffer){value=(value<<8)|byte;bits+=8;while(bits>=5){result+=alphabet[(value>>>(bits-5))&31];bits-=5;}}if(bits)result+=alphabet[(value<<(5-bits))&31];return result;}
export function totp(secret,counter){const buffer=Buffer.alloc(8);buffer.writeBigUInt64BE(BigInt(counter));const hash=crypto.createHmac('sha1',secret).update(buffer).digest(),offset=hash.at(-1)&15;return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
export function totpCounter(secret,code,lastCounter=-1,at=Date.now()){
 if(!/^\d{6}$/.test(String(code)))return null;
 const current=Math.floor(at/30000);for(const c of[current-1,current,current+1])if(c>lastCounter&&crypto.timingSafeEqual(Buffer.from(totp(secret,c)),Buffer.from(String(code))))return c;return null;
}
function key(){const value=process.env.MFA_ENCRYPTION_KEY;if(!/^[a-f\d]{64}$/i.test(value||''))throw new AppError(503,'MFA encryption key is not configured');return Buffer.from(value,'hex');}
export function encryptMfa(secret){const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key(),iv);const data=Buffer.concat([cipher.update(secret),cipher.final()]);return[iv.toString('base64url'),cipher.getAuthTag().toString('base64url'),data.toString('base64url')].join('.');}
export function decryptMfa(value){const[iv,tag,data]=String(value).split('.'),decipher=crypto.createDecipheriv('aes-256-gcm',key(),Buffer.from(iv,'base64url'));decipher.setAuthTag(Buffer.from(tag,'base64url'));return Buffer.concat([decipher.update(Buffer.from(data,'base64url')),decipher.final()]);}
