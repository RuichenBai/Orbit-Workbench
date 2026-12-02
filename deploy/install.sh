#!/bin/bash
set -Eeuo pipefail
umask 077
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
unset NODE_OPTIONS NODE_PATH

usage() {
  cat <<'HELP'
用法：sudo bash deploy/install.sh [--prefix /opt/orbit-workbench] [--port 4173]
                              [--workspace-user 用户名] [--no-system-trust] [--offline]
首次运行在终端创建工作台账号。再次运行升级程序，保留账号、加密数据和工作区。
需要 Linux、systemd、OpenSSL、curl 和 GNU 系统工具。默认使用 sudo 调用者作为工作区用户。
优先使用系统 Node.js LTS（24.22.3+、26.13.1+ 或后续 LTS）。缺失时，x86_64 / aarch64 会下载并校验固定版本。
--offline 只使用本机已有的 Node.js。--no-system-trust 使用专用证书，不导入系统信任库。
HELP
}
die() { printf 'Orbit：%s\n' "$*" >&2; exit 1; }
prefix=/opt/orbit-workbench
port=''
operator=${SUDO_USER:-}
trust=1
offline=0
while (( $# )); do
  case "$1" in
    --prefix|--port|--workspace-user)
      (( $# >= 2 )) || die "$1 缺少参数"
      case "$1" in --prefix) prefix=$2;; --port) port=$2;; --workspace-user) operator=$2;; esac
      shift 2;;
    --no-system-trust) trust=0; shift;;
    --offline) offline=1; shift;;
    -h|--help) usage; exit 0;;
    *) die "未知选项：$1";;
  esac
