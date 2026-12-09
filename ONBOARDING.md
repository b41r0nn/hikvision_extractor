# Onboarding · hikvision_extractor (Sistema de Control de Asistencia Biométrica)

> Generado el 2026-12-04 a partir del README, la documentación y el código. Fuente de verdad: el código.

## 1. Resumen

**Qué hace.** Extrae las marcaciones de un biométrico Hikvision por su API ISAPI, las guarda en PostgreSQL, calcula tardanzas con turnos versionados por día de semana, genera informes Excel y los envía por correo. Ofrece un panel web (login, dashboard, reportes, administración) con roles y permisos.

**Para quién.** Usuarios internos de REDIHOS (Representaciones y Distribuciones Hospitalarias S.A.S): administración y quienes consultan asistencia y tardanzas. El área que lo mantiene es Sistemas.

**Estado.**

| Dato | Valor | Fuente |
| --- | --- | --- |
| Versión de aplicación | `v1.6.2-ui-legibilidad` (tag de documentación posterior: `v1.6.3-docs`) | `README.md`, `git tag` |
| Último commit del repo | `3596d5e` (2026-11-10), añade el plan y el diseño de la plataforma multi-biométrico; el código de aplicación no cambia respecto a `2bc936f` | `git log` |
| En producción | Sí: `192.168.1.250`, carpeta `/home/sistemas/hikvision_extractor` (no es un clon de git; el código se copia) | `handoff_hikvision_asistencia.md`, memoria `hikvision-prod-deploy`, `CLAUDE.md` del workspace |
| Último despliegue documentado | 2026-11-10, commit `2bc936f` (Fase 5 del handoff) | `handoff_hikvision_asistencia.md` |
| Repositorio | `https://github.com/b41r0nn/hikvision_extractor.git` (rama principal `main`, con `origin/main`; existe además una rama local `backup-pre-rewrite`; no consta desde qué rama se despliega, ya que producción no es un clon) | `git remote -v` |

**Proyecto hermano.** `Vscode/sistema_de_control_de_asistencia/` (repo propio, `https://github.com/b41r0nn/sistema_de_control_de_asistencia.git`) **hereda de este**: su README dice "Base heredada: `hikvision_extractor` en `v1.6.3-docs`" y el diseño de `docs/superpowers/specs/` lo toma como punto de partida para convertirlo en una plataforma multi-biométrico (varias marcas, varias sedes, dispositivos dados de alta desde la interfaz). Según la memoria `plataforma-multibiometrico` (estado al 2026-11-12), ese trabajo está en curso (Hito 1, 15 de 17 tareas), con rama `main` y **sin pushear**. **El que corre en producción es `hikvision_extractor`**; no hay ninguna documentación que diga que el hermano esté desplegado. Las migraciones nuevas del hermano aún no se han verificado contra PostgreSQL. Cualquier cambio que se haga aquí debe tenerse presente por si hay que portarlo allá, pero `no documentado` si existe un procedimiento acordado para sincronizar ambos (ver Preguntas abiertas).

## 2. Stack y versiones

| Componente | Tecnología | Versión | Fuente (archivo) |
| --- | --- | --- | --- |
| Lenguaje (imagen backend) | Python | 3.11 (`python:3.11-slim`) | `backend.Dockerfile` |
| Lenguaje (venv local de la máquina de desarrollo) | Python | 3.12.10 | `.venv/pyvenv.cfg` |
| API | FastAPI + Uvicorn | sin fijar | `requirements.txt` |
| ORM | SQLAlchemy | sin fijar (el handoff menciona SQLAlchemy 2.1 en producción) | `requirements.txt`, `handoff_hikvision_asistencia.md` |
| Driver PostgreSQL | psycopg2-binary | sin fijar | `requirements.txt` |
| Migraciones | Alembic | sin fijar | `requirements.txt`, `alembic.ini` |
| Planificador | APScheduler | sin fijar | `requirements.txt` |
| Autenticación | python-jose[cryptography], passlib, argon2-cffi (Argon2id) | sin fijar | `requirements.txt` |
| Cifrado | cryptography (Fernet) | sin fijar | `requirements.txt` |
| Límite de peticiones | slowapi | `>=0.1.0` | `requirements.txt` |
| Excel / festivos / zona horaria | openpyxl `>=3.1.0`, holidays, tzdata | openpyxl `>=3.1.0`; el resto sin fijar | `requirements.txt` |
| Cliente HTTP | requests | `>=2.31.0` | `requirements.txt` |
| Configuración | python-dotenv, pydantic | sin fijar | `requirements.txt` |
| Pruebas | pytest `>=8.0`, pytest-cov `>=5.0`, httpx `>=0.27` | ver versión | `requirements.txt` |
| Base de datos | PostgreSQL | 15 (`postgres:15-alpine`) | `docker-compose.yml`, `docker-compose.prod.yml` |
| Frontend | HTML + JS (`index.html`, `app.js`), sin paso de build | `no documentado` (Tailwind/otras librerías vía CDN: no verificado) | `frontend/` |
| Servidor web / proxy | Nginx (`nginx:alpine`). El repo genera un certificado autofirmado al construir la imagen (openssl, 3650 días, CN `192.168.1.250`); en producción lo tapa un certificado de la CA interna `REDIHOS CA Interna` montado desde `/home/sistemas/pki` (ver sección 3.3) | sin fijar | `frontend.Dockerfile`, `frontend/nginx.conf` |
| Orquestación | Docker Compose (dos archivos: desarrollo y producción) | `no documentado` versión | `docker-compose.yml`, `docker-compose.prod.yml` |
| Dispositivo | Biométrico Hikvision, ISAPI sobre HTTP con autenticación Digest | modelo y firmware: `no documentado` | `extractor_hikvision.py`, README §4.11 |
| Correo | Servidor SMTP configurable desde el panel (`none`, `starttls`, `ssl`); proveedor real: `no documentado` | — | `backend/email_service.py`, handoff §8.11 |
| Zona horaria de negocio | `America/Bogota` | — | `backend.Dockerfile`, `backend/timezone.py` |

