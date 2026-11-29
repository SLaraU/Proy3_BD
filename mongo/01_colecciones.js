db = db.getSiblingDB("ISIS2304D09202620");

// Recrear desde cero
["usuarios", "recorridos", "resenas", "calificaciones"].forEach(c => db.getCollection(c).drop());

db.createCollection("usuarios");
db.createCollection("recorridos");
db.createCollection("resenas");
db.createCollection("calificaciones");

// usuarios
db.usuarios.createIndex({ universidad: 1 }, { name: "ix_usuarios_universidad" });   // RFC3
db.usuarios.createIndex({ zona: 1 },        { name: "ix_usuarios_zona" });          // RFC1, RFC3

// recorridos
db.recorridos.createIndex({ id_conductor: 1, fecha_hora_salida: 1 },
                          { name: "ix_recorridos_conductor_fecha" });               // RFC1
db.recorridos.createIndex({ pasajeros: 1 }, { name: "ix_recorridos_pasajeros" });   // RF1, RF6

// resenas
// Regla de RF1 un pasajero reseña un recorrido una sola vez
db.resenas.createIndex({ id_viaje: 1, "pasajero.id_estudiante": 1 },
                       { unique: true, name: "uq_resenas_viaje_pasajero" });
// RF4, RF9, RFA1
db.resenas.createIndex({ id_conductor: 1, estado: 1, fecha_creacion: -1 },
                       { name: "ix_resenas_conductor_fecha" });
// RF4 por utilidad
db.resenas.createIndex({ id_conductor: 1, estado: 1, votos_utiles: -1 },
                       { name: "ix_resenas_conductor_utilidad" });
// RF5, RFA2
db.resenas.createIndex({ "pasajero.id_estudiante": 1, fecha_creacion: -1 },
                       { name: "ix_resenas_pasajero_fecha" });
// RFC1, RFC2, RFC3
db.resenas.createIndex({ fecha_creacion: 1 }, { name: "ix_resenas_fecha" });

// calificaciones
// Regla de RF6 un conductor califica a un pasajero una vez por recorrido
db.calificaciones.createIndex({ id_viaje: 1, id_pasajero: 1 },
                              { unique: true, name: "uq_calificaciones_viaje_pasajero" });
// perfil del pasajero, RFA2
db.calificaciones.createIndex({ id_pasajero: 1, fecha_creacion: -1 },
                              { name: "ix_calificaciones_pasajero_fecha" });

print("Colecciones e índices creados en " + db.getName());