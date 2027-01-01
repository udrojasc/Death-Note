# Conexión automática de DOTA

## Fuente pública

El libro **DOTACION PREVENTIVA POSTPAGO** se consulta mediante el enlace público de SharePoint, sin iniciar sesión y sin credenciales de Microsoft.

La descarga directa se realiza añadiendo `download=1` al enlace compartido. Se comprobó que SharePoint entrega un archivo Excel descargable de forma anónima.

## Datos que se leen

El servidor descarga el libro y lee la pestaña `DOTA`. Solo devuelve:

- `USUARIO`
- `Apellidos y Nombres`
- `Estado`
- `Supervisor`
- `Nueva Base`

No devuelve ni utiliza las columnas `Boleta` ni `Base`. La columna de base del aplicativo corresponde a `Nueva Base`.

## Actualización

- Al abrir el aplicativo se descarga la versión actual del libro.
- Mientras el panel permanece abierto, vuelve a consultar DOTA cada cinco minutos.
- Al regresar a la pestaña después de un periodo inactivo, comprueba si corresponde sincronizar.
- El botón **Actualizar DOTA** fuerza una consulta inmediata.
- El servidor conserva una caché corta de 90 segundos para evitar descargas simultáneas innecesarias.

## Arquitectura y límites actuales

- `GET /api/dota` expone únicamente los campos de dotación que ya son visibles mediante el enlace público.
- Los endpoints de compromisos siguen protegidos por la compuerta de API existente.
- El modo de demostración continúa activo para los compromisos: se guardan localmente en el navegador y no se comparten entre supervisores.
- No se habilitó la API de compromisos ni se añadió autenticación ficticia. Antes de pasar los compromisos a almacenamiento compartido, hay que implementar autenticación real de supervisores y autorización por rol.

## Diagnóstico

Si falla la sincronización, revisar que el enlace público siga vigente y permita descargar el archivo de forma anónima. El servidor valida que la respuesta sea un XLSX (firma ZIP) y que exista la hoja `DOTA` con las columnas requeridas.
