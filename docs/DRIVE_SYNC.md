# Sincronización con una carpeta de Google Drive

HipertroFit puede mantener varios dispositivos (p. ej. móvil y tablet) sincronizados a través de
una carpeta de tu Google Drive, sin servidor propio:

- **Tras cada cambio** (un ajuste, una rutina editada, un registro…) sube una copia nueva a la
  carpeta unos segundos después. **Al terminar o pausar un entrenamiento** la sube al momento.
  Durante un entrenamiento en curso no sube nada: espera a la pausa o al final.
- **Al abrir la app, o al volver a ella**, mira si en la carpeta hay una copia más nueva que la
  última que vio este dispositivo y la restaura. Si este dispositivo también tenía cambios sin
  subir, fusiona ambos lados (no se pierde ninguno) y sube el resultado.
- Los archivos se llaman `00001.2026-12-17-hipertrofit.bckup.json`: un número correlativo de
  cinco cifras (el más alto es el más reciente), la fecha y la cola fija. Se pueden importar a
  mano desde *Ajustes ▸ Datos y copias ▸ Importar copia* como cualquier otra copia.
- Se guardan las últimas 100 copias numeradas; las anteriores van a la papelera de Drive
  (recuperables 30 días).

## En la app Android: conexión nativa con Google

En el APK, *Ajustes ▸ Datos y copias ▸ Conectar con Google Drive* abre el selector de cuenta y la
pantalla de permiso de Google (vía Google Play services, `GoogleDrivePlugin.java`). Después la
app habla directamente con la API de Drive (`frontend/src/lib/gdrive.js`): sin URLs ni tokens
que pegar, en cada dispositivo basta con pulsar *Conectar*.

- Permiso `drive.file`: la app **solo ve lo que ella crea**. Las copias van a la carpeta
  **HipertroFit** que la app crea en *Mi unidad* (puedes moverla o renombrarla; la encuentra
  igual). No puede leer ni escribir en carpetas creadas a mano, así que las copias antiguas se
  quedan donde están.
- Todos los dispositivos con la misma cuenta de Google ven la misma carpeta.
- Se guardan las últimas 100 copias numeradas (`DRIVE_KEEP` en `gdrive.js`); el resto, a la
  papelera de Drive.
- Sin bloqueo central: si dos dispositivos suben el mismo número a la vez, el que llegó después
  borra su copia, toma la del otro, fusiona y sube el número siguiente.

### Google Cloud (una sola vez, la hace quien publica el APK)

Google solo entrega el token a una app que reconoce por su paquete y la huella de su firma.

1. <https://console.cloud.google.com> ▸ crea un proyecto (p. ej. *HipertroFit*).
2. *APIs y servicios ▸ Biblioteca* ▸ **Google Drive API** ▸ *Habilitar*.
3. *APIs y servicios ▸ Pantalla de consentimiento de OAuth* (o *Google Auth Platform*):
   - Tipo de usuario **Externo**, nombre *HipertroFit*, tu correo de asistencia y de contacto.
   - Permisos (*Acceso a datos*): añade `.../auth/drive.file`.
   - *Público*: **Publicar la app** (estado *En producción*). Con solo `drive.file` Google no
     exige verificación; en estado *Prueba* el permiso caducaría cada 7 días.
4. *Credenciales* (o *Clientes*) ▸ **Crear cliente de OAuth** ▸ tipo **Android**:
   - Nombre del paquete: `io.github.jesuscardenas72.hipertrofit`
   - Huella SHA-1: `AB:08:2E:F1:B6:3F:1D:87:FA:65:7A:C3:8B:64:9B:76:01:02:1C:F7`
     (la clave de firma del APK, `~/.hipertrofit`; SHA-256 `9A:2A:3E…`).
   No hay que copiar ningún ID de cliente en la app.
5. Pueden pasar unos minutos hasta que Google lo aplique. Si al conectar aparece
   *DEVELOPER_ERROR 10*, el paquete o la SHA-1 no coinciden (o aún no se ha propagado).

## En la versión web: Apps Script

Un navegador (la PWA o el servidor propio) no tiene el inicio de sesión de Google del APK, así
que pasa por un puente. El script `drive-sync/Code.gs` se publica **en tu cuenta**, se ejecuta como tú y solo toca la
carpeta que le indiques. La app solo guarda su dirección y un token secreto (por dispositivo,
nunca dentro de las copias).

### Configuración del Apps Script (una vez)

1. Abre <https://script.google.com> ▸ **Nuevo proyecto**. Ponle un nombre (p. ej. *HipertroFit
   Drive Sync*).
2. Borra el contenido de `Código.gs` y pega el de [`drive-sync/Code.gs`](../drive-sync/Code.gs).
3. En `FOLDER_ID` pon el id de tu carpeta: lo que va detrás de `/folders/` en su dirección de
   Drive. Guarda (Ctrl+S).
4. Elige la función **`setup`** en la barra superior y pulsa **Ejecutar**. Google pedirá permiso
   para acceder a Drive: acéptalo (como el script es tuyo y no está verificado, verás *"Google no
   ha verificado esta aplicación"* ▸ *Configuración avanzada* ▸ *Ir a … (no seguro)*).
   En **Registro de ejecución** aparecerá `TOKEN: …`: cópialo.
5. **Implementar ▸ Nueva implementación** ▸ tipo **Aplicación web**:
   - *Ejecutar como*: **Yo**
   - *Quién tiene acceso*: **Cualquier usuario**
   
   Pulsa *Implementar* y copia la **URL de la aplicación web** (termina en `/exec`).
   *"Cualquier usuario"* es necesario para que la app llegue sin iniciar sesión en Google; sin el
   token, el script no responde nada útil.
6. En cada navegador: *Ajustes ▸ Datos y copias ▸ Configurar sincronización con Drive*, pega la URL y el
   token y pulsa **Guardar y sincronizar**.

**Orden recomendado:** primero el dispositivo con los datos más completos (crea la `00001`),
después el otro. Si el segundo también tiene datos, la primera sincronización los fusiona con
los de la carpeta en lugar de sobrescribirlos.

Con la sincronización de Drive activa, la antigua *Copia automática al modificar* (carpeta
local + app de sincronización) se oculta: no la necesitas, y si una app como Autosync sigue
reflejando una carpeta en la misma carpeta de Drive, desactívala para no mezclar copias.

### Si cambias el script

Tras editar `Code.gs`: **Implementar ▸ Gestionar implementaciones ▸ editar ▸ Versión: nueva**.
Así se mantiene la misma URL. Si vuelves a ejecutar `setup`, se genera un token nuevo y tendrás
que pegarlo en cada dispositivo.

## Notas

- La numeración la asigna el script con un bloqueo, así que dos dispositivos que guardan a la
  vez nunca reciben el mismo número. Si otro dispositivo guardó antes, el script rechaza la
  subida, la app toma esa copia, fusiona y vuelve a subir.
- Un entrenamiento en curso nunca viaja ni se sobrescribe: la copia de la carpeta se aplica
  cuando lo pausas o lo terminas. Un entrenamiento **pausado** sí viaja, así que puedes pausarlo
  en el móvil y retomarlo en la tablet.
- El patrón del nombre está en tres sitios: `frontend/src/lib/backup-name.js`,
  `drive-sync/Code.gs` y `BackupFolderPlugin.java`. Hay que mantenerlos iguales.
