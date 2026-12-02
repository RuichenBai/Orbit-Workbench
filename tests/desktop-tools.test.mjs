import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cpuUsage,linuxMemory,capacity} from '../lib/metrics.mjs';
import {loopbackTarget} from '../dist/core.js';
import net from 'node:net';
import {portReachable} from '../lib/service-status.mjs';

test('local port status changes after a registered service stops',async t=>{
  const listener=net.createServer(socket=>socket.end());
  t.after(()=>{if(listener.listening)listener.close();});
  await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));
  const target={hosts:['127.0.0.1'],port:listener.address().port};
  assert.equal(await portReachable(target),true);
  await new Promise(resolve=>listener.close(resolve));
  assert.equal(await portReachable(target),false);
});

test('CPU uses elapsed ticks and Linux RAM discounts available cache', () => {
  assert.equal(cpuUsage({idle:200,total:500},{idle:230,total:550}),40);
  assert.equal(cpuUsage({idle:2,total:5},{idle:2,total:5}),null);
  const {memory,swap}=linuxMemory('MemTotal: 1024 kB\nMemFree: 10 kB\nMemAvailable: 256 kB\nSwapTotal: 0 kB\nSwapFree: 0 kB\n');
  assert.deepEqual(memory,{total:1048576,used:786432,percent:75});
  assert.deepEqual(swap,{total:0,used:0,percent:null});
  assert.equal(linuxMemory('MemTotal: 5 kB\n').memory,null);
  assert.equal(capacity(10,undefined),null);
});

test('service port checks use numeric loopback destinations only', () => {
  assert.deepEqual(loopbackTarget('http://localhost:8188/'),{hosts:['127.0.0.1','::1'],port:8188});
  assert.deepEqual(loopbackTarget('https://[::1]/'),{hosts:['::1'],port:443});
  for (const url of ['http://localhost.example/','http://192.168.1.1/','https://user@localhost/','file:///tmp/test']) {
    assert.equal(loopbackTarget(url),null);
  }
});
