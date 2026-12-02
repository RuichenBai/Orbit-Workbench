# Orbit-Workbench

[English](README.md) · **简体中文**

Orbit-Workbench 是可自行部署的网页工作台。你可以在一个桌面里打开常用应用、触发 Webhook、查看主机的 CPU 和内存占用，也可以检查同机服务的端口。工作台默认只允许本机访问。需要从另一台设备使用时，可以通过 SSH 转发，或为局域网设备签发证书。

## 选择使用方式

| 使用场景 | 从哪里开始 |
| --- | --- |
| 在自己的 Windows、macOS 或 Linux 电脑上使用 | [本机运行](#本机运行)。保持终端开启，即可在同一台电脑的浏览器中使用。 |
| 在 Linux 服务器上长期运行，需要开机自启 | [Linux 一键安装](#linux-一键安装)。安装器负责配置账号、HTTPS 和 systemd 服务。 |
| 在 Windows 或 Mac 上使用完整的 Linux 托管安装 | 在 Linux 虚拟机中运行安装器，然后从宿主机[通过 SSH 访问](#通过-ssh-访问)。 |
| 用手机、平板、Chromebook 或另一台电脑访问已有工作台 | [局域网访问](#局域网访问)。客户端需要能信任私有 CA 并向浏览器提供设备证书。 |

已验证 Debian 13 和 Rocky Linux 9.9 的安装与重启，以及 Windows 原生启动和本机 HTTPS 证书校验。macOS、WSL 和各款移动浏览器的部署路径尚未逐一实测。

## 本机运行

1. 下载源码或解压部署包，在日常账号的私有目录中打开终端。当前目录应包含 `server.mjs` 和 `package.json`。Windows 使用用户目录的访问权限来保护私钥，请选择只有预期用户能访问的位置。
2. 安装已更新的 Node.js LTS 和支持 `req -addext` 的 OpenSSL。项目验证使用 Node.js 24.22.3。包内已包含桌面资源，可以直接运行。[Node.js 下载](https://nodejs.org/en/download)
3. 在交互式终端中创建工作台账号。PowerShell、macOS 和 Linux 终端均可使用下面的命令。

   ```text
   node --version
   node scripts/setup-owner.mjs
   ```

   按提示设置用户名和至少 14 个字符的密码。密码用于解密工作台数据，请妥善保存。

4. 核对终端打印的 SHA-256 指纹，在系统或浏览器中信任对应的公开证书 `.runtime/tls/server-cert.pem`。同目录下的 `server-key.pem` 是私钥，只留在本机。如果浏览器要求由 CA 签发的证书，可以使用下方的 Linux 托管安装。
5. 启动后，在这台电脑上打开 **`https://orbit.localhost:4173`**。

   ```text
   node server.mjs
   ```

按 Ctrl+C 停止。下次回到同一目录，用原来的系统账号执行 `node server.mjs` 即可。默认的 `.runtime/` 保存账号、加密工作区和 HTTPS 证书。

如果提示找不到 OpenSSL，可在同一终端设置 `ORBIT_OPENSSL_BIN`，指向可执行文件的完整路径。以默认安装位置的 Git for Windows 为例，先用 PowerShell 确认程序可以执行，再重试初始化。

```powershell
$env:ORBIT_OPENSSL_BIN = 'C:\Program Files\Git\usr\bin\openssl.exe'
& $env:ORBIT_OPENSSL_BIN version
```

macOS 或 Linux 可使用 `export ORBIT_OPENSSL_BIN=/实际路径/openssl` 指定程序。

## Linux 一键安装

在已运行 systemd 的主机上，以有 sudo 权限的普通用户登录。安装器需要 Bash、OpenSSL、curl、CA 证书、tar、gzip、xz、GNU 基础工具、账号管理和网络工具。使用源码时，直接进入含有 `deploy/` 的项目目录。使用部署包时，先在私有目录中解压。

```bash
mkdir -p -m 700 orbit-installer
tar -xzf orbit-workbench-local.tar.gz -C orbit-installer
cd orbit-installer
```

从项目目录运行安装器，并确认服务状态。

```bash
sudo bash deploy/install.sh
systemctl is-active orbit-workbench
systemctl is-enabled orbit-workbench
```

看到 `active` 和 `enabled` 表示服务已运行并已设为开机自启。默认安装目录是 `/opt/orbit-workbench`，可在服务器本机打开 `https://orbit.localhost:4173`。如需使用 `/srv` 等专用目录，首次安装时指定 `--prefix`。离线安装需预装受支持的 Node.js LTS，再加上 `--offline`。[安装选项、备份迁移与证书续期](docs/deployment.zh-CN.md)

### Rocky Linux 9

安装前可用下面的命令补齐依赖，SELinux 可以保持 Enforcing。

```bash
sudo dnf install -y bash openssl ca-certificates /usr/bin/curl tar gzip xz \
  coreutils util-linux shadow-utils glibc-common iproute gawk grep sed findutils diffutils
```

如果在 Windows 的 WSL 2 中使用托管安装，先在 Linux 终端执行 `ps -p 1 -o comm=`，确认输出为 `systemd`。把源码和数据放在 Linux 文件系统中。Windows 浏览器需要能连接 WSL 并信任对应证书。[WSL 的 systemd 配置](https://learn.microsoft.com/en-us/windows/wsl/systemd) · [WSL 网络说明](https://learn.microsoft.com/en-us/windows/wsl/networking)

## 通过 SSH 访问

如果只有一台电脑需要访问服务器或虚拟机，可以保留工作台的仅本机模式。在客户端运行下列命令，将 `alice@linux-host` 换成实际的 SSH 用户和主机。

```text
ssh -N -L 127.0.0.1:4173:127.0.0.1:4173 alice@linux-host
```

保持 SSH 连接。对于托管安装，通过已认证的 SSH 连接取得公开证书 `/opt/orbit-workbench/certs/orbit-local-ca.crt`，与安装时打印的指纹核对后，在**客户端**信任它。然后在客户端浏览器打开 `https://orbit.localhost:4173`。如果名称无法解析，可在客户端将 `orbit.localhost` 映射到 `127.0.0.1`。

## 局域网访问

1. 在托管安装的 Linux 主机上启用局域网入口。将示例地址替换为服务器网卡的实际私网 IPv4，`laptop` 是第一台设备的自定义名称。

   ```bash
   sudo /opt/orbit-workbench/bin/orbit-lan enable 192.168.1.50 laptop
   ```

2. 通过局域网 DNS 或客户端 hosts 将 `orbit.home.arpa` 指向服务器地址。防火墙仅向预期设备或网段放行工作台的 TCP 端口，默认是 `4173`。工作台会核对客户端是否属于启用时的同一子网。
3. 通过已认证的私密渠道，把公开 CA 证书 `certs/orbit-lan-ca.crt` 和该设备的个人证书 `authority/device-exports/laptop.p12` 传到客户端。路径相对于安装目录。核对 CA 指纹并将它设为网站信任证书，再用签发时设置的导入密码安装个人证书。iPhone 或 iPad 手动安装根证书后，可能还需要启用完全信任。[Apple 证书信任说明](https://support.apple.com/en-us/102390) · [Android 证书安装示例](https://support.google.com/pixelphone/answer/2844832?hl=en)
4. 在客户端打开 **`https://orbit.home.arpa:4173`**，选择本设备的证书，再输入工作台账号和密码。添加平板可在服务器上执行 `sudo /opt/orbit-workbench/bin/orbit-lan add tablet`。需要撤销它时执行 `sudo /opt/orbit-workbench/bin/orbit-lan revoke tablet`。

## 接入第一个应用

打开 **站点／服务管理 → 添加入口**，填写应用名称和实际 HTTP 或 HTTPS 地址，保存后点击 **打开**。例如，远程用户使用 ComfyUI 时，应登记其浏览器能访问的服务网址。**检查端口** 则由工作台所在主机执行，可用来检查已登记的本机回环服务。应用本身的账号和权限仍由该应用管理。

要触发自动化，可在 **我的工作流 → 新建工作流** 中选择「触发 Webhook（POST）」。接口要求、运行记录、CLI Agent 和 Minecraft 端口检查都有具体示例。[软件与 Web 服务接入指南](docs/service-integration.md)
