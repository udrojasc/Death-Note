# Contrato de API

Todas las rutas son same-origin bajo `/api`. Las operaciones compartidas se retransmiten a Apps Script mediante `GOOGLE_APPS_SCRIPT_URL`.

- `GET /api/dota` — devuelve asesores de la pestaña DOTACION.
- `GET /api/advisors` — alias de lectura de DOTA.
- `GET /api/health` — comprueba la conexión con Apps Script.
- `GET /api/followups` — lista seguimientos compartidos.
- `POST /api/followups` — crea un seguimiento.
- `PATCH /api/followups/:id` — registra resultado y revisión.
- `GET /api/quality-alerts?supervisor=:name` — lista alertas del supervisor.
- `POST /api/quality-alerts/:id/commitment` — atiende una alerta y crea su compromiso.

Apps Script valida los campos y persiste los datos en las pestañas compartidas. El monitor de auditorías se ejecuta mediante un activador de tiempo independiente de la actividad de la interfaz.
