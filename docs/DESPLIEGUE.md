# Despliegue de Tutor en Proxmox

Estos bloques se ejecutan como **root en el host** de Proxmox (`pve-manager` 9.x). Crean el CT **109**, sin privilegios, con Debian 12, y dejan Tutor escuchando en el puerto **8080**. El nombre público `tutor.cainca.ovh` se añade en el panel de Cloudflare, en el túnel que ya corre en el CT 101. No hace falta tocar un fichero de configuración de `cloudflared`.

No hay secretos en este documento. El código se clona del repositorio público, sin token.

## 0. Variables en el host

Elige **una** forma de traer el código.

```bash
export TUTOR_GIT_URL='https://github.com/piaregistros/tutor.git'

# Alternativa, un tar.gz del código (la raíz del archivo debe contener package.json
# en el primer directorio, como un archivo de GitHub/Origin):
# export TUTOR_TARBALL_URL='https://ejemplo.invalid/tutor.tar.gz'

# Almacén de plantillas y disco de contenedores. Compruébalos en el paso 1
# y cámbialos si en tu host tienen otro nombre.
export TPL_STORAGE=local
export ROOT_STORAGE=local-lvm
```

## 1. Comprobaciones, solo lectura

Versión del host, que el CT 109 esté libre, plantillas Debian 12 y cómo está `cloudflared` en el CT 101 (Nginx-Proxy, `192.168.1.40`). El `sed` tapa el token del túnel si la unidad lo lleva en la línea de comando.

```bash
pveversion
echo "---- CT 109 ----"
if pct status 109 >/dev/null 2>&1; then
  echo "CT 109 YA EXISTE. No sigas al paso de creación."
  pct status 109
else
  echo "CT 109 libre."
fi
echo "---- almacenes ----"
pvesm status
echo "---- plantillas ya descargadas ----"
pveam list "${TPL_STORAGE:-local}" || true
echo "---- plantillas Debian 12 disponibles ----"
pveam update
pveam available --section system | grep debian-12-standard || true
echo "---- CT 101 (Nginx-Proxy) ----"
pct config 101 | sed -n '1,40p'
pct exec 101 -- hostname -I
echo "---- cloudflared (token oculto) ----"
pct exec 101 -- systemctl is-active cloudflared
pct exec 101 -- bash -lc 'systemctl cat cloudflared | sed -E "s/(--token[[:space:]]+)[^[:space:]]+/\1***REDACTED***/g; s/(TOKEN=).*/\1***REDACTED***/g"'
```

Qué tienes que ver:

- `pve-manager/9.` en la versión.
- `CT 109 libre.`
- Una línea `debian-12-standard_…tar.zst`.
- El CT 101 con dirección `192.168.1.40`.
- `cloudflared` en estado `active`. La unidad arranca el túnel con un token del panel (`tunnel run --token`), el túnel **Tunnel web**. Los nombres públicos no están en un fichero local: se añaden en Cloudflare Zero Trust.

Si el CT 109 ya existe, no lo borres desde aquí. Pasa al paso 3 solo si dentro ya hay Debian y quieres reinstalar la aplicación.

## 2. Crear el CT 109

Debian 12, sin privilegios, DHCP en `vmbr0`, 1 GB de RAM, 4 GB de disco, nesting, arranque con el host. El swap de 1 GB cabe en el disco y evita que `npm run build` muera por falta de memoria. Son 2 núcleos para esa compilación.

```bash
set -euo pipefail
if pct status 109 >/dev/null 2>&1; then
  echo "CT 109 ya existe. No se crea otro." >&2
  exit 1
fi
if [ -z "${TPL_STORAGE:-}" ] || [ -z "${ROOT_STORAGE:-}" ]; then
  echo "Define TPL_STORAGE y ROOT_STORAGE (paso 0)." >&2
  exit 1
fi

TEMPLATE="$(pveam list "${TPL_STORAGE}" | grep -o "${TPL_STORAGE}:vztmpl/debian-12-standard_[^[:space:]]*" | tail -1 || true)"
if [ -z "${TEMPLATE}" ]; then
  NAME="$(pveam available --section system | grep -o 'debian-12-standard_[^[:space:]]*' | tail -1)"
  if [ -z "${NAME}" ]; then
    echo "No hay plantilla debian-12-standard. Revisa la salida de pveam available." >&2
    exit 1
  fi
  pveam download "${TPL_STORAGE}" "${NAME}"
  TEMPLATE="${TPL_STORAGE}:vztmpl/${NAME}"
fi
echo "Plantilla: ${TEMPLATE}"

pct create 109 "${TEMPLATE}" \
  --hostname tutor \
  --unprivileged 1 \
  --ostype debian \
  --memory 1024 \
  --swap 1024 \
  --cores 2 \
  --rootfs "${ROOT_STORAGE}:4" \
  --net0 name=eth0,bridge=vmbr0,ip=dhcp \
  --features nesting=1 \
  --onboot 1

pct start 109
echo "Esperando a que el CT arranque…"
for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do
  if pct exec 109 -- true >/dev/null 2>&1; then
    break
  fi
  sleep 2
done
pct exec 109 -- hostname -I
```

