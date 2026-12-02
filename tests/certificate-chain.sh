#!/bin/bash
set -euo pipefail
umask 077
source "$(dirname "$0")/../deploy/certificates.sh"
case $(uname -s) in MINGW*|MSYS*) export MSYS2_ARG_CONV_EXCL='/CN=';; esac
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/ca" "$scratch/leaf"
create_authority "$scratch/ca" 2>"$scratch/errors"
issue_leaf "$scratch/ca" "$scratch/leaf" "$scratch" 2>>"$scratch/errors"
ca=$scratch/ca/ca.crt
cert=$scratch/leaf/server-cert.pem
openssl verify -CAfile "$ca" -purpose sslserver -verify_hostname orbit.localhost "$cert"
openssl verify -CAfile "$ca" -verify_ip 127.0.0.1 "$cert"
if openssl verify -CAfile "$ca" -verify_hostname unrelated.example "$cert" >/dev/null 2>&1; then exit 1; fi
cmp <(openssl pkey -in "$scratch/leaf/server-key.pem" -pubout) <(openssl x509 -in "$cert" -pubkey -noout)
