#!/bin/bash
# Instalación y actualización de Tutor dentro del CT.
# Idempotente: se puede ejecutar otra vez sin borrar la base de datos.
# No escribe secretos. El código llega por git (ya clonado, o TUTOR_GIT_URL)
# o por TUTOR_TARBALL_URL. Ninguna de las dos variables se guarda en el disco.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecuta este script como root dentro del CT." >&2
  exit 1
fi

APP_DIR=/opt/tutor
ENV_FILE=/etc/tutor.env
DATA_DIR=/var/lib/tutor
DB_FILE="${DATA_DIR}/tutor.db"
BACKUP_DIR="${DATA_DIR}/backups"

export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl git sqlite3

need_node=1
if command -v node >/dev/null 2>&1; then
  node_major="$(node -p 'process.versions.node.split(".")[0]')"
  if [ "${node_major}" -ge 22 ]; then
    need_node=0
  fi
fi
if [ "${need_node}" -eq 1 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

if [ ! -f "${APP_DIR}/package.json" ]; then
  mkdir -p "$(dirname "${APP_DIR}")"
  if [ -n "${TUTOR_GIT_URL:-}" ]; then
    git clone --quiet "${TUTOR_GIT_URL}" "${APP_DIR}"
  elif [ -n "${TUTOR_TARBALL_URL:-}" ]; then
    tmp="$(mktemp -d)"
    trap 'rm -rf "${tmp}"' EXIT
    curl -fsSL "${TUTOR_TARBALL_URL}" -o "${tmp}/tutor.tgz"
    mkdir -p "${APP_DIR}"
    tar -xzf "${tmp}/tutor.tgz" -C "${APP_DIR}" --strip-components=1
  else
    echo "No está el código en ${APP_DIR}." >&2
    echo "Exporta TUTOR_GIT_URL o TUTOR_TARBALL_URL y vuelve a lanzar el script." >&2
    exit 1
  fi
fi

if [ ! -f "${APP_DIR}/package.json" ]; then
  echo "El código descargado no contiene package.json." >&2
  exit 1
fi

if ! id tutor >/dev/null 2>&1; then
  useradd --system --home-dir "${DATA_DIR}" --shell /usr/sbin/nologin tutor
fi

cd "${APP_DIR}"
npm ci
npm run build
npm prune --omit=dev
chown -R root:tutor "${APP_DIR}"
chmod -R u+rwX,g+rX,o-rwx "${APP_DIR}"

mkdir -p "${DATA_DIR}" "${BACKUP_DIR}"
chown tutor:tutor "${DATA_DIR}"
chmod 750 "${DATA_DIR}"
chown root:tutor "${BACKUP_DIR}"
chmod 750 "${BACKUP_DIR}"

if [ ! -f "${ENV_FILE}" ]; then
  cat > "${ENV_FILE}" << 'EOF'
PORT=8080
HOST=0.0.0.0
TUTOR_DATA=/var/lib/tutor/tutor.db
TUTOR_TZ=Europe/Madrid
TUTOR_COOKIE_SECURE=1
EOF
  chown root:tutor "${ENV_FILE}"
  chmod 640 "${ENV_FILE}"
fi

node_bin="$(command -v node)"
cat > /etc/systemd/system/tutor.service << EOF
[Unit]
Description=Tutor
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=tutor
Group=tutor
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${node_bin} dist/server/index.js
Restart=on-failure
RestartSec=3
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
EOF

cat > /usr/local/sbin/tutor-backup << EOF
#!/bin/bash
set -euo pipefail
if [ ! -f "${DB_FILE}" ]; then
  exit 0
fi
mkdir -p "${BACKUP_DIR}"
sqlite3 "${DB_FILE}" ".backup '${BACKUP_DIR}/tutor-\$(date +%F).db'"
find "${BACKUP_DIR}" -name 'tutor-*.db' -mtime +14 -delete
EOF
chmod 755 /usr/local/sbin/tutor-backup

cat > /etc/cron.d/tutor-backup << 'EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
15 3 * * * root /usr/local/sbin/tutor-backup
EOF
chmod 644 /etc/cron.d/tutor-backup

systemctl daemon-reload
systemctl enable tutor
systemctl restart tutor

for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS http://127.0.0.1:8080/api/salud >/dev/null; then
    curl -fsS http://127.0.0.1:8080/api/salud
    echo
    exit 0
  fi
  sleep 1
done

echo "El servicio no ha respondido en /api/salud." >&2
systemctl status tutor --no-pager || true
exit 1
