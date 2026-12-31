# Contrato de integración del backend

El backend de esta rama está implementado en `netlify/functions/api.mjs`. Utiliza Netlify Functions para exponer la API y Netlify Blobs para persistir seguimientos entre sesiones y despliegues.

## Fuente de asesores

- Libro: `DOTACION PREVENTIVA POSTPAGO.xlsx`
- Hoja: `DOTA`
- Identificador: `USUARIO`
- Nombre: `Apellidos y Nombres`
- Estado: `Estado`
- Supervisor: `Supervisor`
- Base oficial confirmada: `Nueva Base`, columna J.
- La columna K (`Base`) no se utiliza para el filtro de la aplicación.

La función descarga el XLSX mediante `SHAREPOINT_DOTA_DOWNLOAD_URL`, encuentra la fila de encabezados y parsea la hoja DOTA. Devuelve estos campos: `id`, `usuario`, `nombre`, `estado`, `supervisor`, `nuevaBase` y `base` (mapeada desde la columna J).

Si el enlace compartido devuelve una página web de Office en lugar del archivo ZIP/XLSX, la API informa que se requiere un enlace directo de descarga.

## Endpoints

### GET /api/advisors

Respuesta: `{ "advisors": [...] }`. Los asesores cesados se conservan en la lista para reportes históricos; el frontend excluye cesados de nuevos registros.

### GET /api/followups

Respuesta: `{ "followups": [...] }`. Cada registro incluye identificador, asesor, supervisor que registra, categoría, objetivo, fechas, resultado, anotación y medida disciplinaria.

### POST /api/followups

Valida supervisor, asesor activo en DOTA, categoría, objetivo y fecha futura de revisión. El backend genera el identificador y las marcas de tiempo de registro. El supervisor asignado y nombre del asesor se toman de la dotación, no del cuerpo del cliente.

### PATCH /api/followups/{id}

Registra resultado, anotación, supervisor que revisa y medida disciplinaria. Cuando el resultado es `No Mejoró`, exige Llamado de Atención, Suspensión o Baja. Un registro que ya tiene resultado no puede cerrarse otra vez.

## Persistencia

Los registros se guardan individualmente en Netlify Blobs con claves `record:{id}`. No se eliminan al completar una revisión.

## Variables de entorno

- `SHAREPOINT_DOTA_DOWNLOAD_URL`: enlace de descarga del XLSX.
- `APP_ALLOWED_ORIGIN`: origen web autorizado por CORS.
- `ENABLE_APP_API`: permanecer desactivado hasta proteger el sitio y sus funciones.

CORS restringe navegadores de otros orígenes, pero no autentica clientes. El selector de supervisor no verifica identidad. Por tanto, el API no debe habilitarse para datos laborales reales en una URL pública sin protección de acceso externa.

## Acceso a Microsoft

No hay tokens de Microsoft ni client secrets en el repositorio. El enlace actual debe permitir descarga anónima desde el servidor para la primera prueba. Si el entorno corporativo deja de permitir esa descarga, se deberá configurar un mecanismo de acceso aprobado por la organización (por ejemplo, Microsoft Graph con identidad de servidor) y guardar sus credenciales como secretos del proveedor, nunca en JavaScript público.