## 3. Arquitectura y diseño

### 3.1 Árbol de carpetas (lo relevante)

```text
hikvision_extractor/
├── backend/
│   ├── main.py                 # API FastAPI, lifespan (migra, siembra, backfill, scheduler), rate limiting, CORS
│   ├── auth.py                 # JWT, Argon2id, RBAC (require_perm), init_rbac
│   ├── models.py               # Modelos SQLAlchemy
│   ├── database.py             # Engine, SessionLocal, get_db (fuerza postgresql+psycopg2://)
│   ├── scheduler.py            # APScheduler: sync de empleados, extracción horaria, reportes
│   ├── report_service.py       # Excel, festivos, tardanzas, fusión de marcas, horario vigente
│   ├── sync_empleados.py       # Alta/actualización de empleados desde el biométrico
│   ├── email_service.py        # Envío SMTP con adjunto Excel
│   ├── config_service.py       # Clave-valor persistente (destinatarios, periodicidad, alertas)
│   ├── config_correo_service.py# Configuración SMTP cifrada
│   ├── crypto_service.py       # Fernet (exige FERNET_KEY)
│   ├── device_config.py        # DEVICE_IP / DEVICE_USER / DEVICE_PASS compartidos
│   ├── device_lock.py          # Lock que serializa toda llamada HTTP al biométrico
│   ├── extraction_lock.py      # Lock que serializa extracciones (scheduler, backfill, manual)
│   ├── logging_config.py       # Log rotativo (LOG_DIR/app.log)
│   └── timezone.py             # hoy_bogota(), ahora_bogota(), ahora_utc()
├── frontend/                   # index.html, app.js, nginx.conf, logo y favicons (se hornean en la imagen)
├── alembic/versions/           # 6 migraciones (ver sección 4)
├── tests/                      # conftest.py + 4 módulos de prueba
├── extractor_hikvision.py      # Extractor ISAPI (también usable como script)
├── generar_informe.py          # CLI: Excel desde PostgreSQL
├── migrate_csv.py              # CLI: importa CSV de iVMS-4200 (legacy/eventos.csv)
├── reset_admin_password.py     # Resetea la contraseña del admin en la BD
├── backup.sh / backup.ps1      # Respaldo de BD y .env
├── restaurar.bat               # git reset --hard al tag v0.0 (destructivo)
├── scripts/testing/            # Utilidades de pruebas de evidencia (Windows)
├── legacy/                     # Artefactos antiguos (SQLite, CSV, Excel); ver legacy/README.md
├── docs/superpowers/           # Diseño y plan de la plataforma multi-biométrico (proyecto hermano)
├── docker-compose.yml          # Desarrollo
├── docker-compose.prod.yml     # Producción
├── backend.Dockerfile, frontend.Dockerfile, .dockerignore
├── README.md                   # Documentación general (versión, API, operación)
├── handoff_hikvision_asistencia.md  # Historia, decisiones y evidencias por fase
├── MIGRACION_UBUNTU.md         # Guía de despliegue a Ubuntu Server
└── POSTMORTEM_login_admin_20260730.md
```

`test_evidencia/` (ignorado por git) guarda scripts y registros de las pruebas de evidencia del handoff; `backups/` también está ignorado.

### 3.2 Diagrama

```mermaid
flowchart LR
    DEV["Biométrico Hikvision 192.168.1.127"] -->|"ISAPI Digest"| EXT["extractor_hikvision.py y sync_empleados.py"]
    EXT --> DB[("PostgreSQL 15")]
    subgraph BE ["Contenedor backend (FastAPI)"]
        MAIN["backend/main.py"]
        SCH["APScheduler"]
        REP["report_service.py"]
        MAIL["email_service.py"]
    end
    SCH --> EXT
    MAIN --> EXT
    MAIN --> DB
    REP --> DB
    MAIL --> REP
    MAIL -->|"SMTP"| SMTP["Servidor SMTP"]
    NGINX["Nginx 80/443"] -->|"proxy /api/"| MAIN
    USER["Navegador"] -->|"HTTPS"| NGINX
```

### 3.3 Módulos y flujo de datos

