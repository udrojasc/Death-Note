# Control de Seguimiento — Preventiva

Aplicativo web para registrar, revisar y reportar compromisos de mejora de asesores.

## Estado actual

La rama `feature/seguimiento-preventiva` contiene la primera interfaz funcional: selección de supervisor, creación de seguimientos, separación de pendientes vencidos y próximos, evaluación del resultado, registro de medida disciplinaria e informe mensual exportable a Excel.

**Esta versión está en modo demostración.** Utiliza nombres ficticios de asesores y guarda los seguimientos en el almacenamiento local del navegador. No está conectada todavía al libro real de SharePoint y los registros no se comparten entre supervisores ni dispositivos.

## Abrir la aplicación

Abrir `index.html` en un navegador o publicarla como sitio estático. Se cargan desde CDN las fuentes tipográficas y la biblioteca SheetJS para exportar archivos XLSX.

## Conexión de datos requerida

El frontend utiliza un backend HTTPS configurado en `config.js`. Cuando el servicio esté desplegado, establecer su URL en `apiBaseUrl` y cambiar `demoMode` a `false`.

Endpoints esperados:

- `GET /api/advisors` — devuelve la dotación de la hoja DOTA.
- `GET /api/followups` — devuelve todos los seguimientos.
- `POST /api/followups` — crea un seguimiento.
- `PATCH /api/followups/{id}` — actualiza el resultado de una revisión.

Formato de asesor esperado:

    {
      "id": "identificador estable",
      "usuario": "usuario de la hoja",
      "nombre": "Apellidos y Nombres",
      "supervisor": "Supervisor asignado",
      "base": "Nueva Base",
      "estado": "Activo"
    }

Cada seguimiento utiliza un identificador estable y conserva: asesor, supervisor asignado, supervisor que registra, categoría, objetivo, fecha de registro, fecha de revisión, resultado, anotación, medida disciplinaria y fecha/autor de revisión.

## Excel Online / SharePoint

Libro: `DOTACION PREVENTIVA POSTPAGO.xlsx`  
Hoja: `DOTA`  
La inspección del libro identificó las columnas A–K; los datos empiezan en la fila 9. Campos necesarios para el aplicativo:

- A: `USUARIO`
- B: `Apellidos y Nombres`
- C: `Estado`
- D: `Supervisor`
- J: `Nueva Base`
- K: `Base`

La columna J (`Nueva Base`) es la fuente oficial para los filtros por base. El servicio debe mapear su valor al campo `base` de la respuesta del API. La columna K (`Base`) no se utiliza como filtro. El servicio solo debe exponer los campos necesarios para identificar asesores y no debe devolver datos de compensación.

## Seguridad antes del uso real

La selección de supervisor sin contraseña identifica al usuario, pero no verifica su identidad. Si el sitio queda público, cualquier persona que conozca el enlace podría seleccionar otro supervisor. Los seguimientos contienen información laboral, por lo que el backend no debe exponer los datos sin una política de acceso aprobada. Nunca guardar secretos, tokens de Microsoft ni claves privadas en este repositorio o en archivos JavaScript públicos.

## Categorías y medidas

Categorías: Retención, Contacto efectivo, Adherencia, Ventas, APEX, Penalidades, Faltas y Tardanzas, Calidad y TNPS.

Medidas disciplinarias: Llamado de Atención, Suspensión y Baja.
