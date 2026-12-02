# Orbit · 本地工作台

中文网页虚拟桌面，使用独立的本地账号。Linux 安装默认仅监听回环地址，可以为已登记的局域网设备额外启用 HTTPS 入口。

接入新软件请从[软件与 Web 服务接入指南](docs/service-integration.md)开始，包含本地网页演练、局域网地址、Webhook 接口约定、Minecraft 与 CLI 示例，以及交接验收步骤。

## Linux 一键部署

在运行 systemd 的 Linux 主机上，以日常使用的普通用户登录。把 `orbit-workbench-local.tar.gz` 放到当前目录，执行下面三行。最后一行完成目录初始化、创建账号、签发 HTTPS 证书和开机自启。

```bash
mkdir -p -m 700 orbit-installer
tar -xzf orbit-workbench-local.tar.gz -C orbit-installer
sudo bash orbit-installer/deploy/install.sh
```

在终端输入工作台用户名和至少 14 个字符的密码。成功后，在同一台机器打开 **https://orbit.localhost:4173**。脚本会校验 HTTPS 主机名和证书链，并确认服务已启动、已启用开机自启、账号已初始化。浏览器若无法解析该名称，可在客户端 hosts 中添加 `127.0.0.1 orbit.localhost`。

默认安装到 `/opt/orbit-workbench`。也可以在第一回安装时选择新的专用目录，例如 `sudo bash orbit-installer/deploy/install.sh --prefix /srv/my-workbench`。目标须在管理员控制的路径下，首次安装可用空目录或尚不存在的路径。解压目录与目标目录分开。升级时指定原来的 `--prefix`，已有账号、加密数据、工作文件和本机 CA 会继续使用。若迁移旧版手工部署，请先导出加密备份，在新部署登录后恢复。

| 选项 | 作用 |
| --- | --- |
| `--workspace-user alice` | 指定拥有工作文件、运行 Codex 的普通 Linux 用户，默认取 sudo 调用者 |
| `--port 5173` | 修改本机端口，后续安装会记住上次成功配置 |
| `--offline` | 使用已安装的 Node.js，安装过程无需联网 |
| `--no-system-trust` | 跳过添加系统信任，按需在浏览器中导入公开根证书 |

