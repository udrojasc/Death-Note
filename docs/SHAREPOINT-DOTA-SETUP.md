# Conexión automática de DOTA

## Qué hace el código

- Consulta el libro **DOTACION PREVENTIVA POSTPAGO** mediante Microsoft Graph.
- Busca la pestaña `DOTA` y detecta sus encabezados en las primeras 15 filas.
- Solo extrae `USUARIO`, `Apellidos y Nombres`, `Estado`, `Supervisor` y `Nueva Base`.
- No lee ni devuelve las columnas `Boleta` ni `Base`.
- El panel actualiza el padrón al entrar, cada cinco minutos mientras está abierto y al volver a la pestaña después de un periodo inactivo.
- El botón **Actualizar DOTA** permite forzar una sincronización manual.

## Acceso de Microsoft requerido

El enlace compartido funciona en un navegador con sesión de Microsoft, pero esa sesión no se puede reutilizar desde una función de Vercel. El servidor necesita una identidad propia de solo lectura.

La opción prevista es una aplicación de Microsoft Entra con permiso de aplicación **Microsoft Graph → Sites.Selected**, y una concesión explícita de rol **read** solamente para el sitio personal donde está guardado el libro. El consentimiento de `Sites.Selected` por sí solo no concede acceso a ningún sitio; un administrador también debe asignar el sitio concreto.

Sitio configurado por defecto:

- Host: `partnerservicepe-my.sharepoint.com`
- Ruta: `/personal/operacion2_partnerservicepe_onmicrosoft_com`
- Archivo: `DOTACION PREVENTIVA POSTPAGO` (el código reconoce el nombre con o sin extensión Excel).

## Variables en Vercel

En el proyecto **death-note-1qxd**, crear estas variables en Production y Preview:

| Variable | Valor |
|---|---|
| `MS_TENANT_ID` | ID del tenant o dominio verificado del tenant Microsoft |
| `MS_CLIENT_ID` | Application (client) ID de la aplicación Entra |
| `MS_CLIENT_SECRET` | Valor del secreto creado en Entra; nunca el Secret ID |
| `SHAREPOINT_SITE_HOST` | `partnerservicepe-my.sharepoint.com` |
| `SHAREPOINT_SITE_PATH` | `/personal/operacion2_partnerservicepe_onmicrosoft_com` |
| `SHAREPOINT_DOTA_FILE_NAME` | `DOTACION PREVENTIVA POSTPAGO` |

No guardar el secreto en GitHub, en `config.js`, ni en el navegador. Las tres primeras variables deben ser secretos de Vercel.

## Estado de activación y seguridad

La conexión del servidor y el refresco del navegador están preparados en código, pero no se deben activar todavía:

- Mantener `config.js` en `demoMode: true` hasta implementar autenticación real de supervisores.
- Mantener `ENABLE_APP_API` distinto de `true` hasta que todos los endpoints que manejan compromisos, anotaciones y medidas disciplinarias estén protegidos por sesión autenticada.
- `APP_ALLOWED_ORIGIN` y CORS no sustituyen autenticación. No habilitar la API solo para probar la DOTA.
- Después de configurar Microsoft Graph y la autenticación de supervisores, desactivar el modo demo y comprobar los datos en producción.

## Comprobación

La primera consulta debe confirmar que Microsoft Graph encuentra el sitio y el archivo, descarga un XLSX válido y detecta la pestaña `DOTA`. Si el acceso devuelve 403, revisar el permiso `Sites.Selected` y la concesión de lectura sobre ese sitio. Si devuelve 404, revisar el host, la ruta y el nombre del libro.
