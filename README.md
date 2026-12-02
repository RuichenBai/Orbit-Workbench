# Orbit-Workbench

**English** · [简体中文](README.zh-CN.md)

Orbit-Workbench is a self-hosted web desktop for opening apps, triggering webhooks, and checking the status of the machine running it. You can run it on your own computer or share a Linux installation with your devices on a private network. The desktop and setup prompts are currently in Chinese.

## Choose your setup

| What you have | How to use Orbit |
| --- | --- |
| A Linux server that should start Orbit at boot | Use the [managed Linux installation](#managed-linux-installation). Deployment and restart were verified on Debian 13 and Rocky Linux 9.9. |
| A Windows PC, Mac, or Linux desktop for personal use | Use the [local desktop setup](#local-desktop-setup). Node.js runs Orbit while the terminal is open. |
| A Windows PC or Mac that should host the managed service | Run Debian or Rocky Linux in a VM and install Orbit inside the guest. Use the [SSH option](#connect-through-ssh) to reach it from your desktop. |
| A Chromebook, phone, tablet, or another computer that only needs access | Use its browser to [connect over the LAN](#connect-over-the-lan). The browser and device must support trusted private CAs and personal client certificates. |

Windows has also been checked with a native Node.js server and a certificate-verified local HTTPS request. macOS, WSL, and individual mobile browsers have not been verified end to end for this release.

## Local desktop setup

1. Download the project source or unpack the deployment archive into a private folder owned by your everyday account. On Windows, use a folder under your user profile with access restricted to the intended user. Orbit relies on Windows file permissions to protect local keys. Open a terminal in the folder containing `server.mjs` and `package.json`.
2. Install a patched Node.js LTS and OpenSSL with support for `req -addext`. Node.js 24.22.3 is the version used in project verification. The published source includes the desktop assets and has no npm dependencies to install. [Node.js downloads](https://nodejs.org/en/download)
3. Create the owner account once, in an interactive terminal. These commands work in PowerShell and in macOS or Linux shells.

   ```text
   node --version
   node scripts/setup-owner.mjs
   ```

   The prompts ask for **用户名** (username), **密码** (password, at least 14 characters), and **再次输入密码** (confirm password). Save the password. It protects the key used to decrypt the workspace.

4. Setup prints a SHA-256 fingerprint. Match it against the public certificate at `.runtime/tls/server-cert.pem` before trusting that certificate in your browser or system. Keep `server-key.pem` private. For browsers that require a CA trust anchor, use the managed Linux setup below, which issues a dedicated public CA certificate.
5. Start the server, then open **`https://orbit.localhost:4173`** on the same computer.

   ```text
   node server.mjs
   ```

Stop the server with Ctrl+C. On subsequent runs, use the same account and folder and run only `node server.mjs`. The default `.runtime/` directory contains the account, encrypted workspace, and TLS files.

If setup cannot find OpenSSL, set `ORBIT_OPENSSL_BIN` to the full path of its executable in the same terminal. This PowerShell example uses the default Git for Windows installation.

```powershell
$env:ORBIT_OPENSSL_BIN = 'C:\Program Files\Git\usr\bin\openssl.exe'
& $env:ORBIT_OPENSSL_BIN version
```

On macOS or Linux, use `export ORBIT_OPENSSL_BIN=/actual/path/to/openssl`. Then rerun setup.

## Managed Linux installation

Use a Linux host with systemd running as its service manager. The installer needs Bash, OpenSSL, curl, CA certificates, tar, gzip, xz, GNU utilities, account-management tools, and iproute utilities. Run it from an interactive terminal as an ordinary user with sudo access.

Run the installer in the folder containing `deploy/`, then check the service.

```bash
sudo bash deploy/install.sh
systemctl is-active orbit-workbench
systemctl is-enabled orbit-workbench
```

The expected checks are `active` and `enabled`. The installer creates the owner account interactively, installs under `/opt/orbit-workbench`, configures HTTPS, and starts the service on `127.0.0.1:4173`. Open `https://orbit.localhost:4173` in a browser on that host. The installer can fetch and verify a pinned Node.js runtime on compatible x86-64 and ARM64 Linux hosts. For offline installation, preinstall a supported Node.js LTS and add `--offline`. [Installation options and certificate renewal (Chinese)](docs/deployment.zh-CN.md)

If you already use WSL 2 on Windows, check inside the distribution with `ps -p 1 -o comm=`. The managed installer requires the result `systemd`. Keep the project and service data on the Linux filesystem. Windows browser access depends on WSL networking and Windows certificate trust. [Microsoft systemd guide](https://learn.microsoft.com/en-us/windows/wsl/systemd) · [WSL networking](https://learn.microsoft.com/en-us/windows/wsl/networking)

### Rocky Linux 9

On a standard Rocky Linux 9 server, install the prerequisites before running `deploy/install.sh`. SELinux can stay in enforcing mode.

```bash
sudo dnf install -y bash openssl ca-certificates /usr/bin/curl tar gzip xz \
  coreutils util-linux shadow-utils glibc-common iproute gawk grep sed findutils diffutils
```

## Connect through SSH

For one computer accessing a Linux host or VM, SSH forwarding preserves Orbit's local-only setting. On the client, replace the login and host below with your own. The guest must be reachable over SSH.

```text
ssh -N -L 127.0.0.1:4173:127.0.0.1:4173 alice@linux-host
```

Keep SSH running. For a managed installation, obtain the public `/opt/orbit-workbench/certs/orbit-local-ca.crt` over the authenticated SSH connection. Verify its fingerprint against the installer output, trust it on the **client**, and open **`https://orbit.localhost:4173`** there. If the name fails to resolve, map `orbit.localhost` to `127.0.0.1` on the client.

## Connect over the LAN

1. On the managed Linux host, replace the example address with its private IPv4 address and choose a name for the first device.

   ```bash
   sudo /opt/orbit-workbench/bin/orbit-lan enable 192.168.1.50 laptop
   ```

2. Configure local DNS so `orbit.home.arpa` resolves to that address. If a firewall is active, allow the configured TCP port (default `4173`) from the intended LAN clients. The service checks that the client is on the configured subnet.
3. Obtain the **public server CA** (`certs/orbit-lan-ca.crt`) and **that device's identity** (`authority/device-exports/laptop.p12`) through a private, authenticated channel. Both paths are relative to the installation directory. Verify the printed CA fingerprint, trust the CA for websites, and import the password-protected `.p12` as a personal identity. On iPhone or iPad, a manually installed root certificate may also require enabling full trust. [Apple certificate trust](https://support.apple.com/en-us/102390) · [Android certificate installation example](https://support.google.com/pixelphone/answer/2844832?hl=en)
4. Open **`https://orbit.home.arpa:4173`**, select the device certificate, and sign in with the Orbit account. For another device, issue a separate identity with `sudo /opt/orbit-workbench/bin/orbit-lan add tablet`. To withdraw access, use `sudo /opt/orbit-workbench/bin/orbit-lan revoke tablet` on the host.

## Connect your first app

Open **站点／服务管理** (Sites and Services), choose **添加入口** (Add entry), and enter the app's HTTP or HTTPS URL. For LAN users, use an address their **browser** can reach. The **检查端口** (Check port) button runs on the **Orbit host** and checks TCP connectivity to a registered loopback service. An app keeps its own login and access controls. The integration guide also covers JSON webhooks, CLI agents, and Minecraft servers. [Software and web service integration guide (Chinese)](docs/service-integration.md)
