# Death Note — Seguimiento Preventiva

Aplicación web para registrar compromisos de supervisión, revisar resultados y atender alertas de auditoría de calidad.

## Arquitectura

- **Interfaz:** aplicación estática desplegada en Vercel.
- **Dotación:** lectura pública de la pestaña `DOTACION` del Google Sheet GESTIÓN BACK OFFICE - PREVENTIVA.
- **Datos compartidos:** pestañas `SEGUIMIENTOS_DN` y `ALERTAS_CALIDAD` del mismo Google Sheet.
- **API:** funciones Vercel que retransmiten las operaciones a Google Apps Script.
- **Monitor:** activador de Apps Script cada cinco minutos. La primera ejecución establece una línea base y no importa registros históricos.

No se utiliza Vercel Blob, autenticación con contraseña ni almacenamiento local para los registros compartidos.

## Configuración

En Vercel, define la variable `GOOGLE_APPS_SCRIPT_URL` con la URL pública `/exec` de la implementación de Apps Script. Configúrala primero en Preview para esta rama.

Consulta [apps-script/INSTALACION.md](apps-script/INSTALACION.md) para copiar los módulos, integrar las rutas sin afectar API_PLANTILLAS, autorizar permisos, crear la línea base y activar el monitor.

## Desarrollo

La rama de trabajo es `feature/seguimiento-preventiva`. Los cambios se prueban en Preview; no se promueven a producción ni se fusionan automáticamente.
