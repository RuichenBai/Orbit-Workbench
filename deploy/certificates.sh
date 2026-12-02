# The system installer supplies private staging directories.
create_authority() {
  openssl req -x509 -newkey rsa:3072 -nodes -sha256 -days 3650 -subj '/CN=Orbit Workbench Local CA' \
    -addext 'basicConstraints=critical,CA:TRUE,pathlen:0' -addext 'keyUsage=critical,keyCertSign,cRLSign' \
    -addext 'nameConstraints=critical,permitted;DNS:orbit.localhost,permitted;IP:127.0.0.1/255.255.255.255' \
    -keyout "$1/ca.key" -out "$1/ca.crt"
}

issue_leaf() {
  local ca_dir=$1 dest=$2 scratch=$3 serial
  openssl req -new -newkey rsa:3072 -nodes -subj '/CN=orbit.localhost' \
    -keyout "$dest/server-key.pem" -out "$scratch/leaf.csr" || return 1
  cat > "$scratch/leaf.ext" <<'EXT'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:orbit.localhost,IP:127.0.0.1
EXT
  serial=$(openssl rand -hex 16) || return 1
  openssl x509 -req -in "$scratch/leaf.csr" -CA "$ca_dir/ca.crt" -CAkey "$ca_dir/ca.key" -set_serial "0x$serial" \
    -days 365 -sha256 -extfile "$scratch/leaf.ext" -out "$dest/server-cert.pem"
}
