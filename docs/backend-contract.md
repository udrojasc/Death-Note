# Contrato de integración del backend

Este documento describe la interfaz que debe implementar el servicio de datos. No contiene credenciales ni ejecuta llamadas a Microsoft.

## Fuente de asesores

Leer el libro compartido de SharePoint, hoja `DOTA`, utilizando un mecanismo de servidor autorizado (por ejemplo, Microsoft Graph o un flujo corporativo aprobado). No intentar obtener el Excel directamente desde el navegador: el enlace compartido puede redirigir a páginas de Office y las políticas CORS no garantizan acceso desde un sitio estático.

La lectura observada encontró:
- Encabezados principales: fila 8.
- Datos: desde la fila 9.
- Identificador sugerido: `USUARIO`.
- Nombre: `Apellidos y Nombres`.
- Estado: `Estado`.
- Responsable: `Supervisor`.
- Campos de base: `Nueva Base` (J) y `Base` (K).

Regla confirmada: usar exclusivamente `Nueva Base` (columna J) como base para mostrar y filtrar asesores. La API debe entregar el valor de la columna J en la propiedad `base`. No utilizar la columna K (`Base`) para ese filtro. Excluir registros cesados del selector de nuevas alertas. No exponer datos de boleta ni compensación.

## Endpoints

### GET /api/advisors

Respuesta:

    {
      "advisors": [
        {
          "id": "USR123",
          "usuario": "USR123",
          "nombre": "Apellidos y Nombres",
          "supervisor": "Frank Carrion",
          "base": "Valor de la columna Nueva Base (J)",
          "estado": "Activo"
        }
      ]
    }

### GET /api/followups

Respuesta: `{ "followups": [ ... ] }`. Debe devolver todos los registros autorizados para que los reportes mensuales no dependan del almacenamiento de cada navegador.

### POST /api/followups

Aceptar los campos:
- `id`, `advisorId`, `advisorName`
- `createdBy` (supervisor que inicia sesión)
- `advisorSupervisor` (supervisor de la dotación)
- `category`, `objective`, `createdAt`, `reviewAt`
- `result`, `reviewNote`, `discipline`, `reviewedAt`, `reviewedBy`

Validar en servidor los campos obligatorios y fechas.

### PATCH /api/followups/{id}

Actualizar el resultado de la revisión, anotación, medida disciplinaria, fecha y responsable de revisión. Si el resultado es `No Mejoró`, exigir una medida: Llamado de Atención, Suspensión o Baja. No permitir eliminar el historial de una alerta revisada.

## Almacenamiento

Los seguimientos deben persistir en una base de datos compartida, no en localStorage. Se recomienda una tabla con clave primaria `id`, referencias al `USUARIO` del asesor y marcas de tiempo ISO-8601. Guardar el nombre del asesor como copia histórica para que el registro sea legible aunque cambie la dotación.

## Acceso

El nombre seleccionado en la pantalla inicial no es autenticación. Antes del despliegue real, proteger el backend y limitar su acceso a los supervisores autorizados mediante el mecanismo aceptado por la organización. No guardar tokens ni secretos en el frontend.
