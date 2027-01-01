# Instalación de Death Note en Apps Script

Esta integración usa Google Sheets como almacenamiento compartido. No usa Vercel Blob, contraseñas ni sesiones.

## 1. Archivos que deben existir en el proyecto Apps Script

En el proyecto **Macros grabadas (Validación Upgrades BO)**, agrega o reemplaza estos cuatro archivos con el contenido de esta rama:

- `DN_Config.gs`
- `DN_Storage.gs`
- `DN_Monitor.gs`
- `DN_Api.gs`

No pegues el antiguo archivo monolítico `DEATH_NOTE_API.gs`. Si todavía existe en el editor y está truncado, elimínalo. No modifiques las demás funciones del proyecto.

## 2. Enrutar las peticiones sin romper API_PLANTILLAS

El proyecto ya tiene funciones `doGet(e)` y `doPost(e)` para PLANTILLAS. Conserva su lógica actual. Solo agrega estas condiciones al inicio de cada función.

Al inicio de `doGet(e)`:

```javascript
if (e && e.parameter && e.parameter.app === "death-note") {
  return deathNoteDoGet_(e.parameter);
}
```

Al inicio de `doPost(e)`:

```javascript
if (e && e.parameter && e.parameter.app === "death-note") {
  const body = JSON.parse((e.postData && e.postData.contents) || "{}");
  return deathNoteDoPost_(body);
}
```

La ruta normal de PLANTILLAS debe continuar ejecutándose para cualquier otra petición.

## 3. Permisos del proyecto

En Configuración del proyecto, activa la visualización del manifiesto `appsscript.json`. Asegura que el manifiesto incluya estos ámbitos OAuth (conserva cualquier otro ámbito que ya necesite PLANTILLAS):

- `https://www.googleapis.com/auth/spreadsheets`
- `https://www.googleapis.com/auth/drive.file`
- `https://www.googleapis.com/auth/script.external_request`
- `https://www.googleapis.com/auth/script.scriptapp`

Tienes un ejemplo en [appsscript.json.example](appsscript.json.example). Combina esos ámbitos con los que ya utilice PLANTILLAS; no reemplaces a ciegas el manifiesto existente. Runtime: V8. Zona horaria: America/Lima.

La función de descarga convierte temporalmente el XLSX de SharePoint a Google Sheets usando Drive API y luego elimina el archivo temporal.

## 4. Prueba de origen y línea base

1. Guarda todos los archivos.
2. Ejecuta manualmente `dnTestQualitySource` y acepta los permisos solicitados.
3. Comprueba en el registro que devuelve `ok: true`, el nombre correcto de la pestaña y los encabezados esperados.
4. Ejecuta manualmente `monitorCalidadDN` una sola vez. La primera ejecución crea la línea base y **no importa el histórico**.
5. Solo después de confirmar la línea base, ejecuta `dnInstallQualityTrigger` una vez. Instala el activador de cinco minutos.

Si la descarga o validación falla, no instales el activador ni avances el cursor.

## 5. Publicación de la API

Crea una implementación de tipo **Aplicación web**:

- Ejecutar como: tu cuenta.
- Quién tiene acceso: cualquier persona.

Copia la URL terminada en `/exec`. No compartas la URL de edición del proyecto.

En Vercel, agrega la variable de entorno:

- Nombre: `GOOGLE_APPS_SCRIPT_URL`
- Valor: la URL de implementación `/exec`.

Aplícala al entorno **Preview** de la rama de trabajo y vuelve a desplegar la vista previa.

## 6. Pruebas funcionales

Desde la URL Preview:

- `/api/dota`: debe devolver asesores desde la pestaña DOTACION.
- `/api/followups`: debe devolver seguimientos desde SEGUIMIENTOS_DN.
- Seleccionar cada supervisor debe cargar sus alertas asignadas.
- Crear un seguimiento debe añadir una fila en SEGUIMIENTOS_DN.
- Atender una alerta debe crear el compromiso y cambiar su estado a committed.

La detección de auditorías es independiente de que haya supervisores conectados: la ejecuta el activador de Apps Script cada cinco minutos.
