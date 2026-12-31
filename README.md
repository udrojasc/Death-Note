# Control de Seguimiento — Preventiva

Aplicativo web para registrar, revisar y reportar compromisos de mejora de asesores.

## Estado actual

La rama `feature/seguimiento-preventiva` contiene:
- Selección de supervisor.
- Registro de alertas y programación de la próxima revisión.
- Bandejas de pendientes vencidos y próximos.
- Evaluación Mejoró / No Mejoró con anotación y medida disciplinaria.
- Reporte mensual por asesor y exportación XLSX.
- API preparada para leer la hoja DOTA de SharePoint y almacenar seguimientos con Netlify Blobs.

**La aplicación sigue en modo demostración por defecto.** Usa asesores ficticios y guarda registros en el navegador. No lee aún el Excel real y no se ha habilitado el API de producción.

## Ejecución y publicación

- Para una prueba rápida, abre `index.html` en el navegador: seguirá usando datos ficticios.
- Para alojar la web con sus funciones de servidor, conecta este repositorio/esta rama a Netlify y despliega desde la raíz. La configuración está en `netlify.toml`.
- SheetJS 0.20.3 se carga desde su CDN oficial para la exportación XLSX.

## Conexión SharePoint y almacenamiento compartido

La función `netlify/functions/api.mjs` implementa:
- `GET /api/advisors`: descarga el libro Excel desde SharePoint, abre la hoja `DOTA` y devuelve los asesores.
- `GET /api/followups`: lee los seguimientos guardados.
- `POST /api/followups`: valida y registra un seguimiento.
- `PATCH /api/followups/{id}`: guarda la evaluación y medida de una revisión.

Los seguimientos se guardan en el almacén persistente de Netlify Blobs, compartido entre despliegues del mismo sitio. Es una solución inicial para este volumen; si luego requerimos relaciones complejas o consultas avanzadas, convendrá migrar a una base de datos relacional.

### Variables de entorno de Netlify

1. `SHAREPOINT_DOTA_DOWNLOAD_URL`: enlace de descarga del libro Excel. La función añade `download=1` al enlace compartido. Si SharePoint responde con una página del visor en vez de un archivo XLSX, se deberá configurar aquí el enlace directo de descarga.
2. `APP_ALLOWED_ORIGIN`: origen exacto de la web desplegada, por ejemplo `https://nombre-del-sitio.netlify.app`.
3. `ENABLE_APP_API`: debe permanecer desactivada hasta que se proteja el sitio y sus funciones para el equipo. Solo entonces poner el valor `true`.

La función devuelve HTTP 503 mientras `ENABLE_APP_API` no sea `true`. El control de origen/CORS no es autenticación.

Después de desplegar y proteger el sitio, editar `config.js` para establecer `demoMode: false`. `apiBaseUrl` puede permanecer vacío porque las rutas `/api/*` se sirven en el mismo dominio.

## Estructura observada en DOTA

La hoja usa estos campos:

- A: `USUARIO`
- B: `Apellidos y Nombres`
- C: `Estado`
- D: `Supervisor`
- J: `Nueva Base` — fuente oficial para el filtro por base.
- K: `Base` — no se usa para el filtro.

Los datos comienzan debajo de los encabezados de la hoja. El backend localiza la fila de encabezados buscando `USUARIO` y `Apellidos y Nombres`. Solo devuelve campos identificativos y excluye datos salariales.

## Seguridad

El selector de supervisor es identificación operativa, no autenticación. La app puede contener notas laborales y medidas disciplinarias. No habilites `ENABLE_APP_API` ni cargues datos reales en un despliegue público sin una capa de acceso apropiada para el equipo. No guardes tokens ni credenciales de Microsoft en este repositorio o en el frontend.

## Categorías y medidas

Categorías: Retención, Contacto efectivo, Adherencia, Ventas, APEX, Penalidades, Faltas y Tardanzas, Calidad y TNPS.

Medidas: Llamado de Atención, Suspensión y Baja.
