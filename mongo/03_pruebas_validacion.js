// 03_pruebas_validacion.js – pruebas de los puntos 1c y 1d
db = db.getSiblingDB("ISIS2304D09202620");

// código de MongoDB: Document failed validation
const VALIDACION = 121;
// código de MongoDB: duplicate key (índice único)
const DUPLICADO = 11000;
let correctas = 0, incorrectas = 0;

// Si codigoEsperado es undefined, la operación debe funcionar; si no, debe fallar con ese código
function probar(descripcion, accion, codigoEsperado) {
  try {
    accion();
    if (codigoEsperado) { incorrectas++; print("[FALLA] " + descripcion + " -> se aceptó y debía rechazarse"); }
    else { correctas++; print("[OK]    " + descripcion); }
  } catch (e) {
    if (e.code === codigoEsperado) { correctas++; print("[OK]    " + descripcion + " -> rechazado (código " + e.code + ")"); }
    else { incorrectas++; print("[FALLA] " + descripcion + " -> " + e.message); }
  }
}

function sin(doc, campo) { delete doc[campo]; return doc; }

function limpiar() {
  db.usuarios.deleteMany({ _id: { $gte: 9001, $lte: 9010 } });
  db.recorridos.deleteMany({ _id: { $gte: 9001, $lte: 9010 } });
  db.resenas.deleteMany({ id_viaje: { $gte: 9001, $lte: 9010 } });
  db.calificaciones.deleteMany({ id_viaje: { $gte: 9001, $lte: 9010 } });
}

// Cada función devuelve un documento nuevo, para que MongoDB no reutilice el _id entre pruebas
const ahora = new Date();
const haceUnaHora = new Date(ahora.getTime() - 3600 * 1000);
const RESUMEN_VACIO = () => ({
  resumen_conductor: { promedio: 0, total_resenas: 0, total_respondidas: 0 },
  resumen_pasajero:  { promedio: 0, total_calificaciones: 0 }
});
const conductor = (c = {}) => Object.assign({ _id: 9001, nombre: "Conductor Prueba",
  universidad: "Universidad de los Andes", zona: "Usaquén", roles: ["conductor", "pasajero"] }, RESUMEN_VACIO(), c);
const pasajero = (c = {}) => Object.assign({ _id: 9002, nombre: "Pasajero Prueba",
  universidad: "Universidad de los Andes", roles: ["pasajero"] }, RESUMEN_VACIO(), c);
const recorrido = (c = {}) => Object.assign({ _id: 9001, id_conductor: 9001, placa: "PRB123",
  fecha_hora_salida: haceUnaHora, zona_origen: "Usaquén", pasajeros: [9002] }, c);
const resena = (c = {}) => Object.assign({ id_viaje: 9001, id_conductor: 9001,
  pasajero: { id_estudiante: 9002, nombre: "Pasajero Prueba" }, calificacion: 5,
  comentario: "Excelente viaje.", fecha_creacion: ahora, estado: "publicada", votos_utiles: 0 }, c);
const resenaOtroViaje = (c = {}) => resena(Object.assign({ id_viaje: 9002 }, c));
const calificacion = (c = {}) => Object.assign({ id_viaje: 9001,
  conductor: { id_estudiante: 9001, nombre: "Conductor Prueba" }, id_pasajero: 9002,
  puntuacion: 4, fecha_creacion: ahora }, c);

limpiar();

print("\n--- Documentos válidos (deben aceptarse) ---");
probar("Insertar conductor", () => db.usuarios.insertOne(conductor()));
probar("Insertar pasajero", () => db.usuarios.insertOne(pasajero()));
probar("Insertar recorrido completado", () => db.recorridos.insertOne(recorrido()));
probar("RF1 - Crear reseña", () => db.resenas.insertOne(resena()));
probar("RF6 - Calificar pasajero", () => db.calificaciones.insertOne(calificacion()));
probar("RF7 - Responder reseña", () => db.resenas.updateOne({ id_viaje: 9001 },
  { $set: { respuesta: { texto: "Gracias por viajar conmigo.", fecha: new Date() } } }));

