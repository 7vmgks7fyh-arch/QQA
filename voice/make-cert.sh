#!/usr/bin/env bash
# 重新生成自签证书。局域网 IP 变了（路由器重新分配、换网）之后要跑一次，
# 否则手机上会报"证书对这个地址无效"。
#
#   ./make-cert.sh            # 自动探测当前局域网 IP
#   ./make-cert.sh 192.168.1.7  # 指定 IP
set -e
cd "$(dirname "$0")/certs"

IP="$1"
if [ -z "$IP" ]; then
  IP=$(node -e "
    const os=require('os');
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list || []) {
        if (i.family==='IPv4' && !i.internal && !/^169\.254\./.test(i.address) && !/^198\.(18|19)\./.test(i.address)) {
          console.log(i.address); process.exit(0);
        }
      }
    }
  ")
fi

if [ -z "$IP" ]; then
  echo "没探测到局域网 IP，请手动指定：./make-cert.sh 192.168.1.x"
  exit 1
fi

echo "为 $IP 重新签发证书…"

openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.crt -days 3650 \
  -subj "/CN=QQ Agent Voice CA" \
  -addext "basicConstraints=critical,CA:TRUE" \
  -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1

openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr \
  -subj "/CN=$IP" >/dev/null 2>&1

printf '%s\n' \
  "subjectAltName=IP:$IP,IP:127.0.0.1,DNS:localhost" \
  'extendedKeyUsage=serverAuth' \
  'basicConstraints=CA:FALSE' \
  'keyUsage=critical,digitalSignature,keyEncipherment' > san.cnf

openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -out server.crt -days 825 -extfile san.cnf >/dev/null 2>&1

openssl x509 -in ca.crt -outform der -out qqagent-ca.cer

rm -f server.csr

echo "完成。"
echo "注意：CA 换新了，手机上要重新安装一次 qqagent-ca.cer 并重新信任。"
