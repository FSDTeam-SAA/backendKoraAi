import test from 'node:test';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {totp,totpCounter,base32,encryptMfa,decryptMfa} from '../utils/novyaMfa.js';
import {verifyProviderSignature} from '../route/novyaProviderEvents.route.js';
import {auditRedact} from '../utils/novyaHelpers.js';
test('TOTP matches RFC counter vector and rejects a reused counter',()=>{
 const secret=Buffer.from('12345678901234567890');assert.equal(totp(secret,1),'287082');assert.equal(totpCounter(secret,'287082',-1,59000),1);assert.equal(totpCounter(secret,'287082',1,59000),null);assert.equal(base32(Buffer.from('foo')),'MZXW6');
});
test('MFA keys use authenticated encryption and tampering cannot decrypt',()=>{
 const previous=process.env.MFA_ENCRYPTION_KEY;process.env.MFA_ENCRYPTION_KEY='a'.repeat(64);try{const encoded=encryptMfa(Buffer.from('secret'));assert.equal(decryptMfa(encoded).toString(),'secret');const parts=encoded.split('.');parts[2]=Buffer.from('wrong').toString('base64url');assert.throws(()=>decryptMfa(parts.join('.')));}finally{if(previous===undefined)delete process.env.MFA_ENCRYPTION_KEY;else process.env.MFA_ENCRYPTION_KEY=previous;}
});
test('provider callbacks are byte-bound, timestamp-bound and signed',()=>{
 const body=Buffer.from('{"id":"test"}'),timestamp='1000',secret='test-only',signature=crypto.createHmac('sha256',secret).update(`${timestamp}.`).update(body).digest('hex');
 assert.equal(verifyProviderSignature(body,timestamp,signature,secret,1000000),true);assert.equal(verifyProviderSignature(Buffer.from('{}'),timestamp,signature,secret,1000000),false);assert.equal(verifyProviderSignature(body,timestamp,signature,secret,2000000),false);
});
test('audit snapshots omit secrets and purpose-sensitive compensation fields',()=>{assert.deepEqual(auditRedact({name:'Test',password:'secret',mfa:{secret:'secret',enabled:true},compensation:{salary:9},meta:{otp:'123456',result:'ok'}}),{name:'Test',mfa:{enabled:true},meta:{result:'ok'}});});
