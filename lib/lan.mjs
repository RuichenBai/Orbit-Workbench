import {X509Certificate, createPrivateKey} from 'node:crypto';
import {lstat, readFile, readdir} from 'node:fs/promises';
import {BlockList,isIPv4} from 'node:net';
import path from 'node:path';
import {supportsManagedNode} from './node-version.mjs';

export const lanName = 'orbit.home.arpa';

export function privateIPv4(address) {
  if (!isIPv4(address)) return false;
  const [a,b] = address.split('.').map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

async function managedFile(file, secret = false) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.uid !== 0 || (stat.mode & (secret ? 0o137 : 0o022))) {
    throw new Error('局域网配置必须由管理员管理：' + path.basename(file));
  }
  return readFile(file, 'utf8');
}

export function localPeers(ip, prefix) {
  const minimum = ip.startsWith('10.') ? 8 : ip.startsWith('172.') ? 12 : 16;
  if (!privateIPv4(ip) || !Number.isInteger(prefix) || prefix < minimum || prefix > 32) throw new Error('局域网网段配置无效');
  const subnet = new BlockList();
  subnet.addSubnet(ip, prefix, 'ipv4');
  return addr => privateIPv4(addr) && subnet.check(addr,'ipv4');
}

export async function readLan(dir) {
  if (!dir) return null;
  let ip;
  try { ip = (await managedFile(path.join(dir, 'enabled-ip'))).trim(); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!supportsManagedNode()) throw new Error('局域网 TLS 需要已修补的 Node.js LTS，请更新运行时再启用入口');
  if (!privateIPv4(ip)) throw new Error('局域网监听地址必须是指定的私网 IPv4 地址');
  const key = await managedFile(path.join(dir,'server-key.pem'),true);
  const cert = await managedFile(path.join(dir,'server-cert.pem'));
  const leaf = new X509Certificate(cert);
  if (!leaf.checkPrivateKey(createPrivateKey(key)) || !leaf.checkHost(lanName)
    || Date.parse(leaf.validTo) <= Date.now() || Date.parse(leaf.validFrom) > Date.now()) {
    throw new Error('局域网 HTTPS 证书与域名、有效期或私钥不匹配');
  }
  const ca = await managedFile(path.join(dir,'client-ca.crt'));
  const devices = new Set();
  for (const name of await readdir(path.join(dir,'devices'))) {
    if (!/^[a-z0-9][a-z0-9_-]{0,31}\.crt$/.test(name)) continue;
    const device = new X509Certificate(await managedFile(path.join(dir,'devices',name)));
    devices.add(device.fingerprint256);
  }
  const prefix = Number((await managedFile(path.join(dir,'peer-prefix'))).trim());
  return {ip, key, cert, ca, devices,allows:localPeers(ip,prefix)};
}