- **Arranque** (`lifespan` en `backend/main.py`): configura el log, ejecuta `alembic upgrade head`, carga festivos colombianos, siembra roles/permisos/usuario admin (`init_rbac`), crea configuración por defecto, y si `ultima_extraccion_exitosa` es anterior a hoy lanza un **backfill** en un hilo (commit día por día, con un watchdog que mata el proceso si supera `BACKFILL_TIMEOUT_SEC`; Docker lo reinicia por `restart: always`). Luego inicia el scheduler.
- **Scheduler** (`backend/scheduler.py`): `sync_empleados_diaria` a las 7:00; `extraccion_periodica` cada hora de 6:00 a 20:00 (`hour=6-20, minute=0`); `reporte_semanal` y `reporte_mensual` configurables en caliente. `misfire_grace_time=60`, `coalesce=True`.
- **Extracción** (`extractor_hikvision.py`): consulta `/ISAPI/AccessControl/AcsEvent?format=json` por día; si el dispositivo trunca, divide en AM/PM y luego en Q1-Q4; filtra eventos de huella, rostro y tarjeta aprobados; deduplica por empleado, fecha y hora. Falla de red lanza `DeviceUnavailableError` y no marca la extracción como exitosa.
- **Concurrencia**: `device_lock` (una sola llamada HTTP al aparato a la vez) y `extraction_lock` (una sola extracción a la vez).
- **Reportes** (`report_service.py`): lunes a viernes sin festivos; fusiona marcas del mismo empleado y día dentro de `MARCA_FUSION_MINUTOS`; modos `entrada_salida` y `completo`; tardanzas contra `turno_horario`.
- **Frontend**: Nginx sirve estáticos y hace proxy de `/api/` a `http://backend:8000/api/`; el frontend usa la ruta relativa `/api`.
- **Seguridad**: JWT, Argon2id, RBAC por permisos en tablas, CORS por `CORS_ORIGINS`, rate limiting (`10/min` en login, `5/min` en `/api/extraer`), HTTPS. En local, certificado autofirmado generado por `frontend.Dockerfile`. **En producción (`:443`) lo firma `REDIHOS CA Interna` desde el 2026-11-11**: el `docker-compose.prod.yml` **del servidor** monta los archivos de `/home/sistemas/pki` (`hikvision.*`) sobre el autofirmado, y ese montaje **no está en el `docker-compose.prod.yml` del repo**. No hay que quitarlo ni pisarlo; el certificado vence el 13-feb-2029 y se renueva con `/home/sistemas/pki/instalar-certs.sh` (`ssh sysadmin-prod`). Fuente: memoria `pki-interna-redihos`, no verificada contra el servidor al redactar.

### 3.4 Dependencias con otros proyectos y con el servidor

- Corre en `192.168.1.250` junto a SysAdmin (`:6060`), OCS (`:8081`), PDF ToolOffice (`:3000`) y Kyocera (`CLAUDE.md` del workspace).
- **Choque de puertos 80/443**: `hikvision_frontend` publica 80 y 443; `ocsinventory-proxy` (OCS) pide los mismos. Quien arranque primero se queda los puertos y Docker no reintenta un arranque fallido. Aplicado el 2026-10-20: `ocsinventory-proxy` queda con restart `no` a propósito (memoria `servidor-resiliencia-energia`).
- Red Docker de producción: `hikvision_extractor_hikvision_net` (memoria `hikvision-prod-deploy`; en el compose se declara `hikvision_net`).
- El biométrico debe estar en la misma red que el servidor (`DEVICE_IP` por defecto `192.168.1.127`).
- Proyecto hermano `sistema_de_control_de_asistencia/`: ver sección 1.

## 4. Bases de datos

### 4.1 Conexión de producción y de desarrollo con Docker

| Dato | Valor | Fuente |
| --- | --- | --- |
| Motor | PostgreSQL 15 (Alpine) | `docker-compose*.yml` |
| Host | `db` (nombre del servicio, dentro de la red Docker) | `.env.example` |
| Puerto | 5432 (en producción **no se publica**; en desarrollo se publica `5432:5432`) | `docker-compose*.yml` |
| Base de datos | `hikvision` (variable `POSTGRES_DB`) | `.env.example` |
| Usuario | `admin` (variable `POSTGRES_USER`) | `.env.example` |
| Contraseña | variable `POSTGRES_PASSWORD`, definida en `.env` (también dentro de `DATABASE_URL`) | `.env` |
| Contenedor | `hikvision_db`, volumen `pgdata` | `docker-compose*.yml` |

`backend/database.py` exige `DATABASE_URL` (sin valor por defecto, falla al arrancar) y reescribe `postgresql://` a `postgresql+psycopg2://`. `alembic/env.py` hace lo mismo.

### 4.2 SQLite (solo pruebas y evidencias)

Las pruebas usan SQLite en memoria (`tests/conftest.py`, `StaticPool`). El README admite `DATABASE_URL=sqlite:///./test.db` para desarrollo sin Docker. Los archivos `test_login.db` y `test_login2.db` de la raíz son restos de pruebas; no se han abierto para este documento.

### 4.3 Tablas principales (nombres reales de `backend/models.py`)

| Tabla | Propósito |
| --- | --- |
| `turnos` | Turnos. El horario real vive en `turno_horario`; columnas `hora_entrada` y `tolerancia_minutos` deprecadas |
| `turno_horario` | Horario versionado por `dia_semana` (0=lunes ... 4=viernes) y `vigente_desde`; índice único `(turno_id, dia_semana, vigente_desde)` |
| `empleados` | Personas; `employee_id` enlaza con el biométrico; `turno_id` obligatorio de hecho para calcular tardanzas |
| `festivos` | Festivos colombianos (librería `holidays`), recargados en cada arranque |
| `registros_asistencia` | Marcas: `empleado_id`, `nombre_empleado`, `fecha`, `hora`, `tipo_evento`, `evento_raw`; restricción única `(empleado_id, fecha, hora)` |
| `configuracion` | Clave-valor (destinatarios, periodicidad, `ultima_extraccion_exitosa`, `extraccion_incompleta_dias`) |
| `configuracion_correo` | Fila única (`id = 1`) con SMTP; contraseña cifrada con Fernet |
| `permisos`, `roles`, `rol_permiso` | RBAC |
| `usuarios` | Usuarios del panel (`password_hash`, `rol_id`, `activo`, `requiere_cambio_password`, `updated_by`, `updated_at`) |

