# Despliegue de prueba y puesta en marcha en Vercel

## 1. Vista previa segura

1. Inicia sesión en Vercel y conecta tu cuenta de GitHub.
2. Importa el repositorio `udrojasc/Death-Note`.
3. Elige `feature/seguimiento-preventiva` para el primer preview deployment.
4. Configura Framework Preset = Other, Root Directory = `./`, sin build command y output directory vacío.
5. Deja `config.js` en `demoMode: true`. La página usa solo asesores ficticios y localStorage.

No es necesario cambiar el sitio que ya está publicado en GitHub Pages. Vercel crea una URL de preview distinta para la rama.

## 2. Conectar Vercel Blob privado

1. En el proyecto de Vercel, abre Storage.
2. Crea un Blob Store y elige acceso **Private**.
3. Conecta el store al proyecto en los entornos Preview y Production.
4. Vercel administrará las variables OIDC requeridas por el SDK.

El API guarda cada seguimiento en un objeto privado independiente. Vercel Blob soporta almacenamiento privado y funciones de lectura/escritura desde servidor.

## 3. Variables del proyecto

Configura:
- `SHAREPOINT_DOTA_DOWNLOAD_URL`: enlace de descarga directa del XLSX de SharePoint.
- `APP_ALLOWED_ORIGIN`: origen exacto de la URL de preview (y el de producción si difiere).
- `ENABLE_APP_API=false`: mantener desactivado hasta definir el acceso autorizado.

No agregues `BLOB_READ_WRITE_TOKEN` manualmente si el proyecto usa OIDC con el Blob Store conectado. No compartas tokens por el chat.

La función agrega `download=1` al enlace de SharePoint y verifica que reciba un XLSX real. Si el enlace solo abre el visor HTML, habrá que usar la URL directa de descarga o una integración autorizada de Microsoft Graph.

## 4. Protección antes de activar datos laborales

El selector de supervisor no valida identidad. Antes de habilitar el API se debe proteger el sitio completo y sus rutas `/api/*` con identidad/autorización adecuada para el equipo (idealmente identidad corporativa aprobada). CORS solo restringe navegadores de otros orígenes, no bloquea llamadas directas.

Mantener el API apagado hasta completar esta protección. Una vez protegidos sitio y funciones, activar `ENABLE_APP_API=true` y cambiar `demoMode` a `false` en `config.js`.

## 5. Validación de DOTA

La fuente oficial de base es `Nueva Base`, columna J. La columna K (`Base`) no se utiliza para el filtro. El API excluye asesores cesados de registros nuevos, pero conserva su ficha para reportes históricos.

La API nunca devuelve las columnas salariales de DOTA.
