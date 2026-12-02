// The November 2026 security releases fixed issues affecting TLS servers and mutual TLS.
export function supportsManagedNode(version=process.versions.node, lts=process.release.lts) {
  if (!lts || !/^\d+\.\d+\.\d+$/.test(version)) return false;
  const [major, minor, patch] = version.split('.').map(Number);
  if (major === 24) return minor > 22 || (minor === 22 && patch >= 3);
  if (major === 26) return minor > 13 || (minor === 13 && patch >= 1);
  return major > 26;
}