La relación `Empleado`-`RegistroAsistencia` es `viewonly` porque `empleado_id` puede no corresponder a ningún empleado (marcas "sin asociar").

### 4.4 Migraciones

Alembic, en orden: `90d3e571a1b6` (baseline) → `25e5f322addf` (turno_horario) → `f3321bd4c48b` (configuracion_correo) → `ea4c5fd67b9f` (columnas de auditoría de usuarios) → `b7c4e19a2f30` (único en registros) → `c9d1e2f3a4b5` (índices de rendimiento). El backend ejecuta `alembic upgrade head` al arrancar. **Las migraciones nuevas deben ser idempotentes** (`if_not_exists=True` en índices): producción ya tenía índices creados por SQLAlchemy y una migración que los recrea sin esa opción deja el backend en bucle de reinicios (commit `22135e2`, memoria `hikvision-prod-deploy`).

### 4.5 Respaldos

- `backup.sh` / `backup.ps1`: `pg_dump` a `backups/hikvision_latest.sql` (siempre sobrescrito), copia de `.env` a `backups/.env.backup`, y copia secundaria en `~/backups_redihos` (bash). Usan `docker compose exec` sin `-f`, es decir, el compose de desarrollo.
- En Windows hay una tarea programada `HikvisionBackupDiario` a las 08:00 (handoff §2.11).
- En el servidor, la guía propone `cron` a las 2:00 AM (`MIGRACION_UBUNTU.md` §17). Si ese cron está activo hoy: `no documentado`.
- Antes del despliegue del 2026-11-10 se respaldaron los archivos sustituidos en `~/hikvision_extractor/backups/pre_deploy_20261110_094448/`; antes del de 2026-09-29, BD y `.env` en `/home/sistemas/backups_redihos_prod/`.

## 5. Configuración del entorno

Archivo `.env` en la raíz (nombre obligatorio: ambos compose declaran `env_file: .env`). Plantilla: `.env.example`.

| Variable | Obligatoria | Propósito | Dónde se lee |
| --- | --- | --- | --- |
| `DATABASE_URL` | Sí | URL de PostgreSQL; sin ella el backend no arranca | `backend/database.py:9`, `alembic/env.py:19` |
| `POSTGRES_USER` | Sí (compose) | Usuario del contenedor `db` | `docker-compose*.yml` |
| `POSTGRES_PASSWORD` | Sí (compose) | Contraseña del contenedor `db` | `docker-compose*.yml` |
| `POSTGRES_DB` | Sí (compose) | Nombre de la base | `docker-compose*.yml` |
| `DEVICE_IP` | Sí en la práctica | IP del biométrico (defecto en código `192.168.1.127`) | `backend/device_config.py:15` |
| `DEVICE_USER` | Sí en la práctica | Usuario del biométrico (defecto `admin`) | `backend/device_config.py:16` |
| `DEVICE_PASS` | Sí en la práctica | Contraseña del biométrico; el código trae un valor por defecto de marcador | `backend/device_config.py:17` |
| `SECRET_KEY` | Sí | Firma JWT; falla al arrancar si falta | `backend/auth.py:18` |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | No | Vida del token (defecto 480) | `backend/auth.py:25` |
| `FERNET_KEY` | Sí | Cifra la contraseña SMTP en la BD; falla si falta | `backend/crypto_service.py:13` |
| `ADMIN_USERNAME` | No | Usuario admin inicial (defecto `admin`) | `backend/auth.py:146-151`, `reset_admin_password.py` |
| `ADMIN_PASSWORD` | Sí en la práctica | Contraseña inicial del admin; solo se usa si el usuario no existe. Si falta, el código usa un valor por defecto débil (`admin`): definirla siempre | `backend/auth.py:153`, `reset_admin_password.py` |
| `REPORTES_USERNAME` / `REPORTES_PASSWORD` | No | Si `REPORTES_USERNAME` existe, siembra un usuario de solo consulta de informes | `backend/auth.py:163-172` |
| `CORS_ORIGINS` | No | Orígenes permitidos, separados por coma (defecto `http://192.168.1.250,http://localhost`) | `backend/main.py:193` |
| `BACKFILL_TIMEOUT_SEC` | No | Techo del backfill de arranque; `0` desactiva el watchdog. **Valor por defecto en el código: 600 s** (`os.getenv("BACKFILL_TIMEOUT_SEC", "600")`); `.env.example` y el README dicen 3600, pero solo vale 3600 si se define en `.env`. Fuente de verdad: el código | `backend/main.py:141` |
| `MARCA_FUSION_MINUTOS` | No | Ventana de fusión de marcas (defecto 2; `0` desactiva) | `backend/report_service.py:290` |
| `REPORT_RECIPIENTS` | No | Destinatarios iniciales de reportes | `backend/config_service.py:15` |
| `REPORTE_SEMANAL_DIA/HORA/MINUTO`, `REPORTE_MENSUAL_DIA/HORA/MINUTO` | No | Valores por defecto de periodicidad (luego se editan desde el panel) | `backend/config_service.py:16-21` |
| `LOG_DIR` | No | Carpeta del log rotativo (defecto `/app/logs`) | `backend/logging_config.py:29` |
| `DEFAULT_TURNO_ENTRADA`, `DEFAULT_TOLERANCIA_MINUTOS` | No | **Deprecadas**: ya no se leen en el código | `.env.example` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_APP_PASSWORD` | No | **Deprecadas**: el SMTP se configura en el panel y se guarda en la BD | `.env.example` |

Ejemplo de `.env` con valores ficticios:

```env
DATABASE_URL=postgresql://admin:cambia-esto@db:5432/hikvision
POSTGRES_USER=admin
POSTGRES_PASSWORD=cambia-esto
POSTGRES_DB=hikvision

