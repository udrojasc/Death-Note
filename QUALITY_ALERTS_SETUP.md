# Configuración de alertas de calidad

La arquitectura actual utiliza Google Sheets y Google Apps Script. Ya no utiliza Vercel Blob, contraseñas de supervisores ni cron de Vercel.

Sigue la guía vigente: [apps-script/INSTALACION.md](apps-script/INSTALACION.md).

Resumen:
1. Copia los módulos `DN_Config.gs`, `DN_Storage.gs`, `DN_Monitor.gs` y `DN_Api.gs` al proyecto Apps Script existente.
2. Agrega el enrutamiento `app=death-note` al inicio de los `doGet(e)` y `doPost(e)` actuales, conservando intacta la API de PLANTILLAS.
3. Autoriza los ámbitos de Sheets, Drive, UrlFetch y triggers.
4. Ejecuta `dnTestQualitySource`; después ejecuta `monitorCalidadDN` una vez para fijar la línea base.
5. Ejecuta `dnInstallQualityTrigger` para instalar el monitor cada cinco minutos.
6. Despliega Apps Script como aplicación web y configura `GOOGLE_APPS_SCRIPT_URL` en el entorno Preview de Vercel.

La primera ejecución del monitor no importa el histórico. Si la descarga o la validación del libro falla, no avances ni restablezcas el cursor.
