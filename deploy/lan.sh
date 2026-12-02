#!/bin/bash
set -Eeuo pipefail
umask 077
export PATH=/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin
die() { printf '%s\n' "$*" >&2; exit 1; }
usage() {
  printf '%s\n' 'orbit-lan enable 私网IPv4 设备名' 'orbit-lan add 设备名' 'orbit-lan revoke 设备名' 'orbit-lan disable' 'orbit-lan status'
}
action=${1:-help}
case "$action" in
  help|--help|-h) usage; exit 0;;
  enable) [[ $# == 3 ]] || { usage; exit 1; }; address=$2; device=$3;;
  add|revoke) [[ $# == 2 ]] || { usage; exit 1; }; device=$2;;
  disable|status) [[ $# == 1 ]] || { usage; exit 1; };;
  *) usage; exit 1;;
esac
(( EUID == 0 )) || die '请使用 sudo 管理设备证书。'
if [[ -n ${device:-} ]]; then [[ $device =~ ^[a-z0-9][a-z0-9_-]{0,31}$ ]] || die '设备名限 1–32 位小写字母、数字、下划线或短横线。'; fi
prefix=$(dirname "$(dirname "$(readlink -f "$0")")")
[[ -f $prefix/.orbit-managed && $(cat "$prefix/.orbit-managed") == "# Managed by Orbit installer: $prefix" ]] || die '请运行一键安装后 bin 目录中的 orbit-lan。'
unit=orbit-workbench.service
group=orbit-workbench
dir=$prefix/lan
authority=$prefix/authority
exports=$authority/device-exports
port=$(cat "$prefix/port")
exec 9>/run/orbit-workbench-install.lock
flock -n 9 || die '另一个配置操作正在进行。'
if [[ $action == status ]]; then
  if [[ -f $dir/enabled-ip ]]; then printf '局域网 %s:%s\n' "$(cat "$dir/enabled-ip")" "$port"; else echo '仅本机'; fi
  if [[ -d $dir/devices ]]; then find "$dir/devices" -maxdepth 1 -type f -name '*.crt' -printf '%f\n'; fi
  exit 0
fi
if [[ $action == disable ]]; then
  rm -f -- "$dir/enabled-ip"
  systemctl restart "$unit"
  echo '已关闭局域网入口。'
  exit 0
fi
if [[ $action == enable ]]; then
  [[ $address =~ ^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.) && $address =~ ^[0-9.]+$ ]] || die '需要一个指定的私网 IPv4 地址。'
  # The parent keeps the installation lock. Network tools do not need its descriptor.
  prefix_bits=$(ip -o -4 addr show 9>&- | awk -v ip="$address" '{split($4,a,"/"); if(a[1]==ip)print a[2]}')
  [[ $prefix_bits =~ ^[0-9]{1,2}$ ]] || die '该地址没有分配给本机网卡。'
fi
install -d -m 0750 -g "$group" "$dir" "$dir/devices"
stage=$(mktemp -d "$authority/.lan.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT

restart_checked() {
  local ip_value
  if [[ ! -f $dir/enabled-ip ]]; then return; fi
  ip_value=$(cat "$dir/enabled-ip")
  if systemctl restart "$unit"; then
    for ((i=0;i<25;i++)); do
      if systemctl is-active --quiet "$unit" &&
        ss -H -4 -ltn "sport = :$port" 9>&- | awk -v addr="$ip_value:$port" '$4==addr{ok=1} END{exit !ok}'; then return; fi
      sleep 1
    done
  fi
  rm -f -- "$dir/enabled-ip"
  systemctl restart "$unit"
  die '局域网监听未就绪，已恢复到仅本机模式。'
}
if [[ $action == revoke ]]; then
  [[ -f $dir/devices/$device.crt ]] || die '设备未登记。'
  rm -- "$dir/devices/$device.crt"
  rm -f -- "$exports/$device.p12"
  if ! compgen -G "$dir/devices/*.crt" >/dev/null; then
    rm -f -- "$dir/enabled-ip"; systemctl restart "$unit"
  else restart_checked; fi
  printf '已撤销设备 %s。\n' "$device"
  exit 0
fi

# Two independent authorities. Only the server CA is distributed as a trust anchor.
pki=$authority/lan-pki
if [[ ! -d $pki ]]; then
  mkdir -m 0700 "$stage/pki"
  for role in server client; do
    extra=()
    if [[ $role == server ]]; then
      extra=(-addext 'nameConstraints=critical,permitted;DNS:orbit.home.arpa' -addext 'extendedKeyUsage=serverAuth')
    else extra=(-addext 'extendedKeyUsage=clientAuth'); fi
    openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -sha256 -days 3650 \
      -subj "/CN=Orbit LAN $role CA" -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' \
      -addext 'keyUsage=critical,keyCertSign,cRLSign' "${extra[@]}" \
      -keyout "$stage/pki/$role.key" -out "$stage/pki/$role.crt"
  done
  mv -T "$stage/pki" "$pki"
fi
for role in server client; do openssl x509 -in "$pki/$role.crt" -noout -checkend 2592000 >/dev/null || die '局域网 CA 即将过期，请更换。'; done
install -m 0644 "$pki/server.crt" "$prefix/certs/orbit-lan-ca.crt"
install -m 0644 "$pki/client.crt" "$dir/client-ca.crt"

sign_leaf() {
  local role=$1 cn=$2 key=$3 dest=$4
  openssl req -new -sha256 -key "$key" -subj "/CN=$cn" -out "$stage/request.csr"
  printf '%s\n' 'basicConstraints=critical,CA:FALSE' 'keyUsage=critical,digitalSignature' > "$stage/extensions"
  if [[ $role == server ]]; then
    printf '%s\n' 'extendedKeyUsage=serverAuth' 'subjectAltName=DNS:orbit.home.arpa' >> "$stage/extensions"
  else printf '%s\n' 'extendedKeyUsage=clientAuth' >> "$stage/extensions"; fi
  openssl x509 -req -in "$stage/request.csr" -CA "$pki/$role.crt" -CAkey "$pki/$role.key" \
    -set_serial "0x$(openssl rand -hex 16)" -days 365 -sha256 -extfile "$stage/extensions" -out "$dest"
}
if [[ ! -f $dir/server-key.pem ]]; then
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$stage/server.key"
  install -m 0640 -g "$group" "$stage/server.key" "$dir/server-key.pem"
fi
if [[ ! -f $dir/server-cert.pem ]] || ! openssl x509 -in "$dir/server-cert.pem" -noout -checkend 2592000 >/dev/null; then
  sign_leaf server orbit.home.arpa "$dir/server-key.pem" "$stage/server.crt"
  install -m 0644 "$stage/server.crt" "$dir/server-cert.pem.next"
  mv -Tf "$dir/server-cert.pem.next" "$dir/server-cert.pem"
fi
if [[ ! -f $dir/devices/$device.crt ]]; then
  [[ -t 0 && -t 1 ]] || die '签发设备证书需要交互式终端。'
  read -rsp '设备证书导入密码（至少 14 个字符）：' pass; printf '\n'
  read -rsp '再次输入导入密码：' repeat; printf '\n'
  [[ ${#pass} -ge 14 && $pass == "$repeat" ]] || die '导入密码过短或两次输入不一致。'
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$stage/device.key"
  sign_leaf client "Orbit-$device" "$stage/device.key" "$stage/device.crt"
  openssl pkcs12 -export -name "Orbit $device" -inkey "$stage/device.key" -in "$stage/device.crt" \
    -certfile "$pki/client.crt" -passout fd:3 -out "$stage/device.p12" 3<<<"$pass"
  unset pass repeat
  install -d -m 0700 "$exports"
  install -m 0600 "$stage/device.p12" "$exports/$device.p12"
  install -m 0644 "$stage/device.crt" "$dir/devices/$device.crt"
elif [[ $action == add ]]; then die '设备已登记。需要换证时先撤销，再重新登记。'; fi
if [[ $action == enable ]]; then
  printf '%s\n' "$prefix_bits" > "$stage/prefix"
  install -m 0644 "$stage/prefix" "$dir/peer-prefix.next"
  mv -Tf "$dir/peer-prefix.next" "$dir/peer-prefix"
  printf '%s\n' "$address" > "$stage/ip"
  install -m 0644 "$stage/ip" "$dir/enabled-ip.next"
  mv -Tf "$dir/enabled-ip.next" "$dir/enabled-ip"
fi
restart_checked
printf '公开 CA：%s/certs/orbit-lan-ca.crt\n加密设备证书：%s/%s.p12\n' "$prefix" "$exports" "$device"
openssl x509 -in "$pki/server.crt" -noout -sha256 -fingerprint
if [[ -f $dir/enabled-ip ]]; then printf '将 orbit.home.arpa 解析至 %s，然后访问 https://orbit.home.arpa:%s\n' "$(cat "$dir/enabled-ip")" "$port"; fi
