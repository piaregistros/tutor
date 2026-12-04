# Tutor

Práctica diaria de matemáticas para casa. Cada niño o niña tiene su perfil, hace una hoja, la aplicación la corrige y no se pasa de grupo hasta que sale con soltura. La letra se reconoce en la propia tableta. No hace falta enviar los trazos a ningún sitio.

Está pensada para una tableta en horizontal o vertical, con lápiz (por ejemplo una Xiaomi Pad 6). Las respuestas se escriben a mano. En 6A y 5A se toca, no se escribe.

Los niveles con hojas son 6A, 5A, 4A, 3A, 2A, A, B, C, D y E. Cada uno tiene 200 hojas en 20 grupos de 10. Los niveles F a O ya están reservados en los datos: se pueden añadir después sin cambiar el resto de la aplicación.

## Qué hace

- Varios perfiles. El PIN del niño es opcional. El PIN de la familia abre la zona familia.
- La primera vez, una prueba corta propone un nivel y un grupo un poco por debajo de lo que ya sale. Una persona adulta lo confirma o lo cambia.
- En 6A y 5A se toca y se elige (contar dibujos, leer números). A partir de 4A se escribe el resultado.
- Cada día la meta son 10 hojas. Se puede cambiar por niño. Si la sesión se alarga, queda registrada y no hay castigo.
- Al terminar una hoja se corrige sola. Se guarda el tiempo y los fallos de la primera vez. Lo que esté mal se repite hasta dejar la hoja bien, y ese tiempo de corrección también se guarda.
- Al cerrar un grupo de 10: si el tiempo medio no pasa del máximo y los fallos medios no pasan el umbral (de inicio, 2), se avanza. Si no, el grupo se repite con hojas nuevas. Ir más rápido que el mínimo no frena.
- En 6A y 5A el tiempo no decide. Desde 4A, al acabar el nivel hay una prueba. Si sale, el nivel siguiente. Si no, se repasan los últimos grupos.
- Estrellas por hoja, una barra de progreso y una celebración cuando la hoja sale perfecta a la primera, cuando se pasa un grupo y cuando se sube de nivel.
- La zona familia muestra el historial, un calendario, gráficas, los ajustes y la descarga en JSON o CSV.

## Requisitos

- Node.js 22 o superior (la base de datos usa `node:sqlite`, que viene con Node 22).
- Para Docker: Docker Engine y el complemento Compose.
- Un contenedor LXC con Debian o Ubuntu, y salida al puerto que elijas (por defecto 8741).

## Variables

Copia el ejemplo y edítalo:

```bash
cp .env.example .env
```

| Variable | Para qué sirve | Ejemplo |
| --- | --- | --- |
| `PORT` | Puerto de escucha | `8741` |
| `HOST` | Dirección. `0.0.0.0` acepta conexiones de la red del contenedor | `0.0.0.0` |
| `TUTOR_DATA` | Ruta del archivo SQLite | `/var/lib/tutor/tutor.db` |
| `TUTOR_TZ` | Día de la sesión | `Europe/Madrid` |
| `TUTOR_COOKIE_SECURE` | `1` si la familia entra por https. `0` si entras por http en local | `1` |

Detrás de `https://tutor.cainca.ovh` el navegador usa https, así que `TUTOR_COOKIE_SECURE` debe ser `1`. Si lo dejas en `1` y abres la app por `http://`, el navegador no guardará la sesión.

El despliegue en el Proxmox de casa (CT 109, túnel de Cloudflare) está en [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md).

## Instalar con Docker

En el LXC, dentro de la carpeta de la aplicación:

```bash
apt update
apt install -y ca-certificates curl
# Instala Docker siguiendo la guía de Debian/Ubuntu si aún no está.
docker compose build
docker compose up -d
docker compose ps
```

La app escucha en el puerto 8741 del contenedor. Los datos quedan en `./data/tutor.db` del directorio desde el que lanzas Compose.

Para probar en el propio LXC por http, antes de arrancar:

```bash
# en docker-compose.yml, TUTOR_COOKIE_SECURE: "0"
docker compose up -d
```

Abre `http://IP-DEL-LXC:8741`. La primera pantalla pide el PIN de la familia (4 números) y el primer perfil.

## Instalar sin Docker (systemd)

Estos comandos asumen Debian o Ubuntu y que la carpeta de la aplicación está en `/opt/tutor`.

```bash
apt update
apt install -y ca-certificates curl
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
node -v

useradd --system --create-home --home-dir /var/lib/tutor --shell /usr/sbin/nologin tutor
mkdir -p /var/lib/tutor
chown tutor:tutor /var/lib/tutor

cd /opt/tutor
cp .env.example .env
```

Edita `/opt/tutor/.env`:

```bash
PORT=8741
HOST=0.0.0.0
TUTOR_DATA=/var/lib/tutor/tutor.db
TUTOR_TZ=Europe/Madrid
TUTOR_COOKIE_SECURE=1
```

Compila e instala el servicio:

```bash
cd /opt/tutor
npm ci
npm run build
cp deploy/tutor.service /etc/systemd/system/tutor.service
systemctl daemon-reload
systemctl enable --now tutor
systemctl status tutor
```

`npm run build` deja el cliente en `dist/client` y el servidor en `dist/server/index.js`. El servicio escucha en el puerto del `.env`.

Si el script de NodeSource no está disponible, instala el binario oficial de Node 22 y asegúrate de que `node` está en `/usr/bin/node`, que es la ruta del servicio. Si `node` queda en otro sitio, cambia `ExecStart` en la unidad.

