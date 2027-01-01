# Conexión automática de DOTA

## Acceso observado

El libro **DOTACION PREVENTIVA POSTPAGO** se abre en Excel para la web sin iniciar sesión mediante el enlace compartido. Sin embargo, el enlace actual es un enlace de visualización/Excel Web App, no un enlace de descarga anónima del archivo original.

La ruta de descarga probada desde el servidor con `download=1` devuelve HTTP 403. Por tanto, poder visualizar la hoja públicamente no significa que un proceso externo pueda descargar el XLSX.

## Datos previstos

Cuando exista una URL de descarga anónima válida, el servidor leerá la pestaña `DOTA` y devolverá únicamente:

- `USUARIO`
- `Apellidos y Nombres`
- `Estado`
- `Supervisor`
- `Nueva Base`

No devolverá ni utilizará las columnas `Boleta` ni `Base`. La columna de base del aplicativo corresponde a `Nueva Base`.

## Código preparado

- `GET /api/dota` es un endpoint de solo lectura para el padrón.
- El navegador consulta al entrar, cada cinco minutos y al volver a una pestaña inactiva.
- El botón **Actualizar DOTA** fuerza una consulta.
- El servidor valida que la respuesta sea un XLSX antes de leerlo.
- Si la descarga pública falla, el panel conserva el modo de demostración para no quedar bloqueado.

## Bloqueo pendiente

Los registros actuales de Vercel confirman que la descarga del enlace compartido recibe HTTP 403. El enlace permite abrir la hoja en el navegador, pero no permite que Vercel descargue el archivo original de forma anónima.

Para completar la sincronización automática hace falta que el propietario comparta una **URL de descarga directa anónima** (con permiso para descargar el archivo original), no solo un enlace que permita visualizarlo en Excel Web App. No hace falta que el usuario de Death Note tenga acceso a la cuenta propietaria ni que se cree una aplicación de Microsoft si el propietario puede generar ese enlace de descarga directa.

La otra vía técnica es Microsoft Graph con una identidad autorizada, pero no se considera disponible en este proyecto.

## Estado de los compromisos

El modo de demostración continúa activo para los compromisos: se guardan localmente en el navegador y no se comparten entre supervisores. No se habilitó la API de compromisos ni se añadió autenticación ficticia. Antes de pasar los compromisos a almacenamiento compartido, hay que implementar autenticación real de supervisores y autorización por rol.
