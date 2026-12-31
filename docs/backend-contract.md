# Contrato de integración del backend — Vercel

El backend está implementado en `api/` y `lib/server.mjs`. Usa Vercel Functions y Vercel Blob privado.

## Fuente de asesores

- Libro: `DOTACION PREVENTIVA POSTPAGO.xlsx`
- Hoja: `DOTA`
- Identificador: `USUARIO`
- Nombre: `Apellidos y Nombres`
- Estado: `Estado`
- Supervisor: `Supervisor`
- Base oficial confirmada: `Nueva Base`, columna J.
- La columna K (`Base`) no se utiliza como filtro.

El backend localiza los encabezados en la hoja y descarga el archivo desde `SHAREPOINT_DOTA_DOWNLOAD_URL`. Devuelve campos `id`, `usuario`, `nombre`, `estado`, `supervisor`, `nuevaBase` y `base` (mapeada desde J).

## Endpoints

- `GET /api/advisors`: devuelve `{ advisors: [...] }`.
- `GET /api/followups`: devuelve `{ followups: [...] }`.
- `POST /api/followups`: valida supervisor, asesor activo en DOTA, categoría, objetivo y fecha futura de revisión; el servidor genera el ID y la fecha de registro.
- `PATCH /api/followups/{id}`: valida resultado, anotación, supervisor que revisa y medida. Para `No Mejoró`, exige Llamado de Atención, Suspensión o Baja. No permite cerrar dos veces una misma alerta.

## Persistencia

Cada seguimiento se almacena como JSON en un objeto privado `followups/{id}.json` de Vercel Blob. Se utiliza el SDK oficial `@vercel/blob`, con acceso `private`; las lecturas y escrituras se hacen desde las funciones de servidor, no desde el navegador.

## Variables de entorno

- `SHAREPOINT_DOTA_DOWNLOAD_URL`
- `APP_ALLOWED_ORIGIN`
- `ENABLE_APP_API` (dejar false hasta proteger el sitio)
- `BLOB_STORE_ID` y `VERCEL_OIDC_TOKEN` son gestionados por Vercel al conectar el Blob Store privado.

## Acceso

El selector de supervisor es una identificación operativa, no autenticación. CORS no autentica clientes. No activar el API con información laboral real hasta proteger tanto la web como los endpoints con un mecanismo de acceso aprobado por la organización. No guardar credenciales en el repositorio.
