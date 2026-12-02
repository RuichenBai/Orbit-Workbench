import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readLan,localPeers,privateIPv4} from '../lib/lan.mjs';
import {supportsManagedNode} from '../lib/node-version.mjs';

test('LAN requires an LTS runtime containing the TLS security fixes',()=>{
  for(const version of ['24.22.2','24.0.0','25.9.0','26.13.0','26.13.1-rc.1','22.23.5'])assert.equal(supportsManagedNode(version,'test'),false);
  for(const version of ['24.22.3','24.23.0','26.13.1','26.14.0'])assert.ok(supportsManagedNode(version,'test'));
  assert.equal(supportsManagedNode('27.0.0',false),false);
});

test('LAN is off without managed configuration and rejects non-private bind addresses',async()=>{
  assert.equal(await readLan(),null);
  for(const ip of ['0.0.0.0','127.0.0.1','::','169.254.1.1','1.1.1.1','172.32.0.1','10.1.2.999','192.168.1.1/24']) {
    assert.equal(privateIPv4(ip),false);
  }
  for(const ip of ['10.0.2.15','172.16.1.1','172.31.255.254','192.168.8.20'])assert.ok(privateIPv4(ip));
});
test('LAN source filter uses the assigned subnet and rejects overly broad masks',()=>{
  const permitted=localPeers('192.168.1.40',25);
  assert.ok(permitted('192.168.1.12'));
  for(const ip of ['192.168.1.140','192.168.2.12','10.0.0.2','127.0.0.1','::1'])assert.equal(permitted(ip),false);
  for(const mask of [0,8,15,33,NaN])assert.throws(()=>localPeers('192.168.1.1',mask));
  assert.throws(()=>localPeers('0.0.0.0',24));
});