# En desarrollo NO uses la IP del biométrico real (192.168.1.127): 192.0.2.10 es de la red de documentación y no existe
DEVICE_IP=192.0.2.10
DEVICE_USER=usuario_ejemplo
DEVICE_PASS=cambia-esto

BACKFILL_TIMEOUT_SEC=3600   # el defecto del código es 600; aquí se fija como en .env.example
MARCA_FUSION_MINUTOS=2
REPORT_RECIPIENTS=rrhh@example.local

# python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
FERNET_KEY=cambia-esto
# python -c "import secrets; print(secrets.token_urlsafe(32))"
SECRET_KEY=cambia-esto
ACCESS_TOKEN_EXPIRE_MINUTES=480

ADMIN_USERNAME=admin
ADMIN_PASSWORD=cambia-esto

CORS_ORIGINS=http://localhost,http://localhost:3000
```

Si cambian `POSTGRES_PASSWORD` o `POSTGRES_USER`, `DATABASE_URL` debe cambiar igual. Si se restaura una BD con `configuracion_correo`, `FERNET_KEY` debe ser **la misma** que la que cifró los datos (`MIGRACION_UBUNTU.md` §7 y §10.5).

## 6. Puesta en marcha

### 6.1 Prerrequisitos

- Git, Docker y Docker Compose (v2, comando `docker compose`). Versiones: `no documentado`.
- Para correr pruebas sin Docker: Python (la imagen usa 3.11; el entorno de desarrollo actual usa 3.12.10).
- Acceso de red al biométrico solo si se quiere extraer datos reales; las pruebas no lo necesitan. **Ojo: en local, sin cambiar `DEVICE_IP`, la aplicación sí intenta conectarse al biométrico de producción** (ver el aviso de la sección 6.2).

### 6.2 Entorno de desarrollo (Docker)

> **AVISO: el entorno local apunta por defecto al biométrico de producción y lo consulta solo.** Si `DEVICE_IP` no se define, el código usa `192.168.1.127` (`backend/device_config.py:15`), que es el aparato real. El `lifespan` arranca el scheduler siempre (`backend/main.py:180`, `start_scheduler()` sin condición): `extraccion_periodica` consulta el aparato cada hora en punto de 06:00 a 20:00 y `sync_empleados` a las 07:00 (`backend/scheduler.py`). En una máquina dentro de la LAN eso significa intentos de login (fallidos con credenciales ficticias, o lecturas reales de datos personales con las reales) contra el aparato de producción. **Antes de `docker compose up`, pon en `DEVICE_IP` una IP inexistente o de pruebas (por ejemplo `192.0.2.10`, reservada para documentación) o desconéctate de la LAN.**
>
> **Desactivar el scheduler:** no documentado. En el código no hay variable ni flag para ello (`start_scheduler()` se llama sin condición; `grep` de `SCHEDULER` en `backend/` solo da mensajes de log). Ver Preguntas abiertas.

1. Obtener el código: `git clone https://github.com/b41r0nn/hikvision_extractor.git` y entrar a la carpeta.
2. Crear el `.env`: `cp .env.example .env` (en PowerShell: `Copy-Item .env.example .env`). Rellenar los valores (sección 5) y **cambiar `DEVICE_IP` por una IP inexistente** (aviso anterior). El `.env.example` trae marcadores de posición `<...>` que hay que sustituir; no usar los valores de ejemplo en producción.
3. Generar `SECRET_KEY` y `FERNET_KEY` con los comandos de la sección 5 y pegarlos en `.env`.
4. Levantar: `docker compose up -d --build`. El compose de desarrollo monta el código (`.:/app`), arranca Uvicorn con `--reload` y publica `db:5432`, `backend:8000` y `frontend:3000`.
5. Las migraciones, los festivos, los roles y el usuario admin se crean solos en el arranque del backend (`lifespan`); no hace falta ejecutar nada más. Para forzar las migraciones: `docker compose exec backend alembic upgrade head`.
6. Entrar con el usuario `ADMIN_USERNAME` y la contraseña `ADMIN_PASSWORD` del `.env`; el sistema obliga a cambiarla en el primer login.
7. Comprobar:
   - `curl http://localhost:8000/health` debe devolver `{"status":"ok"}`.
   - API interactiva en `http://localhost:8000/docs`.
   - **Panel (verificado en la configuración, no ejecutado):** `http://localhost:3000` **no abre el panel tal como viene el compose de desarrollo**. `frontend.Dockerfile` copia siempre `frontend/nginx.conf` (con `COPY nginx.conf /etc/nginx/conf.d/default.conf`; el bind mount `./frontend:/usr/share/nginx/html` solo cubre los estáticos, no esa configuración), y esa configuración responde en el puerto 80 con `return 301 https://$host$request_uri;`. El navegador es redirigido a `https://localhost/` (sin puerto, porque `$host` no lo incluye) y el compose de desarrollo solo publica `3000:80`, no el 443: la conexión falla. El README (§9.2) afirma lo contrario y está desactualizado. Dos formas de entrar:
     - **Opción A (la que menos toca):** crear un archivo local `docker-compose.override.yml` junto al compose, que Compose lee solo, con `services: { frontend: { ports: ["443:443"] } }` (las listas de puertos se suman a las del compose base), y `docker compose up -d`. Abrir `http://localhost:3000` (redirige) o directamente `https://localhost/`. No existe en el repo: no documentado, propuesta no probada.
     - **Opción B:** levantar con `docker compose -f docker-compose.prod.yml up -d --build` y abrir `https://localhost/`. Sin recarga automática de código, sin puerto 8000 ni 5432 publicados (no hay `/docs` ni `curl localhost:8000`; el healthcheck pasa por la red interna).
     - En ambos casos, en local, el certificado es el autofirmado del repo (`CN=192.168.1.250`, SAN `192.168.1.250` y `127.0.0.1`, **no** `localhost`; el de la CA interna solo existe en el servidor): el navegador avisa y hay que aceptar la excepción. Si el 80 o el 443 de la máquina ya están ocupados, el contenedor no arranca.
     - Alternativa sin panel: usar la API directamente en `http://localhost:8000/docs` (solo compose de desarrollo).

