db = db.getSiblingDB("ISIS2304D09202620");

["usuarios", "recorridos", "resenas", "calificaciones"].forEach(c => db.getCollection(c).drop());

db.createCollection("usuarios");
db.createCollection("recorridos");
db.createCollection("resenas");
db.createCollection("calificaciones");

db.usuarios.createIndex({ universidad: 1 }, { name: "ix_usuarios_universidad" });
db.usuarios.createIndex({ zona: 1 },        { name: "ix_usuarios_zona" });

db.recorridos.createIndex({ id_conductor: 1, fecha_hora_salida: 1 },
                          { name: "ix_recorridos_conductor_fecha" });
db.recorridos.createIndex({ pasajeros: 1 }, { name: "ix_recorridos_pasajeros" });

db.resenas.createIndex({ id_viaje: 1, "pasajero.id_estudiante": 1 },
                       { unique: true, name: "uq_resenas_viaje_pasajero" });
db.resenas.createIndex({ id_conductor: 1, estado: 1, fecha_creacion: -1 },
                       { name: "ix_resenas_conductor_fecha" });
db.resenas.createIndex({ id_conductor: 1, estado: 1, votos_utiles: -1 },
                       { name: "ix_resenas_conductor_utilidad" });
db.resenas.createIndex({ "pasajero.id_estudiante": 1, fecha_creacion: -1 },
                       { name: "ix_resenas_pasajero_fecha" });
db.resenas.createIndex({ fecha_creacion: 1 }, { name: "ix_resenas_fecha" });

db.calificaciones.createIndex({ id_viaje: 1, id_pasajero: 1 },
                              { unique: true, name: "uq_calificaciones_viaje_pasajero" });
db.calificaciones.createIndex({ id_pasajero: 1, fecha_creacion: -1 },
                              { name: "ix_calificaciones_pasajero_fecha" });

print("Colecciones e índices creados en " + db.getName());