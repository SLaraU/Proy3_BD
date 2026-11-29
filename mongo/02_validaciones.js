db = db.getSiblingDB("ISIS2304D09202620");

// mismo dominio que ck_paradas_localidad
const LOCALIDADES = ["Usaquén", "Chapinero", "Santa Fe", "San Cristóbal", "Usme", "Tunjuelito",
  "Bosa", "Kennedy", "Fontibón", "Engativá", "Suba", "Barrios Unidos", "Teusaquillo",
  "Los Mártires", "Antonio Nariño", "Puente Aranda", "La Candelaria", "Rafael Uribe Uribe",
  "Ciudad Bolívar", "Sumapaz"];

// ids de Oracle
const ID        = { bsonType: "int", minimum: 1 };
const ESTRELLAS = { bsonType: "int", minimum: 1, maximum: 5 };
// 0 = sin datos
const PROMEDIO  = { bsonType: ["double", "int"], minimum: 0, maximum: 5 };
const CONTADOR  = { bsonType: "int", minimum: 0 };
// nombre(50) + " " + apellidos(80)
const NOMBRE    = { bsonType: "string", minLength: 1, maxLength: 131 };
// referencia extendida
const REF_ESTUDIANTE = {
  bsonType: "object", required: ["id_estudiante", "nombre"], additionalProperties: false,
  properties: { id_estudiante: ID, nombre: NOMBRE }
};
const OPCIONES = { validationLevel: "strict", validationAction: "error" };

// usuarios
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
  // Todo conductor debe tener zona (RFC1, RFC3)
  $or: [ { roles: { $ne: "conductor" } }, { zona: { $exists: true } } ],
  // No puede haber más reseñas respondidas que recibidas
  $expr: { $lte: ["$resumen_conductor.total_respondidas", "$resumen_conductor.total_resenas"] }
}});

// recorridos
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
  // El conductor no es pasajero de su propio recorrido (regla 20)
  $expr: { $not: [ { $in: ["$id_conductor", { $ifNull: ["$pasajeros", []] }] } ] }
}});

// resenas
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
  // estado "eliminada" si y solo si existe el subdocumento eliminacion (RF3, RF8)
  $or: [
    { estado: "eliminada", eliminacion: { $exists: true } },
    { estado: { $ne: "eliminada" }, eliminacion: { $exists: false } }
  ],
  $expr: { $and: [
    // nadie se reseña a sí mismo
    { $ne: ["$pasajero.id_estudiante", "$id_conductor"] },
    // ninguna fecha posterior puede ser anterior a la creación
    { $gte: [ { $ifNull: ["$fecha_edicion",     "$fecha_creacion"] }, "$fecha_creacion"] },
    { $gte: [ { $ifNull: ["$respuesta.fecha",   "$fecha_creacion"] }, "$fecha_creacion"] },
    { $gte: [ { $ifNull: ["$eliminacion.fecha", "$fecha_creacion"] }, "$fecha_creacion"] }
  ] }
}});

// calificaciones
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
      // opcional y breve (RF6)
      comentario: { bsonType: "string", minLength: 1, maxLength: 280 },
      fecha_creacion: { bsonType: "date" }
    }
  },
  $expr: { $ne: ["$conductor.id_estudiante", "$id_pasajero"] }
}});

print("Validadores aplicados");