db = db.getSiblingDB("ISIS2304D09202620");

const LOCALIDADES = ["Usaquén", "Chapinero", "Santa Fe", "San Cristóbal", "Usme", "Tunjuelito",
  "Bosa", "Kennedy", "Fontibón", "Engativá", "Suba", "Barrios Unidos", "Teusaquillo",
  "Los Mártires", "Antonio Nariño", "Puente Aranda", "La Candelaria", "Rafael Uribe Uribe",
  "Ciudad Bolívar", "Sumapaz"];

const ID        = { bsonType: "int", minimum: 1 };
const ESTRELLAS = { bsonType: "int", minimum: 1, maximum: 5 };
const PROMEDIO  = { bsonType: ["double", "int"], minimum: 0, maximum: 5 };
const CONTADOR  = { bsonType: "int", minimum: 0 };
const NOMBRE    = { bsonType: "string", minLength: 1, maxLength: 131 };
const REF_ESTUDIANTE = {
  bsonType: "object", required: ["id_estudiante", "nombre"], additionalProperties: false,
  properties: { id_estudiante: ID, nombre: NOMBRE }
};
const OPCIONES = { validationLevel: "strict", validationAction: "error" };

db.runCommand({ collMod: "usuarios", ...OPCIONES, validator: {
  $jsonSchema: {
    bsonType: "object", title: "Perfil de reputación",
    required: ["_id", "nombre", "universidad", "roles", "resumen_conductor", "resumen_pasajero"],
    additionalProperties: false,
    properties: {
      _id: ID,
      nombre: NOMBRE,
      universidad: { bsonType: "string", minLength: 1, maxLength: 100 },
      zona: { enum: LOCALIDADES },
      roles: { bsonType: "array", minItems: 1, uniqueItems: true,
               items: { enum: ["conductor", "pasajero"] } },
      resumen_conductor: { bsonType: "object", additionalProperties: false,
        required: ["promedio", "total_resenas", "total_respondidas"],
        properties: { promedio: PROMEDIO, total_resenas: CONTADOR, total_respondidas: CONTADOR } },
      resumen_pasajero: { bsonType: "object", additionalProperties: false,
        required: ["promedio", "total_calificaciones"],
        properties: { promedio: PROMEDIO, total_calificaciones: CONTADOR } }
    }
  },
  $or: [ { roles: { $ne: "conductor" } }, { zona: { $exists: true } } ],
  $expr: { $lte: ["$resumen_conductor.total_respondidas", "$resumen_conductor.total_resenas"] }
}});

db.runCommand({ collMod: "recorridos", ...OPCIONES, validator: {
  $jsonSchema: {
    bsonType: "object", title: "Recorrido completado (copia de VIAJES)",
    required: ["_id", "id_conductor", "placa", "fecha_hora_salida", "zona_origen", "pasajeros"],
    additionalProperties: false,
    properties: {
      _id: ID,
      id_conductor: ID,
      placa: { bsonType: "string", pattern: "^[A-Z]{3}[0-9]{3}$" },
      fecha_hora_salida: { bsonType: "date" },
      zona_origen: { enum: LOCALIDADES },
      pasajeros: { bsonType: "array", maxItems: 6, uniqueItems: true, items: ID }
    }
  },
  $expr: { $not: [ { $in: ["$id_conductor", { $ifNull: ["$pasajeros", []] }] } ] }
}});

db.runCommand({ collMod: "resenas", ...OPCIONES, validator: {
  $jsonSchema: {
    bsonType: "object", title: "Reseña de pasajero a conductor",
    required: ["_id", "id_viaje", "id_conductor", "pasajero", "calificacion", "comentario",
               "fecha_creacion", "estado", "votos_utiles"],
    additionalProperties: false,
    properties: {
      _id: { bsonType: "objectId" },
      id_viaje: ID,
      id_conductor: ID,
      pasajero: REF_ESTUDIANTE,
      calificacion: ESTRELLAS,
      comentario: { bsonType: "string", minLength: 1, maxLength: 1000 },
      fecha_creacion: { bsonType: "date" },
      fecha_edicion: { bsonType: "date" },
      estado: { enum: ["publicada", "destacada", "eliminada"] },
      votos_utiles: CONTADOR,
      respuesta: { bsonType: "object", required: ["texto", "fecha"], additionalProperties: false,
        properties: { texto: { bsonType: "string", minLength: 1, maxLength: 1000 },
                      fecha: { bsonType: "date" }, fecha_edicion: { bsonType: "date" } } },
      eliminacion: { bsonType: "object", required: ["por", "fecha"], additionalProperties: false,
        properties: { por: { enum: ["pasajero", "conductor"] },
                      fecha: { bsonType: "date" },
                      motivo: { bsonType: "string", maxLength: 300 } } }
    }
  },
  $or: [
    { estado: "eliminada", eliminacion: { $exists: true } },
    { estado: { $ne: "eliminada" }, eliminacion: { $exists: false } }
  ],
  $expr: { $and: [
    { $ne: ["$pasajero.id_estudiante", "$id_conductor"] },
    { $gte: [ { $ifNull: ["$fecha_edicion",     "$fecha_creacion"] }, "$fecha_creacion"] },
    { $gte: [ { $ifNull: ["$respuesta.fecha",   "$fecha_creacion"] }, "$fecha_creacion"] },
    { $gte: [ { $ifNull: ["$eliminacion.fecha", "$fecha_creacion"] }, "$fecha_creacion"] }
  ] }
}});

db.runCommand({ collMod: "calificaciones", ...OPCIONES, validator: {
  $jsonSchema: {
    bsonType: "object", title: "Calificación de conductor a pasajero",
    required: ["_id", "id_viaje", "conductor", "id_pasajero", "puntuacion", "fecha_creacion"],
    additionalProperties: false,
    properties: {
      _id: { bsonType: "objectId" },
      id_viaje: ID,
      conductor: REF_ESTUDIANTE,
      id_pasajero: ID,
      puntuacion: ESTRELLAS,
      comentario: { bsonType: "string", minLength: 1, maxLength: 280 },
      fecha_creacion: { bsonType: "date" }
    }
  },
  $expr: { $ne: ["$conductor.id_estudiante", "$id_pasajero"] }
}});

print("Validadores aplicados");