### 6.3 Solo pruebas, sin Docker

1. Crear un entorno virtual e instalar `pip install -r requirements.txt`.
2. `python -m pytest tests/ -v` (usa SQLite en memoria; `tests/conftest.py` fija las variables necesarias). No requiere PostgreSQL ni biométrico. Ejecutar siempre apuntando a `tests/`: un `pytest` sin argumentos también recoge `test_evidencia/` (ignorado por git, con scripts que fallan al importarse). Con `tests/`, `pytest --collect-only -q` recoge **56 tests** (17 + 11 + 13 + 15).

Diferencias Windows/Linux: `backup.ps1` frente a `backup.sh`; `restaurar.bat` y `scripts/testing/launch_test.bat` son solo de Windows (este último tiene una ruta absoluta de la máquina de desarrollo incrustada).

### 6.4 Producción

No se arranca desde cero con este documento: el sistema ya corre en `192.168.1.250`. Para un servidor nuevo, seguir `MIGRACION_UBUNTU.md` (usar siempre `docker-compose.prod.yml`). Notas: esa guía menciona puertos 80 y 8000 y acceso por `http://`, lo cual está desactualizado respecto del compose actual (80 redirige a 443; el backend no se expone).

## 7. Problemas conocidos y solución

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| Login del admin da 401 con la contraseña del `.env` | `init_rbac` solo crea el admin si no existe; cambiar `ADMIN_PASSWORD` después no actualiza la BD (`POSTMORTEM_login_admin_20260730.md`) | Resetear en BD con `reset_admin_password.py` o el comando de la sección 8; poner `requiere_cambio_password = True` explícitamente |
| 401 inexplicable en `localhost:8000` | Otro proceso `uvicorn` ocupando el puerto | `docker compose stop backend` y probar `curl`; si aún responde, hay otro backend |
| El backend entra en bucle de reinicios tras un despliegue | Migración que crea índices ya existentes en prod | Escribir migraciones idempotentes (`if_not_exists=True`) |
| `ModuleNotFoundError: No module named 'psycopg'` | SQLAlchemy intenta psycopg 3 con `postgresql://` | Ya resuelto: `database.py` y `alembic/env.py` fuerzan `postgresql+psycopg2://` |
| Healthcheck del backend falla | Falta `wget` en `python:3.11-slim` | Ya resuelto: `backend.Dockerfile` instala `wget` |
| Cambié `index.html` o `app.js` y el servidor sigue sirviendo lo anterior | El frontend no usa bind mount en producción; los estáticos van horneados en la imagen | `docker compose -f docker-compose.prod.yml build frontend` y `up -d frontend`; verificar con `docker exec hikvision_frontend sha1sum /usr/share/nginx/html/index.html`. Solo recrear el contenedor no publica nada |
| `/api/health` da 404 | `/health` está fuera del prefijo `/api` y nginx solo proxea `/api/` | No es un error; usar `/health` directo al backend o `/api/status` con JWT |
| Faltaron turnos/horarios tras regenerar el entorno | Tablas `turnos` y `turno_horario` vacías (causa exacta `no documentado`; handoff §8.13) | Recrear desde Admin → Turnos; hacer respaldos (`backup.*`) |
| Error de Fernet / `InvalidToken` al leer el SMTP | `FERNET_KEY` distinta de la que cifró `configuracion_correo` | Recuperar la clave original, o `DELETE FROM configuracion_correo;` y reconfigurar en el panel |
| Tardanzas vacías o `HorarioNoConfiguradoError` | Empleado sin `turno_id` o turno sin horario | Asignar turno en Admin; los endpoints de tardanzas omiten silenciosamente los casos sin horario |
| Banner "Extracción incompleta" | El aparato devolvió menos eventos que `totalMatches`, incluso con AM/PM/Q1-Q4 | Revisar `/api/status` (`extraccion_incompleta`); reextraer el día |
| Alerta de extracción atrasada | Pasaron más de 3 h sin extracción exitosa. Fuente de verdad: `backend/main.py` (`/api/status`, `if horas_desde_ultima > 3`) y handoff 3.19; el README §6.2 y partes del handoff aún dicen 26 h y están desactualizados | Revisar conectividad con el biométrico y `docker compose logs backend` |
| Backfill matado por watchdog | Superó `BACKFILL_TIMEOUT_SEC` | Es esperado; Docker reinicia y retoma desde el último día commiteado. Subir el valor si el aparato es lento (~80 s por día) |
| Puertos 80/443 ocupados al reiniciar el servidor | Choque con `ocsinventory-proxy` | Ver memoria `servidor-resiliencia-energia`; el proxy de OCS queda con restart `no` |
| Panel de desarrollo en `localhost:3000` redirige a `https://localhost/` y no carga | `frontend.Dockerfile` copia siempre `nginx.conf`, que redirige 80 a 443, y el compose de desarrollo solo publica `3000:80` (no el 443) | Ver paso 7 de la sección 6.2: añadir el 443 con un `docker-compose.override.yml` local, o usar `docker-compose.prod.yml` y abrir `https://localhost/` |
| En local, el navegador avisa de certificado no confiable | El certificado es el autofirmado que genera `frontend.Dockerfile`; la CA interna solo firma el de producción | Aceptar la excepción |
| Tras desplegar, el navegador vuelve a avisar de certificado no confiable en `https://192.168.1.250` | Se sobrescribió el `docker-compose.prod.yml` del servidor con el del repo, que no trae el montaje de `/home/sistemas/pki`; `:443` volvió al autofirmado de la imagen, cuya huella cambia en cada build | Restaurar el montaje de `/home/sistemas/pki` en el `docker-compose.prod.yml` del servidor (copia de respaldo del compose antes de desplegar) y recrear `frontend`; después `ssh sysadmin-prod '/home/sistemas/pki/instalar-certs.sh'` si hace falta reinstalar el certificado. Fuente: memoria `pki-interna-redihos` |
| Correos con pie "Sistema de Control de Asistencia Biométrica" sin verificar | La suite no afirma sobre el cuerpo de los correos | Enviar un correo real desde Administración → Correo |

