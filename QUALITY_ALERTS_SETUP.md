# Activar alertas automáticas de calidad

La integración queda protegida por variables de entorno. No cambies `config.js` a modo real ni promociones el despliegue hasta terminar esta configuración.

## Variables de entorno de Vercel

Configura en el proyecto de Vercel, para Production y Preview según corresponda:

- `ENABLE_APP_API=true`
- `APP_ALLOWED_ORIGIN=https://death-note-1qxd.vercel.app` (usa el dominio real exacto)
- `APP_SESSION_SECRET`: valor aleatorio de al menos 32 caracteres.
- `SUPERVISOR_PASSWORDS_JSON`: JSON generado en el paso siguiente.
- `CRON_SECRET`: valor aleatorio de al menos 24 caracteres.
- `QUALITY_MONITOR_ENABLED=true`
- `QUALITY_WORKBOOK_DOWNLOAD_URL`: enlace público del Excel con `download=1` añadido como parámetro.
- `QUALITY_SCAN_MAX_ROWS=5000` (opcional; se admite de 100 a 20.000).

El proyecto también necesita un almacén Vercel Blob con acceso privado configurado. Las alertas, el cursor y los compromisos se guardan en Blob privado; no se publican los DNI a través de la API de dotación.

Puedes generar cada secreto desde un terminal con Node.js (ejecuta el comando dos veces para obtener valores distintos):

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Ejecuta el generador de contraseñas en un entorno Node.js local:

```bash
node scripts/generate-supervisor-passwords.mjs
```

Define una contraseña diferente de al menos 12 caracteres para cada supervisor y copia el JSON resultante a `SUPERVISOR_PASSWORDS_JSON`. El archivo no guarda las contraseñas en el repositorio; solo genera hashes scrypt con sal.

## Habilitar el modo protegido

Después de configurar las variables y de comprobar que Blob está conectado, cambia `demoMode` a `false` en `config.js`. Esto cambia el acceso de selección de supervisor sin contraseña al inicio de sesión individual.

No despliegues el modo real antes de este paso. El modo demo mantiene los compromisos solo en el navegador.

## Monitor programado

`vercel.json` configura el schedule `quality-audits` cada 15 minutos. La ruta `/api/quality-monitor` exige `Authorization: Bearer CRON_SECRET`; Vercel envía este encabezado a los trabajos programados cuando `CRON_SECRET` está configurado. La configuración usa la sintaxis beta de Vercel Schedules (`schedules` con clave nombrada y `requestMethod: GET`). En el plan Hobby, el inicio de cada ejecución puede moverse dentro de una ventana de variación de hasta 15 minutos; en Pro/Enterprise la ventana por defecto es de un minuto.

La primera ejecución solo establece la línea base con el ID de la fila superior: no convierte el histórico completo en alertas. Las siguientes ejecuciones comparan el ID más reciente con el último ID visto. Si ese cursor no aparece dentro de las primeras filas configuradas, la ejecución se detiene sin mover el cursor para evitar saltarse muestreos.

El monitor descarga el XLSX público usando `download=1` y solo procesa las primeras filas de `DATA PREVENTIVA POST`. El acceso público al libro y la hoja han sido verificados en Excel Online, pero la descarga binaria directa desde el runtime de Vercel aún debe probarse después de configurar la URL; la herramienta de extracción de esta sesión no pudo procesar el archivo completo por su tamaño. Requiere que la descarga anónima esté permitida por SharePoint. Si SharePoint entrega una página HTML en vez del XLSX, la ejecución falla sin avanzar el cursor ni marcar auditorías como procesadas.

## Campos utilizados

- A: `id`
- B: `monitor_calidad`
- E: `dni_asesor`
- J: `fecha_correcta_evaluacion`
- O: `fecha_llamada`
- Q: `sn`
- U: `numero`
- AB: `motino_no_retenido_consolidado` (el encabezado de origen parece tener una errata)
- AF: `motivo_no_retenido_asesor`

El DNI de E se cruza con `N. Doc` de DOTA. El DNI queda solo en almacenamiento privado y no se envía al navegador.

## Atención

Cada alerta se asigna según el supervisor vigente de DOTA. El supervisor crea un compromiso con objetivo y fecha de revisión. El compromiso se guarda en el mismo historial de seguimiento; al cerrarlo, la alerta queda cerrada con el resultado.

Las alertas no asignables se muestran a Ulises Rojas para resolución. Las alertas de asesores que ya no estén Activo/OJT permanecen en la bandeja, pero no permiten generar un compromiso hasta resolver el caso.

La bandeja y su contador son avisos dentro de la aplicación, con actualización mientras está abierta. No se ha configurado correo ni Teams; para avisar cuando un supervisor no tiene la aplicación abierta hará falta definir el canal y sus credenciales.


## Estado comprobado de Vercel (1 de enero de 2027)

En el proyecto death-note-1qxd, la inspección no reveló valores secretos y confirmó que aún no están creadas las variables de entorno de esta integración ni existe un Blob Store conectado. Por tanto, la bandeja se puede probar en Preview en modo demostración, pero la persistencia compartida, el login real y el monitor programado no están activos. No promociones este cambio a producción hasta conectar Blob, configurar todas las variables requeridas, crear las credenciales individuales y comprobar la primera ejecución de baseline y la primera ejecución incremental.
