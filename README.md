# Control de Seguimiento — Preventiva

Aplicativo web para registrar, revisar y reportar compromisos de mejora de asesores.

## Estado actual

La rama `feature/seguimiento-preventiva` contiene:
- Selección de supervisor.
- Registro de alertas y programación de la próxima revisión.
- Bandejas de pendientes vencidos y próximos.
- Evaluación Mejoró / No Mejoró con anotación y medida disciplinaria.
- Reporte mensual por asesor y exportación XLSX.
- API de Vercel preparada para leer DOTA desde SharePoint y persistir seguimientos en Vercel Blob privado.

**La aplicación sigue en modo demostración por defecto.** Usa asesores ficticios y guarda registros en el navegador. No lee aún el Excel real y no comparte registros entre supervisores ni dispositivos hasta configurar y proteger el despliegue.

## Despliegue en Vercel

1. Conectar el repositorio `udrojasc/Death-Note` a Vercel.
2. Importar la rama `feature/seguimiento-preventiva` como preview deployment. No cambiar el sitio existente de GitHub Pages.
3. Framework preset: Other. Root directory: `./`. No se necesita build command.
4. Vercel detecta las funciones de `api/` y el Node.js runtime.
5. Mantener `demoMode: true` para la primera vista previa.

Vercel genera preview deployments al recibir cambios en ramas conectadas. Ver la documentación de Git integration: https://vercel.com/docs/git

## API y almacenamiento

- `GET /api/advisors`: descarga el libro Excel desde SharePoint, abre la hoja `DOTA` y devuelve asesores.
- `GET /api/followups`: lee los seguimientos desde Vercel Blob privado.
- `POST /api/followups`: valida y registra un seguimiento.
- `PATCH /api/followups/{id}`: guarda el resultado y la medida de una revisión.

La API utiliza `@vercel/blob` con acceso privado. Al conectar un Blob Store privado al proyecto, Vercel proporciona el identificador y los tokens OIDC administrados; no deben copiarse al código fuente. Requiere conectar el Blob Store al proyecto desde la pestaña Storage de Vercel.

## Variables de entorno

Configurar en Vercel:
- `SHAREPOINT_DOTA_DOWNLOAD_URL`: URL HTTPS que descargue el XLSX. El backend añade `download=1`; si SharePoint devuelve HTML del visor, se requiere un vínculo de descarga directa.
- `APP_ALLOWED_ORIGIN`: origen exacto del sitio, por ejemplo `https://nombre.vercel.app`.
- `ENABLE_APP_API`: dejar `false` hasta proteger el sitio y las rutas API.

`BLOB_STORE_ID` y `VERCEL_OIDC_TOKEN` son administrados por Vercel al conectar Blob Storage. Consulte: https://vercel.com/docs/vercel-blob/using-blob-sdk

## Excel Online / SharePoint

Libro: `DOTACION PREVENTIVA POSTPAGO.xlsx`  
Hoja: `DOTA`

- A: `USUARIO`
- B: `Apellidos y Nombres`
- C: `Estado`
- D: `Supervisor`
- J: `Nueva Base` — fuente oficial para el filtro.
- K: `Base` — no se utiliza para el filtro.

El backend localiza encabezados por nombre, no por una fila fija. Solo devuelve campos de identificación; no devuelve datos salariales.

## Seguridad antes del uso real

La selección de supervisor sin contraseña identifica al operador, pero no autentica su identidad. Los seguimientos pueden contener anotaciones laborales y medidas disciplinarias. No habilites `ENABLE_APP_API` con datos reales hasta proteger el sitio y sus funciones con una capa de acceso apropiada (por ejemplo, identidad corporativa aprobada). CORS no es autenticación. No guardes tokens ni credenciales de Microsoft en el frontend o en este repositorio.

## Categorías y medidas

Categorías: Retención, Contacto efectivo, Adherencia, Ventas, APEX, Penalidades, Faltas y Tardanzas, Calidad y TNPS.

Medidas: Llamado de Atención, Suspensión y Baja.