## 8. Comandos útiles

```bash
# Pruebas (SQLite en memoria)
python -m pytest tests/ -v --cov=backend --cov=extractor_hikvision --cov-report=term-missing
python -m pytest tests/test_api_endpoints.py -v

# Desarrollo
docker compose up -d --build
docker compose logs -f backend
docker compose exec backend alembic upgrade head

# Producción (en el servidor, desde la carpeta del proyecto)
docker compose -f docker-compose.prod.yml build --no-cache backend
docker compose -f docker-compose.prod.yml up -d backend
docker compose -f docker-compose.prod.yml build frontend
docker compose -f docker-compose.prod.yml up -d frontend
docker compose -f docker-compose.prod.yml logs -f backend
docker exec hikvision_backend tail -f /app/logs/app.log

# Base de datos
docker compose exec db psql -U admin -d hikvision

# Informes y datos
python generar_informe.py --start 2026-07-01 --end 2026-07-31 --output reporte.xlsx
python migrate_csv.py legacy/eventos.csv

# Respaldo
bash backup.sh
powershell -ExecutionPolicy Bypass -File backup.ps1
docker compose exec -T db psql -U admin -d hikvision < backups/hikvision_latest.sql   # restaurar BD

# Resetear el admin (dentro del contenedor; ver POSTMORTEM_login_admin_20260730.md sección 7)
docker compose exec backend python reset_admin_password.py
```

**Despliegue a producción (resumen).** El código se copia al servidor (no es un clon de git): conexión SSH siempre por el alias `sysadmin-prod` con llave. Secuencia: `scp` de los archivos cambiados, `docker compose -f docker-compose.prod.yml build <servicio>`, `up -d <servicio>`; si solo cambia el frontend se reconstruye solo `frontend`. Verificar con `curl -sk https://192.168.1.250/...` y el `sha1sum` del `index.html`. Respaldar BD y `.env` antes de cada despliegue.

> **Aviso: no copiar `docker-compose.prod.yml` a ciegas.** El del servidor lleva un montaje de `/home/sistemas/pki` (certificado de la CA interna en `:443`) que el del repo no tiene. Sobrescribirlo devuelve `:443` al autofirmado. Antes de copiar ese archivo, comparar con el del servidor (`ssh sysadmin-prod 'cat <ruta-del-proyecto>/docker-compose.prod.yml'`) y conservar el montaje; normalmente solo hace falta copiar el código y reconstruir el servicio.
 Detalle completo: `MIGRACION_UBUNTU.md`, `README.md` §9 y la memoria `hikvision-prod-deploy`. Según el `CLAUDE.md` del workspace, no se commitea, pushea ni despliega sin que el responsable lo pida.

Endpoints útiles (con JWT): `GET /api/status`, `POST /api/extraer` (rango máximo 365 días), `POST /api/empleados/sync`, `GET /api/tardanzas/acumulado`, `POST /api/reportes/generar`, `POST /api/usuarios/{id}/resetear-password`. El login es `POST /api/auth/login`.

## 9. Pendientes y deuda técnica