## Túnel de Cloudflare

El contenedor no necesita un certificado: Cloudflare termina https y habla por http con el origen.

Ejemplo de entrada en la configuración de `cloudflared`:

```yaml
ingress:
  - hostname: tutor.cainca.ovh
    service: http://localhost:8741
  - service: http_status:404
```

No publiques el puerto 8741 en internet. Que solo llegue el túnel.

En la tableta, con Chrome: abre `https://tutor.cainca.ovh`, menú, «Añadir a la pantalla de inicio» o «Instalar aplicación». El manifiesto y el service worker permiten instalarla como PWA. Las hojas necesitan el servidor encendido: sin red no se guarda el progreso. El reconocedor de números se descarga una vez y luego se ejecuta en el navegador.

## Copias de seguridad

El único dato que hay que guardar es el archivo SQLite.

Con systemd:

```bash
install -d -o tutor -g tutor /var/backups/tutor
cp /var/lib/tutor/tutor.db "/var/backups/tutor/tutor-$(date +%F).db"
```

Con Docker, desde la carpeta de la aplicación:

```bash
cp data/tutor.db "data/tutor-$(date +%F).db"
```

SQLite también se puede copiar en caliente con el comando de backup, que es más seguro si alguien está practicando en ese momento:

```bash
sqlite3 /var/lib/tutor/tutor.db ".backup '/var/backups/tutor/tutor-$(date +%F).db'"
```

Para restaurar, para el servicio, sustituye el archivo y vuelve a arrancar:

```bash
systemctl stop tutor
cp /var/backups/tutor/tutor-2026-04-02.db /var/lib/tutor/tutor.db
chown tutor:tutor /var/lib/tutor/tutor.db
systemctl start tutor
```

La zona familia también descarga JSON y CSV de cada perfil. Eso no sustituye la copia del archivo: el JSON no incluye los PIN.

## Actualizar

Haz una copia del SQLite antes.

Con systemd:

```bash
cd /opt/tutor
systemctl stop tutor
cp /var/lib/tutor/tutor.db "/var/backups/tutor/tutor-$(date +%F-%H%M).db"
# Copia aquí la versión nueva, sin borrar .env ni /var/lib/tutor.
npm ci
npm run build
systemctl start tutor
systemctl status tutor
```

Con Docker:

```bash
cd /opt/tutor
cp data/tutor.db "data/tutor-$(date +%F-%H%M).db"
docker compose build
docker compose up -d
```

El volumen `./data` se conserva. No borres esa carpeta al actualizar.

## Desarrollo y pruebas

```bash
npm ci
npm test
npm run dev
```

`npm run dev` abre la interfaz en el puerto 4179 y el API en el 8741. `npm test` comprueba los generadores, la corrección, el avance de grupo y un recorrido guardado en SQLite.

`npm run build` y `npm start` sirven la aplicación ya compilada en un solo puerto (`PORT`, por defecto 8741).

Para reentrenar el reconocedor hace falta Python, numpy y acceso a los archivos MNIST. No hace falta para instalar:

```bash
python3 scripts/train_digits.py
```

El resultado se escribe en `public/digit-model.json`.

## Reconocimiento de la letra

El modelo es una red convolucional pequeña. Se entrenó con dígitos de MNIST y con copias giradas, inclinadas, más grandes y más pequeñas, para que un trazo torcido o corto se parezca a lo que ya ha visto. En la tableta, el trazo se endereza, se parte en cifras si hay un hueco claro, cada cifra se agranda hasta un tamaño parecido y, si el trazo es fino, se engorda un poco antes de pasarla por la red.

No hay teclado numérico en las hojas. Si el modelo está seguro, el número aparece debajo de la casilla y se puede borrar. Si duda, muestra «¿4?»: se puede aceptar con un toque o, si no es eso, borrar y escribirlo otra vez. Falla más cuando dos cifras se pegan, el trazo se cruza mucho o el número se sale de la casilla.

Nada del trazo sale de la tableta. A la aplicación solo llega el número ya leído.

## Niveles que hay ahora

| Nivel | Qué se practica | Tiempo de referencia |
| --- | --- | --- |
| 6A | Contar y leer hasta 10 | No cuenta para avanzar |
| 5A | Leer y tablas hasta 50, y números hasta 100 | No cuenta para avanzar |
| 4A | Escribir hasta 100, series y tablas | 0,5–2 min |
| 3A | Series hasta 120 y sumas +1, +2, +3 | 1–2 min |
| 2A | Sumas de +4 a +10, hasta 20 | 1–2 min |
| A | Sumas y restas horizontales. Los 3 últimos grupos son de repaso | 1–2 min, repaso 2–3 min |
| B | Sumas y restas en columna, de 2 y de 3 cifras | De 1–2 min hasta 3–5 min |
| C | Tablas, multiplicar por una cifra y divisiones exactas | Tablas 2–3, multiplicar 2–4 o 3–5, dividir 2–3 o 3–4 |
| D | Multiplicar 2×2 y más cifras en columna, división larga entre 2 cifras y simplificar fracciones | De 2–4 min a 4–7 min |
| E | Sumar, restar, multiplicar y dividir fracciones | De 2–4 min a 3–6 min |

El mínimo es una referencia de soltura. Solo se repite el grupo si la media se pasa del máximo, o si los fallos medios superan el umbral. Todo eso se cambia en la zona familia, también los minutos y los fallos de la prueba de nivel.