print("\n--- usuarios (deben rechazarse) ---");
probar("Conductor sin zona", () => db.usuarios.insertOne(sin(conductor({ _id: 9003 }), "zona")), VALIDACION);
probar("Rol inexistente", () => db.usuarios.insertOne(pasajero({ _id: 9004, roles: ["administrador"] })), VALIDACION);

print("\n--- recorridos (deben rechazarse) ---");
probar("Conductor como pasajero de su propio recorrido", () => db.recorridos.insertOne(recorrido({ _id: 9002, pasajeros: [9001] })), VALIDACION);
probar("Placa con formato inválido", () => db.recorridos.insertOne(recorrido({ _id: 9003, placa: "ABC12" })), VALIDACION);
probar("Más de 6 pasajeros", () => db.recorridos.insertOne(recorrido({ _id: 9004, pasajeros: [1, 2, 3, 4, 5, 6, 7] })), VALIDACION);
probar("Zona fuera de las localidades", () => db.recorridos.insertOne(recorrido({ _id: 9005, zona_origen: "Medellín" })), VALIDACION);

print("\n--- resenas (deben rechazarse) ---");
probar("RF1 - Calificación de 6 estrellas", () => db.resenas.insertOne(resenaOtroViaje({ calificacion: 6 })), VALIDACION);
probar("RF1 - Calificación decimal (4.5)", () => db.resenas.insertOne(resenaOtroViaje({ calificacion: 4.5 })), VALIDACION);
probar("RF1 - Reseña sin comentario", () => db.resenas.insertOne(sin(resenaOtroViaje(), "comentario")), VALIDACION);
probar("RF1 - Comentario vacío", () => db.resenas.insertOne(resenaOtroViaje({ comentario: "" })), VALIDACION);
probar("RF1 - Pasajero que se reseña a sí mismo", () => db.resenas.insertOne(resenaOtroViaje({
  pasajero: { id_estudiante: 9001, nombre: "Conductor Prueba" } })), VALIDACION);
probar("RF1 - Campo no definido en el esquema", () => db.resenas.insertOne(resenaOtroViaje({ telefono: "3001234567" })), VALIDACION);
probar("RF1 - Segunda reseña del mismo recorrido", () => db.resenas.insertOne(resena()), DUPLICADO);
probar("RF2 - Editar con calificación 0", () => db.resenas.updateOne({ id_viaje: 9001 }, { $set: { calificacion: 0 } }), VALIDACION);
probar("RF2 - Fecha de edición anterior a la creación", () => db.resenas.updateOne({ id_viaje: 9001 },
  { $set: { fecha_edicion: haceUnaHora } }), VALIDACION);
probar("RF8 - Estado eliminada sin registro de eliminación", () => db.resenas.updateOne({ id_viaje: 9001 },
  { $set: { estado: "eliminada" } }), VALIDACION);
probar("RF8 - Eliminación sin indicar quién eliminó", () => db.resenas.updateOne({ id_viaje: 9001 },
  { $set: { estado: "eliminada", eliminacion: { fecha: new Date() } } }), VALIDACION);

print("\n--- calificaciones (deben rechazarse) ---");
probar("RF6 - Conductor que se califica a sí mismo", () => db.calificaciones.insertOne(calificacion({ id_viaje: 9002, id_pasajero: 9001 })), VALIDACION);
probar("RF6 - Puntuación de 0", () => db.calificaciones.insertOne(calificacion({ id_viaje: 9002, puntuacion: 0 })), VALIDACION);
probar("RF6 - Comentario de más de 280 caracteres", () => db.calificaciones.insertOne(calificacion({ id_viaje: 9002, comentario: "x".repeat(300) })), VALIDACION);
probar("RF6 - Segunda calificación al mismo pasajero en el recorrido", () => db.calificaciones.insertOne(calificacion()), DUPLICADO);

print("\n--- Eliminación válida (debe aceptarse) ---");
probar("RF8 - Conductor elimina la reseña", () => db.resenas.updateOne({ id_viaje: 9001 },
  { $set: { estado: "eliminada", eliminacion: { por: "conductor", fecha: new Date(), motivo: "Prueba" } } }));

limpiar();
print("\nResultado: " + correctas + " pruebas correctas, " + incorrectas + " incorrectas");