- **Rotar credenciales** de producción: `ADMIN_PASSWORD`, `SECRET_KEY`, `FERNET_KEY`, `DEVICE_PASS`, `POSTGRES_PASSWORD` (`README.md` §14).
- **Configurar y probar el SMTP real** desde Administración → Correo; hasta que no se envíe un correo real no se verifica el pie de los correos (`README.md` §14, handoff Fase 5).
- **Confirmar que todos los empleados activos tienen `turno_id`** (`README.md` §14).
- **Columnas deprecadas** `hora_entrada` y `tolerancia_minutos` en `turnos` y `empleados`: siguen en el esquema sin uso; candidatas a una migración de limpieza (handoff §8.10). También las variables `DEFAULT_TURNO_*` y `SMTP_*` de `.env.example`.
- **Auditoría limitada**: `usuarios.updated_by`/`updated_at` solo reflejan el último reset de contraseña; para trazabilidad completa haría falta una tabla de auditoría (handoff Fase 2).
- **Endpoint de reseteo de contraseña y alerta si el admin no puede entrar o fallan backups**: el postmortem marca el segundo como pendiente (`POSTMORTEM_login_admin_20260730.md` §6).
- **Turnos 2-5 sin vigencia histórica** (handoff §10).
- **Backup**: el script sobrescribe una única copia; `backup.sh` apunta al compose de desarrollo y a `~/backups_redihos` (ruta fija a propósito, `backup.sh`); sin retención. La alternativa con 30 días está solo descrita en `MIGRACION_UBUNTU.md` §17.
- **Dockerfile del backend** instala dos veces algunos paquetes (`pip install -r requirements.txt` y luego una segunda línea con fastapi, uvicorn, etc.) (`backend.Dockerfile`).
- **Dependencias sin fijar** en `requirements.txt` (salvo cuatro con cota mínima).
- **Montaje de la CA interna solo en el servidor**: el `docker-compose.prod.yml` del repo no incluye el montaje de `/home/sistemas/pki` que sí tiene el del servidor; se pierde si se copia el del repo. Conviene versionarlo en el repo (decisión pendiente). `MIGRACION_UBUNTU.md` §19 sigue describiendo la CA interna como "preparada" sin activar, lo que está desactualizado respecto de la memoria `pki-interna-redihos`.
- **`MIGRACION_UBUNTU.md` desactualizada** en puertos/HTTP y con la versión `v1.5-ui-historico` en la cabecera.
- **Conteo de tests desalineado en el README**: afirma 56 en total, pero sus cifras por archivo (11, 12, 14, 17) suman 54. `pytest --collect-only -q tests` recoge 56 reales: `test_api_endpoints.py` 17, `test_auth.py` 11, `test_extractor.py` 13, `test_report_service.py` 15. Los números por archivo del README para extractor (12) y reportes (14) están desactualizados.
- **Panel local en `localhost:3000`**: el compose de desarrollo no publica el 443 al que redirige `nginx.conf`; el README §9.2 lo da por funcional (ver sección 6.2, paso 7).
- **Evolución planificada**: plataforma multi-biométrico en `docs/superpowers/` y en el proyecto hermano (decisiones pendientes del plan: nombre y visibilidad del repo, alojamiento de la nube, modelo de cobro, fecha del préstamo de equipos).
- `restaurar.bat` hace `git reset --hard v0.0` sin confirmación previa; es destructivo y está pensado para el checkpoint inicial.
- No se encontraron marcas `TODO`/`FIXME`/`HACK` en el código de aplicación (excluidos `.venv`, `legacy`, `test_evidencia`); las coincidencias de "temporal" son la contraseña temporal del reseteo.

## Preguntas abiertas

- ¿Se versiona en el repo el montaje de `/home/sistemas/pki` del `docker-compose.prod.yml` del servidor? Hoy el compose del servidor y el del repo divergen y no se verificó el del servidor al redactar (la fuente es la memoria `pki-interna-redihos`).
- ¿Se quiere una forma de desactivar el scheduler en desarrollo (variable de entorno o flag)? Hoy `no documentado`: no existe en el código.
- ¿Desde qué rama se despliega a producción? La rama principal es `main`, pero producción no es un clon de git y no consta el origen de lo copiado. ¿Sigue haciendo falta la rama local `backup-pre-rewrite`?
- ¿Hay un procedimiento acordado para portar a `sistema_de_control_de_asistencia/` los cambios que se hagan aquí? ¿Cuándo, si alguna vez, sustituirá el hermano a este en producción?
- ¿Se quiere corregir el compose de desarrollo para publicar el 443 (o un `nginx` de desarrollo sin redirección)? La opción del `docker-compose.override.yml` está sin probar en ejecución.
- ¿Producción tiene `BACKFILL_TIMEOUT_SEC` definido en su `.env`? El código usa 600 por defecto; README y `.env.example` hablan de 3600 y no se ha visto el `.env` de producción.
- ¿Sigue activa en el servidor la copia de seguridad (`cron` de las 2:00 AM) y dónde caen los respaldos hoy?
- Modelo y firmware del biométrico, versiones exactas de Docker/Compose en el servidor, y versiones realmente instaladas de las dependencias de `requirements.txt` (no están fijadas).
- Proveedor SMTP real en producción y si ya se probó un envío de correo real.
- Si `ADMIN_PASSWORD` y las demás credenciales de producción ya se rotaron (el README lo lista como pendiente; el handoff Fase 10 dice que `ADMIN_PASSWORD` real ya se cambió).
- Librerías de frontend cargadas por CDN (p. ej. Tailwind) y sus versiones: no verificado.
