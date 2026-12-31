# Despliegue de prueba y puesta en marcha

## 1. Sitio de demostración

1. En Netlify, importar el repositorio `udrojasc/Death-Note`.
2. Elegir la rama `feature/seguimiento-preventiva`.
3. Publicar desde la raíz del repositorio; `netlify.toml` configura el directorio y las funciones.
4. Mantener `config.js` con `demoMode: true`. La página mostrará asesores ficticios y los registros quedarán solamente en el navegador.

La cuenta de Netlify debe estar conectada al repositorio. Esta rama no debe convertirse en la rama de producción de un sitio existente sin revisar primero el sitio actual.

## 2. Configurar lectura de DOTA

En las variables de entorno del proyecto Netlify:

- `SHAREPOINT_DOTA_DOWNLOAD_URL`: enlace HTTPS que realmente descargue el libro XLSX.
- `APP_ALLOWED_ORIGIN`: origen exacto de la URL de la aplicación.

El backend agrega `download=1` al enlace suministrado y verifica que la respuesta sea un archivo XLSX. Si SharePoint entrega HTML del visor, no se procesan los datos: habrá que sustituir el valor por el enlace de descarga directa. No se guarda el vínculo en el código fuente.

La función lee la hoja DOTA y mapea la columna J (`Nueva Base`) a la propiedad `base` que consume el frontend.

## 3. Proteger antes de habilitar datos reales

El repositorio es público y la pantalla de selección de supervisor no verifica identidad. Los seguimientos pueden incluir anotaciones y medidas disciplinarias. Antes de habilitar el API, configura una capa de acceso para el sitio completo y sus funciones, adecuada para el equipo y autorizada por la organización.

Después de confirmar que la protección también cubre `/api/*`, establece `ENABLE_APP_API=true`. CORS ayuda a limitar llamadas desde navegadores de otros orígenes, pero no sustituye la autenticación.

Para cumplir el requisito de no pedir una contraseña distinta al seleccionar al supervisor, la alternativa adecuada es proteger el acceso externo mediante identidad corporativa/SSO, manteniendo el selector interno solo como identificación operativa. No habilites el API público con la única protección del selector.

## 4. Activar el frontend conectado

Solo después de proteger el sitio y configurar las variables del servidor:
1. Cambia `demoMode` a `false` en `config.js`.
2. Deja `apiBaseUrl` vacío para utilizar las rutas del mismo dominio.
3. Despliega de nuevo y valida primero con registros de prueba autorizados.

## 5. Persistencia

El API guarda cada seguimiento como un elemento independiente de Netlify Blobs. No modifica el Excel de dotación; DOTA sigue siendo una fuente de lectura. Los seguimientos permanecen en el almacenamiento de Netlify cuando se publica una nueva versión.