done
[[ $(uname -s) == Linux && -d /run/systemd/system ]] || die '需要正在运行 systemd 的 Linux 主机。'
(( EUID == 0 )) || die '请使用 sudo bash deploy/install.sh。'
[[ $prefix =~ ^/([A-Za-z0-9_-][A-Za-z0-9._-]*/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$ ]] || die '请选择规范的绝对目录路径，仅使用字母、数字、点、下划线和短横线。'
[[ $prefix != /home/* && $prefix != /root/* && $prefix != /root ]] || die '服务有主目录隔离，请使用 /opt 或 /srv 下的专用目录。'
for tool in systemctl openssl curl runuser useradd getent flock install realpath tar sha256sum; do
  command -v "$tool" >/dev/null || die "请先安装系统工具 $tool。"
done
source_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
[[ -f $source_dir/server.mjs && -f $source_dir/deploy/managed.service.in ]] || die '请从完整解压的本地部署包中运行。'
unit=orbit-workbench.service
account=orbit-workbench
unit_file=/etc/systemd/system/$unit
handler=/usr/local/share/applications/orbit-codex.desktop
launcher=/usr/local/bin/orbit-codex
marker="# Managed by Orbit installer: $prefix"
exec 9>/run/orbit-workbench-install.lock
flock -n 9 || die '另一个安装进程正在运行。'

check_root_path() {
  local item=$1 mode
  while [[ $item != / ]]; do
    [[ ! -L $item ]] || die "拒绝符号链接：$item"
    if [[ -e $item ]]; then
      mode=$(stat -c '%a' -- "$item")
      [[ $(stat -c '%u' -- "$item") == 0 ]] && (( (8#$mode & 022) == 0 )) || die "需要仅管理员可写的路径：$item"
    fi
    item=$(dirname -- "$item")
  done
}
check_root_path "$prefix"
if [[ -e $prefix/.orbit-managed ]]; then
  [[ $(cat "$prefix/.orbit-managed") == "$marker" ]] || die '部署目录标识不匹配。'
elif [[ -d $prefix && -n $(ls -A -- "$prefix") ]]; then
  die '目标目录已有内容。请选择空目录，旧数据可用加密备份迁移。'
elif getent passwd "$account" >/dev/null || getent group "$account" >/dev/null; then
  die '已有同名系统身份，请先确认所属部署。'
fi
for file in "$unit_file" "$handler"; do
  if [[ -L $file || -e $file ]]; then
    [[ -f $file && ! -L $file ]] && grep -Fxq -- "$marker" "$file" || die "现有文件属于其他安装：$file"
  fi
done
installed_unit=$(systemctl show -p FragmentPath --value "$unit" 2>/dev/null || true)
[[ -z $installed_unit || $installed_unit == "$unit_file" ]] || die "系统中已有其他来源的同名服务：$installed_unit"
if [[ -e $launcher || -L $launcher ]]; then
  [[ -L $launcher && $(readlink "$launcher") == "$prefix/bin/open-codex.sh" ]] || die "启动器路径已被占用：$launcher"
fi
if [[ -z $port && -f $prefix/port ]]; then port=$(cat "$prefix/port"); fi
port=${port:-4173}
[[ $port =~ ^[1-9][0-9]{3,4}$ ]] && ((port >= 1024 && port <= 65535)) || die '端口应为 1024–65535。'
if [[ -f $prefix/workspace-user ]]; then
  saved_operator=$(cat "$prefix/workspace-user")
  [[ -z $operator || $operator == root || $operator == "$saved_operator" ]] || die "工作区属于 $saved_operator。请使用 --workspace-user 指定原用户。"
  operator=$saved_operator
fi
if [[ -z $operator || $operator == root ]]; then
  [[ -t 0 ]] || die '请通过 --workspace-user 指定日常使用的 Linux 用户。'
  read -r -p '用于打开 Codex 的普通 Linux 用户名：' operator
fi
[[ $operator =~ ^[a-zA-Z_][a-zA-Z0-9_.-]*$ && $operator != "$account" ]] &&
  id "$operator" >/dev/null 2>&1 && [[ $(id -u "$operator") != 0 ]] || die '需要已存在的普通 Linux 用户。'
if [[ ! -f $prefix/data/owner.json ]]; then
  [[ -t 0 && -t 1 ]] || die '首次创建账号需要交互式终端。SSH 连接请分配终端。'
fi
anchor=''
if ((trust)); then
  if command -v update-ca-certificates >/dev/null; then
    anchor=/usr/local/share/ca-certificates/orbit-workbench-local.crt
    trust_command=(update-ca-certificates)
  elif command -v update-ca-trust >/dev/null; then
    anchor=/etc/pki/ca-trust/source/anchors/orbit-workbench-local.crt
    trust_command=(update-ca-trust extract)
  else die '未检测到系统证书工具。请安装 ca-certificates，或使用 --no-system-trust 手动导入公开证书。'; fi
  if [[ -e $anchor || -L $anchor ]]; then
    [[ ! -L $anchor && -f $prefix/authority/ca.crt ]] && cmp -s "$anchor" "$prefix/authority/ca.crt" || die "系统信任库中已有其他同名证书：$anchor"
  fi
fi
install -d -m 0755 "$prefix"
printf '%s\n' "$marker" > "$prefix/.orbit-managed"
install -d -m 0755 "$prefix/releases" "$prefix/bin" "$prefix/certs"
stage=$(mktemp -d "$prefix/.install.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
nodebin=''
for candidate in /usr/bin/node /usr/local/bin/node "$prefix/bin/node"; do
  [[ -x $candidate ]] || continue
  binary=$(realpath -e "$candidate")
  check_root_path "$binary"
  if "$binary" --input-type=module -e 'import {pathToFileURL} from "node:url";const {supportsManagedNode}=await import(pathToFileURL(process.argv[1]));process.exit(supportsManagedNode()?0:1)' "$source_dir/lib/node-version.mjs"; then nodebin=$binary; break; fi
done
if [[ -z $nodebin ]]; then
  (( ! offline )) || die '离线安装需要已修补的 Node.js LTS（24.22.3+、26.13.1+ 或后续 LTS）。'
  case $(uname -m) in
    x86_64) arch=x64; digest=4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb;;
    aarch64) arch=arm64; digest=6e51a2ada00f0011cc266f65d98922b403d7ad88f809ca2aa615a5fe1ce6e86c;;
    *) die '请为此架构预装系统 Node.js 24+。';;
  esac
  artifact=node-v24.22.3-linux-$arch
  curl --disable --fail --show-error --location --proto '=https' --proto-redir '=https' --max-time 240 "https://nodejs.org/dist/v24.22.3/$artifact.tar.xz" -o "$stage/node.tar.xz"
  printf '%s  %s\n' "$digest" "$stage/node.tar.xz" | sha256sum -c -
  tar -xJOf "$stage/node.tar.xz" "$artifact/bin/node" > "$stage/node"
  chmod 0755 "$stage/node"
  "$stage/node" --version >/dev/null || die '此系统不兼容官方 Linux 二进制包，请预装适配的 Node.js 24+。'
  install -m 0755 "$stage/node" "$prefix/bin/node.new"
  mv -fT "$prefix/bin/node.new" "$prefix/bin/node"
  nodebin=$prefix/bin/node
fi
if ! getent passwd "$account" >/dev/null; then
  useradd --system --user-group --no-create-home --home-dir /nonexistent --shell "$(command -v nologin)" "$account"
fi
[[ $(id -u "$account") != 0 && $(id -gn "$account") == "$account" ]] || die '服务身份与专用组不匹配。'
install -d -m 0700 -o "$account" -g "$account" "$prefix/data"
if [[ ! -d $prefix/workspace ]]; then
  install -d -m 0700 -o "$operator" -g "$(id -gn "$operator")" "$prefix/workspace"
fi
printf '%s\n' "$operator" > "$prefix/workspace-user"
runuser -u "$operator" -- mkdir -p -- "$prefix/workspace"/{agents/{codex,chatgpt,deepseek,claude-code},apps/comfyui,projects,shared}

# Only root can sign certificates. The service receives read access to its leaf key.
source "$source_dir/deploy/certificates.sh"
ca=$prefix/authority
if [[ ! -d $ca ]]; then
  mkdir -m 0700 "$stage/authority"
  create_authority "$stage/authority" 2>"$stage/openssl.log" || die '生成本机签发证书失败。'
  mv -T "$stage/authority" "$ca"
fi
openssl x509 -in "$ca/ca.crt" -checkend 2678400 -noout >/dev/null || die '本机根证书已损坏或即将到期，请先更换证书。'
install -m 0644 "$ca/ca.crt" "$prefix/certs/orbit-local-ca.crt"
tls=$prefix/tls
install -d -m 0750 -g "$account" "$tls"
if [[ ! -d $tls/current ]] || ! openssl x509 -in "$tls/current/server-cert.pem" -noout -checkend 2592000 >/dev/null; then
  leaf=$(mktemp -d "$tls/leaf.XXXXXXXX")
  issue_leaf "$ca" "$leaf" "$stage" 2>"$stage/openssl.log" || die '签发工作台证书失败。'
  chgrp "$account" "$leaf" "$leaf/server-key.pem" "$leaf/server-cert.pem"
  chmod 0750 "$leaf"
  chmod 0640 "$leaf/server-key.pem" "$leaf/server-cert.pem"
  ln -s "$(basename "$leaf")" "$stage/tls-next"
  mv -fT "$stage/tls-next" "$tls/current"
fi
openssl verify -CAfile "$ca/ca.crt" -purpose sslserver -verify_hostname orbit.localhost "$tls/current/server-cert.pem"

# Install only application files. Never copy .runtime, workspace or private source files.
release=$(mktemp -d "$prefix/releases/app.XXXXXXXX")
chmod 0755 "$release"
install -m 0644 "$source_dir"/{server.mjs,package.json} "$release/"
for dir in lib scripts dist config; do install -d -m 0755 "$release/$dir"; done
for file in "$source_dir"/lib/*.mjs "$source_dir"/dist/*.{js,css,html,svg} \
  "$source_dir"/scripts/setup-owner.mjs "$source_dir"/config/integrations.json; do
  [[ -f $file && ! -L $file ]] || die "缺少普通程序文件：$file"
  install -m 0644 "$file" "$release/${file#"$source_dir/"}"
done
as_service=(runuser -u "$account" -- env "ORBIT_DATA_DIR=$prefix/data" "ORBIT_TLS_DIR=$tls/current")
if [[ ! -f $prefix/data/owner.json ]]; then
  "${as_service[@]}" "$nodebin" "$release/scripts/setup-owner.mjs"
fi
"${as_service[@]}" "$nodebin" --input-type=module - "$release" <<'JS'
import {pathToFileURL} from 'node:url';
const lib = name => import(pathToFileURL(process.argv[2] + '/lib/' + name + '.mjs'));
const {deploymentTLS} = await lib('tls');
const {readJSON} = await lib('files');
await deploymentTLS(process.env.ORBIT_DATA_DIR);
for (const name of ['owner.json','workspace.enc.json']) await readJSON(process.env.ORBIT_DATA_DIR + '/' + name);
JS
if ((trust)); then
  install -d -m 0755 "$(dirname "$anchor")"
  install -m 0644 "$ca/ca.crt" "$anchor"
  (umask 022; "${trust_command[@]}")
fi
install -m 0755 "$source_dir/deploy/open-codex.sh" "$prefix/bin/open-codex.sh"
install -m 0755 "$source_dir/deploy/lan.sh" "$prefix/bin/orbit-lan"
for dir in /usr/local/bin /usr/local/share/applications; do
  [[ -d $dir ]] || install -d -m 0755 "$dir"
done
if [[ ! -L $launcher ]]; then ln -s "$prefix/bin/open-codex.sh" "$launcher"; fi
cat > "$stage/handler" <<DESKTOP
[Desktop Entry]
$marker
Type=Application
Name=Orbit Codex Agent
Exec=/usr/local/bin/orbit-codex %u
Terminal=true
NoDisplay=true
MimeType=x-scheme-handler/orbit-codex;
DESKTOP
install -m 0644 "$stage/handler" "$handler"
if command -v update-desktop-database >/dev/null; then (umask 022; update-desktop-database /usr/local/share/applications); fi
if command -v xdg-mime >/dev/null; then
  if ! runuser -u "$operator" -- xdg-mime default orbit-codex.desktop x-scheme-handler/orbit-codex; then
    printf '桌面网址关联未生效。可在普通用户终端运行 %s。\n' "$launcher" >&2
  fi
fi
sed -e "s|@PREFIX@|$prefix|g" -e "s|@NODE@|$nodebin|g" -e "s|@PORT@|$port|g" "$source_dir/deploy/managed.service.in" > "$stage/unit"
old_release=$(readlink "$prefix/current" || true)
if [[ -f $unit_file ]]; then cp "$unit_file" "$stage/previous-unit"; fi
was_enabled=$(systemctl is-enabled "$unit" 2>/dev/null || true)
was_active=$(systemctl is-active "$unit" 2>/dev/null || true)
rollback() {
  trap - ERR
  set +e
  systemctl stop "$unit"
  [[ $was_enabled == enabled ]] || systemctl disable "$unit"
  if [[ -f $stage/previous-unit ]]; then install -m 0644 "$stage/previous-unit" "$unit_file"; else rm -f "$unit_file"; fi
  if [[ -n $old_release ]]; then
    ln -s "$old_release" "$stage/previous"; mv -Tf "$stage/previous" "$prefix/current"
  else rm -f "$prefix/current"; fi
  systemctl daemon-reload
  if [[ $was_enabled == enabled ]]; then systemctl enable "$unit"; fi
  if [[ $was_active == active ]]; then systemctl start "$unit"; fi
  die '启动或 HTTPS 自检失败，已尝试还原之前的服务配置。请查看 journalctl -u orbit-workbench。'
}
ln -s "$release" "$stage/next"
mv -Tf "$stage/next" "$prefix/current"
trap rollback ERR
install -m 0644 "$stage/unit" "$unit_file"
systemctl daemon-reload
systemctl enable "$unit"
systemctl restart "$unit"
url=https://orbit.localhost:$port
health_ok=0
for ((attempt=0; attempt<15; attempt++)); do
  if curl --disable --silent --fail --noproxy '*' --cacert "$ca/ca.crt" --resolve "orbit.localhost:$port:127.0.0.1" \
    --max-time 2 "$url/api/status" | "$nodebin" -e 'try{const s=JSON.parse(require("fs").readFileSync(0));process.exit(s.initialized===true&&s.localOnly===!require("fs").existsSync(process.argv[1])?0:1)}catch{process.exit(1)}' "$prefix/lan/enabled-ip"; then health_ok=1; break; fi
  sleep 1
done
((health_ok)) || rollback
systemctl is-active --quiet "$unit"
systemctl is-enabled --quiet "$unit"
trap - ERR
printf '%s\n' "$port" > "$prefix/port"
printf '\n工作台已启动并设为开机自启：%s\n公开根证书：%s/certs/orbit-local-ca.crt\n' "$url" "$prefix"
if [[ -f $prefix/lan/enabled-ip ]]; then printf '局域网设备证书入口：https://orbit.home.arpa:%s\n' "$port"; else printf '仅监听 127.0.0.1:%s\n' "$port"; fi
openssl x509 -in "$ca/ca.crt" -noout -fingerprint -sha256
openssl x509 -in "$tls/current/server-cert.pem" -noout -enddate
printf 'Codex 工作目录：%s/workspace/agents/codex\n' "$prefix"