主机需要 Bash、systemd、OpenSSL 1.1.1+、curl、常规 GNU 工具、util-linux 和账户管理工具。默认信任配置适用于带 `update-ca-certificates` 或 `update-ca-trust` 的发行版。托管安装优先使用已包含 TLS 修复的 Node.js LTS，24.x 至少 24.22.3，26.x 至少 26.13.1。兼容 glibc 的 x86_64 或 aarch64 主机缺少合适版本时，会从 Node.js 官网下载固定版本并验证 SHA-256。其他架构及离线机器请先安装受支持的系统 Node.js，并持续更新安全补丁。[官方安全公告](https://nodejs.org/en/blog/vulnerability/november-2026-security-releases/) · [发布文件与校验值](https://nodejs.org/en/blog/release/v24.22.3)

### Rocky Linux 9

在运行 systemd 的 Rocky Linux 9 服务器上，用以下命令补齐依赖，再执行上面的安装命令。SELinux 可以保持 Enforcing。

```bash
sudo dnf install -y bash openssl ca-certificates /usr/bin/curl tar gzip xz \
  coreutils util-linux shadow-utils glibc-common iproute gawk grep sed findutils diffutils
```

本机模式无需放行入站端口。启用局域网模式时，在实际网卡所属的 firewalld 区域，仅向可信客户端或网段放行工作台使用的 TCP 端口，默认是 4173。安装器会配置 Rocky 的系统证书库，局域网客户端需要分别导入局域网公共 CA 和各自的设备证书。

### 证书与维护

安装器在目标目录的 `authority/` 创建本机专用 CA，签发用于 `orbit.localhost` 和 `127.0.0.1` 的服务器证书。CA 私钥仅 root 可读，工作台服务只能读取服务器私钥。默认把 CA 公共证书导入部署主机的系统信任库。使用独立信任库的浏览器和通过 SSH 转发访问的客户端，需要核对安装输出的 SHA-256 指纹，然后导入 **`certs/orbit-local-ca.crt`**。请勿复制私钥或跳过浏览器证书验证。

服务器证书有效期一年。到期前 30 天内用同一份或更新的安装包重跑安装命令，会用原 CA 续签，已信任该 CA 的客户端可继续使用。CA 有效期十年。安装后的主要目录如下。

| 位置 | 内容及权限 |
| --- | --- |
| `data/` | 工作台账号和加密空间，仅专用服务用户访问 |
| `workspace/agents/codex/` | Codex 默认工作目录，归指定普通用户 |
| `workspace/agents/`、`workspace/apps/` | 其他 Agent 和应用的预留位置，包含 ComfyUI |
| `workspace/projects/`、`workspace/shared/` | 用户的项目和共享文件 |
| `current/`、`releases/` | 当前程序和已安装的程序版本，由管理员管理 |

查看服务状态、启动记录和监听地址可使用以下命令。

```bash
systemctl status orbit-workbench.service
systemctl is-enabled orbit-workbench.service
journalctl -u orbit-workbench.service -b
ss -ltn 'sport = :4173'
```

### 桌面快捷方式

- **系统运行状态** 每四秒刷新 CPU、物理内存、交换空间、数据目录所在磁盘和主机运行时长。Linux 内存读数按 `MemAvailable` 计算。最小化和切换到后台会暂停刷新，采样不延长登录会话。
- **Codex Agent** 在图形桌面通过已注册的 `orbit-codex://open` 打开用户终端，在专用目录运行交互式 Codex CLI。请先用该 Linux 用户安装并登录 Codex，使 `codex` 在终端 PATH 中可用。桌面环境需要支持网址处理程序，可安装 `desktop-file-utils` 并重新运行部署脚本刷新注册。如果通过 SSH 访问或浏览器未识别启动器，可以直接在部署主机终端运行 `/usr/local/bin/orbit-codex`。登录信息由 Codex 管理。
- **站点／服务管理** 管理与应用中心共用的加密入口。可添加、打开、编辑或移除网址。已登记的回环服务可以手动检查端口是否可连接，适合查看 ComfyUI 等服务是否在监听。进程启停由 Linux 管理。

**Minecraft 示例**　Java 版游戏服与工作台在同一台服务器、且回环地址能连接游戏端口时，可登记 `http://127.0.0.1:25565/`，端口按游戏服配置替换。点击“检查端口”可测试 TCP 连接。“打开”用于网页，可登记已有管理面板的实际 HTTPS 地址。工作台本身尚不支持 UDP 探测、读取玩家人数、执行控制台命令或启停游戏服。

## 不使用 systemd 的手工启动

需要 Node.js 24 或更新版本、OpenSSL 1.1.1 或更新版本。使用单独的非 root 用户拥有工作台目录。解压部署包到专用目录后，在该目录的交互式终端执行：

```sh
umask 077
node scripts/setup-owner.mjs
node server.mjs
```

初始化会提示输入用户名与至少 14 字符的密码，密码不回显。没有默认账号、网页注册、免密后门或通过命令参数设置密码的功能。初始化已存在的账号会被拒绝。遗忘密码无法恢复加密数据，请保存好密码和加密备份。

打开 https://orbit.localhost:4173 。该主机名是安全校验的一部分，请不要改成 localhost 或 IP 地址。独立主机名避免工作台 Cookie 发送给其他使用 localhost 的应用。如果浏览器无法解析此地址，在客户端 hosts 中添加 `127.0.0.1 orbit.localhost`。运行 `sh scripts/start.sh` 也可启动。

## 手工启动时的 HTTPS 证书

初始化生成仅用于 orbit.localhost / localhost / 127.0.0.1 的证书与私钥，打印 SHA-256 指纹；不会修改系统证书信任。证书位于 `.runtime/tls/server-cert.pem`，私钥位于同目录的 `server-key.pem`。

首次使用前，在本机终端核验：

```sh
openssl x509 -in .runtime/tls/server-cert.pem -noout -fingerprint -sha256 -dates
```

通过目标设备的系统/浏览器证书管理明确信任这张证书，或者替换为已受信的 orbit.localhost 证书与匹配私钥。证书必须同时包含 `DNS:orbit.localhost` 和 `IP:127.0.0.1`，文件权限保持 600。先停止服务再替换证书，随后重新启动。程序会验证域名、有效期和密钥匹配。不要关闭证书验证，不要绕过浏览器安全警告；不要把私钥安装到客户端或提交到仓库。证书过期时需要更新。

手工启动模式需要自行配置信任库。一键安装模式按前文的步骤完成系统信任配置。

## 手工部署的目录结构

```text
orbit-workbench/
  dist/                   桌面与登录界面
  lib/                    本地服务、认证、加密
  scripts/                初始化、启动、检查、打包
  config/integrations.json 接入目录说明，不含密钥
  .runtime/               私有数据：账号、加密工作空间、TLS
  workspace/
    agents/               codex/、chatgpt/、deepseek/、claude-code/
    apps/                 comfyui/
    projects/             各项目文件
    shared/               你明确允许共享的文件
```

相对路径以程序目录为准，可整体移动。运行数据也可单独指定：

```sh
export ORBIT_DATA_DIR=/srv/orbit-private
node scripts/setup-owner.mjs
node server.mjs
```

同一部署的初始化和运行必须使用相同的 `ORBIT_DATA_DIR`、用户和 Node.js。`ORBIT_PORT` 默认 4173。托管服务从 `ORBIT_LAN_DIR` 读取由管理员生成的局域网配置，缺少启用标记时仅开启本机入口。

移动已有部署前停止服务，保留完整私有数据目录和权限；另一种迁移方式是在新部署创建账号，登录后恢复旧加密备份并输入旧密码。不要只复制账号文件而遗漏加密数据。运行数据、TLS 私钥和 workspace 不包含在源代码部署包中。

## 账号、会话与加密

- 密码：scrypt，N=131072、r=8、p=1，每个账号随机 32 字节盐。
- 工作数据：独立随机 256 位密钥、AES-256-GCM、每次写入独立随机 IV。主密钥由密码派生密钥包装，磁盘不保存明文主密钥。
- 会话：随机 256 位令牌，仅存于 Secure / HttpOnly / SameSite=Strict Cookie；服务端仅保存令牌摘要与解密所需内存。15 分钟服务端闲置或 8 小时绝对过期，重新登录撤销旧会话，重启后需要重新登录。
- 写入：校验 Host、Origin、CSRF 令牌、JSON 类型和大小。连续 5 次密码错误后暂停验证 5 分钟；同一时间只允许一次密码验证。超时、状态冲突不会静默覆盖他人页面的修改。
- 退出：撤销会话并清除页面；修改密码会更换包装密钥并撤销旧会话。已导出的备份仍使用导出时的密码。
- 浏览器：工作空间不再存入 localStorage；修改通过已认证 HTTPS 接口写入加密文件。页面不含外部字体、统计脚本或云端同步。外部工具只在你主动打开或运行时访问。
- 文件：Linux 数据目录 700、私有文件 600，拒绝符号链接和所有者不符的私有文件。HTTP 只提供固定的界面文件，不公开整个部署目录或工作区。

这些措施保护工作台的访问和保存数据，不能抵御主机 root / Administrator、同一服务账号的恶意进程、恶意浏览器扩展或主机已被攻陷的情况。工作台目录不是进程沙箱。

## 后续接入 Agent 与 ComfyUI

`config/integrations.json` 已预留 ChatGPT、DeepSeek、Claude Code、ComfyUI 的类型和相对工作区位置，默认全部未启用。这是接入结构，不是已经安装或连接这些产品。

当前可在应用中心添加网页或本地服务入口。尚未提供任意命令执行、终端、文件浏览、后台 Agent 启动或 API 密钥管理。未来 CLI Agent 应使用独立系统用户或容器、限定工作目录与挂载、明确的命令白名单和按需网络权限。应用自身的端口、账号、资源配额和模型数据需要独立保护；工作台登录不能自动保护另一个应用的裸端口。

ComfyUI 的普通 HTTP 本地入口可先在新标签页打开。HTTPS 页面内嵌或发起 Webhook 仍受浏览器混合内容、跨域及目标网页策略限制，后续可通过明确白名单的本地适配器接入，不提供任意代理。

## Linux 远程主机与开机运行

默认安装只监听回环地址。你可以从自己的电脑通过 SSH 转发访问。

```sh
ssh -N -L 127.0.0.1:4173:127.0.0.1:4173 your-user@your-linux-host
```

然后在客户端访问 https://orbit.localhost:4173 ，并核验、信任服务器生成的公开证书。两端端口都使用 4173 以匹配 Origin 校验。不要转发私钥。

`deploy/orbit.service` 是 systemd 示例：程序在 `/opt/orbit-workbench`，服务用户为 `orbit`，私有数据在 `/var/lib/orbit-workbench`，服务仅对此数据目录有写权限。管理员安装时应先创建专用用户和数据目录，以该用户运行初始化，再安装并启动 unit。核对 `/usr/bin/node` 是否为 Node.js 24+。示例不会为 Agent 开放目录写权限。

## 局域网浏览器访问

在 Linux 主机上完成一键安装后，使用专用目录下的 `bin/orbit-lan` 管理局域网入口。旧版可用新部署包在原 `--prefix` 上重新执行安装。以下以默认目录、服务器网卡地址 **192.168.1.50** 和名为 `laptop` 的客户端为例。把地址换成服务器实际的私网 IPv4，可通过 `ip -br -4 address` 查看。建议为服务器保留固定的 DHCP 地址。

```bash
sudo /opt/orbit-workbench/bin/orbit-lan enable 192.168.1.50 laptop
```

按终端提示为设备证书设置独立的导入密码。启用后，服务器同时提供本机入口和局域网入口。局域网入口使用 TLS 1.3，检查客户端来源是否属于启用时的同一网段，验证设备证书、登记状态和工作台密码。每个设备单独登记，退出、服务重启或从另一设备重新登录后，旧会话失效。设备管理会重启工作台。公网转发、跨 VLAN、IPv6 和代理转发不在当前配置范围内。主机已有防火墙时，仅从预期局域网放行所选 TCP 端口。安装器不会修改路由器或主机防火墙。

**在客户端配置一次**

1. 让局域网 DNS 或客户端 hosts 将 `orbit.home.arpa` 指向服务器地址，例如 `192.168.1.50 orbit.home.arpa`。Windows 的 hosts 位于 `C:\Windows\System32\drivers\etc\hosts`，Linux 为 `/etc/hosts`。
2. 从服务器通过已验证的 SSH 或其他私密渠道取得 **`certs/orbit-lan-ca.crt`** 和该设备独有的 **`authority/device-exports/laptop.p12`**。两个路径均相对于安装目录。后者只有管理员可读，可用 `sudo install -m 0600 -o "$USER" /opt/orbit-workbench/authority/device-exports/laptop.p12 "$HOME/laptop.p12"` 临时交给负责传输的用户。服务端 CA 私钥始终留在服务器。
3. 核对服务器打印的 SHA-256 指纹，将公开 CA 导入客户端用于网站认证的信任库。将 `.p12` 导入个人证书区，输入刚设置的密码。浏览器有独立证书库时，在该浏览器中导入。
4. 打开 **https://orbit.home.arpa:4173**，选择对应设备证书，再输入工作台账号密码。自定义端口时替换 4173。Codex 在部署主机通过 SSH 打开。ComfyUI 等服务的登录、网络入口和访问权限仍由各服务单独管理。

```bash
sudo /opt/orbit-workbench/bin/orbit-lan status
sudo /opt/orbit-workbench/bin/orbit-lan add tablet
sudo /opt/orbit-workbench/bin/orbit-lan revoke laptop
sudo /opt/orbit-workbench/bin/orbit-lan disable
```

设备丢失时在服务器撤销该设备；撤销最后一台设备会关闭局域网入口。`disable` 关闭全部局域网访问，保留本机入口和设备登记。服务器地址或子网变化后，重新执行 `enable`。局域网服务器证书和设备证书有效期均为一年。到期前 30 天内重跑 `enable` 可续签服务器证书。设备换证需先撤销再签发，随后重新导入新的个人证书。

## 检查与打包

```sh
node scripts/check.mjs
node scripts/package-local.mjs
```

打包脚本只包含源程序、配置结构、文档和测试；不含 `.runtime`、workspace、Git 历史、旧 Sites 部署信息或任何密钥。首次在 Linux 部署后仍应运行检查，确认文件权限、OpenSSL、证书信任和 systemd 实际工作。

可用 `bash tests/certificate-chain.sh` 验证安装器签发的证书链、主机名、回环 IP 与私钥匹配。部署脚本在目标机执行服务和 HTTPS 自检。实际开机后可用上述 systemctl 命令查看本次启动的状态。

安全设计参考：[OWASP 密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)、[OWASP 会话管理](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)、[Node.js Crypto](https://nodejs.org/api/crypto.html)。
