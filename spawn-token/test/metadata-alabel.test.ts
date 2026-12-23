import {describe,expect,it} from 'vitest';
import {validatePublicHttps,validatePublicMetadata,validateStoredLaunchUri} from '../src/metadata.js';
const publicValue={name:'SPAWN Archivist',symbol:'SPWN',description:'Fictional archivist',image:'https://assets.example.org/image.png',showName:true,createdOn:'https://spawn.example.org',website:'https://spawn.example.org/agents/public-01'};
// An xn-- label is only an A-label when it actually decodes: the URL parser
// leaves a bogus one like xn--a untouched, so the label grammar accepted a
// host that can never be registered or carry a publicly trusted
// certificate, in a subdomain and in the TLD position alike. Permanent
// public token metadata must not point at such a host.
const bogusALabelHosts=['xn--a.example.org','assets.example.xn--a','xn--a90chb.example.org','assets.xn--bcher-kvb.example.org'];
describe('validatePublicHttps refuses an xn-- label that is not a real A-label',()=>{
 it.each(bogusALabelHosts)('rejects https://%s/ as INVALID_PUBLIC_URL',host=>{
  expect(()=>validatePublicHttps(`https://${host}/m.json`)).toThrow('INVALID_PUBLIC_URL');
  expect(()=>validatePublicMetadata({...publicValue,image:`https://${host}/image.png`})).toThrow('INVALID_PUBLIC_URL');
 });
 it.each(['xn--bcher-kva.example.org','assets.example.xn--p1ai','xn--fiqs8s.example.org'])('still accepts the public host %s',host=>{
  expect(()=>validatePublicHttps(`https://${host}/m.json`)).not.toThrow();
 });
 it('keeps stored launch reconstruction on the old rule',()=>{
  expect(()=>validateStoredLaunchUri('https://xn--a.example.org/m.json')).not.toThrow();
 });
});