## 3. Instalar Tutor dentro del CT

Hace falta `TUTOR_GIT_URL` **o** `TUTOR_TARBALL_URL` en el shell del host. El script `deploy/instalar.sh` instala Node.js 22 (rama LTS que usa Tutor), compila, crea `/etc/tutor.env`, la base en `/var/lib/tutor/tutor.db`, el servicio `tutor` en el puerto 8080 y una copia diaria de SQLite a las 03:15 (guarda 14 días). No borra la base si lo vuelves a ejecutar.

```bash
set -euo pipefail
if [ -z "${TUTOR_GIT_URL:-}" ] && [ -z "${TUTOR_TARBALL_URL:-}" ]; then
  echo "Exporta TUTOR_GIT_URL o TUTOR_TARBALL_URL." >&2
  exit 1
fi

pct exec 109 -- bash -lc 'apt-get update && apt-get install -y ca-certificates curl git'

if [ -n "${TUTOR_GIT_URL:-}" ]; then
  pct exec 109 -- env TUTOR_GIT_URL="${TUTOR_GIT_URL}" bash -c '
    set -euo pipefail
    if [ ! -d /opt/tutor/.git ]; then
      git clone --quiet "$TUTOR_GIT_URL" /opt/tutor
    fi
    bash /opt/tutor/deploy/instalar.sh
  '
else
  pct exec 109 -- env TUTOR_TARBALL_URL="${TUTOR_TARBALL_URL}" bash -c '
    set -euo pipefail
    tmp="$(mktemp -d)"
    curl -fsSL "$TUTOR_TARBALL_URL" -o "${tmp}/tutor.tgz"
    mkdir -p /opt/tutor
    tar -xzf "${tmp}/tutor.tgz" -C /opt/tutor --strip-components=1
    rm -rf "${tmp}"
    bash /opt/tutor/deploy/instalar.sh
  '
fi
```

`/etc/tutor.env` queda así la primera vez (sin secretos). Si el fichero ya existe, el script no lo pisa.

```bash
PORT=8080
HOST=0.0.0.0
TUTOR_DATA=/var/lib/tutor/tutor.db
TUTOR_TZ=Europe/Madrid
TUTOR_COOKIE_SECURE=1
```

Con `TUTOR_COOKIE_SECURE=1` la sesión solo se guarda al entrar por https. Por `http://IP:8080` responde la salud, pero el PIN no se queda guardado. El uso de la familia es por `https://tutor.cainca.ovh`.

## 4. IP, salud y el nombre público

```bash
pct exec 109 -- bash -lc 'hostname -I; curl -fsS http://127.0.0.1:8080/api/salud; echo'
```

Anota la IPv4 del CT (la de `192.168.1.x`). Desde el host:

```bash
TUTOR_IP="$(pct exec 109 -- hostname -I | awk '{print $1}')"
echo "Tutor escucha en http://${TUTOR_IP}:8080"
curl -fsS "http://${TUTOR_IP}:8080/api/salud"
echo
```

Tiene que imprimir `{"ok":true,"service":"tutor"}`.

En Cloudflare, abre **Zero Trust → Networks → Tunnels → Tunnel web → Public Hostname → Add a public hostname**:

| Campo | Valor |
| --- | --- |
| Subdomain | `tutor` |
| Domain | `cainca.ovh` |
| Type | HTTP |
| URL | `http://IP-DEL-CT:8080` |

No edites un config.yml en el CT 101. El conector de ese CT ya usa el token del panel y recogerá el nombre nuevo solo. La ruta es directa al CT 109, no pasa por el Nginx de `192.168.1.40`.

Cuando el panel lo publique:

```bash
curl -fsS https://tutor.cainca.ovh/api/salud
echo
```

La primera visita a `https://tutor.cainca.ovh` pide el PIN de la familia y el primer perfil.

El DHCP puede cambiar la IP. Si pasa, actualiza la URL en el mismo hostname del túnel. Para dejarla fija más adelante, sin rehacer el CT: reserva la MAC en el DHCP del router, o `pct set 109 -net0 name=eth0,bridge=vmbr0,ip=192.168.1.XX/24,gw=192.168.1.1` y reinicia el CT.

## Actualizar

Desde el host, con el clon git ya hecho en `/opt/tutor` (el `git pull` usa el remoto guardado en el clon):

```bash
pct exec 109 -- bash -c 'cd /opt/tutor && git pull --ff-only && bash deploy/instalar.sh'
```

Eso recompila, reinicia el servicio y **no** borra `/var/lib/tutor/tutor.db`. Las copias diarias están en `/var/lib/tutor/backups/`.
