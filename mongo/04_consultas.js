db = db.getSiblingDB("ISIS2304D09202620");

const TZ = "America/Bogota";
const VISIBLES = ["publicada", "destacada"];
const TIENE_RESPUESTA = { $ne: [{ $type: "$respuesta" }, "missing"] };
const porcentaje = (parte, total) => ({ $cond: [{ $gt: [total, 0] },
  { $round: [{ $multiply: [{ $divide: [parte, total] }, 100] }, 1] }, 0] });

const P = {
  desde: new Date("2026-01-01T05:00:00Z"),
  hasta: new Date("2026-12-01T05:00:00Z"),
  zona: "Usaquén",
  conductor: 7001,
  anio: 2025,
  universidad: "Universidad de los Andes",
  pasajero: 7030
};

function rfc1(desde, hasta, zona) {
  return db.resenas.aggregate([
    { $match: { estado: { $in: VISIBLES }, fecha_creacion: { $gte: desde, $lt: hasta } } },
    { $group: { _id: "$id_conductor", promedio: { $avg: "$calificacion" }, total_resenas: { $sum: 1 } } },
    { $lookup: { from: "usuarios", localField: "_id", foreignField: "_id", as: "conductor" } },
    { $unwind: "$conductor" },
    ...(zona ? [{ $match: { "conductor.zona": zona } }] : []),
    { $sort: { promedio: -1, total_resenas: -1 } },
    { $limit: 10 },
    { $lookup: { from: "recorridos", let: { id: "$_id" }, as: "viajes", pipeline: [
        { $match: { $expr: { $and: [ { $eq: ["$id_conductor", "$$id"] },
                                     { $gte: ["$fecha_hora_salida", desde] },
                                     { $lt: ["$fecha_hora_salida", hasta] } ] } } },
        { $count: "n" } ] } },
    { $project: { _id: 0, id_conductor: "$_id", nombre: "$conductor.nombre", zona: "$conductor.zona",
                  promedio: { $round: ["$promedio", 2] }, total_resenas: 1,
                  viajes_completados: { $ifNull: [{ $arrayElemAt: ["$viajes.n", 0] }, 0] } } }
  ]).toArray();
}

function rfc2(conductor, anio) {
  return db.resenas.aggregate([
    { $match: { id_conductor: conductor, estado: { $in: VISIBLES },
                fecha_creacion: { $gte: new Date(Date.UTC(anio, 0, 1, 5)), $lt: new Date(Date.UTC(anio + 1, 0, 1, 5)) } } },
    { $group: { _id: { $month: { date: "$fecha_creacion", timezone: TZ } },
                promedio: { $avg: "$calificacion" }, total_resenas: { $sum: 1 } } },
    { $sort: { _id: 1 } },
    { $setWindowFields: { sortBy: { _id: 1 }, output: { anterior: { $shift: { output: "$promedio", by: -1 } } } } },
    { $project: { _id: 0, mes: "$_id", promedio: { $round: ["$promedio", 2] }, total_resenas: 1,
                  variacion: { $cond: [{ $eq: ["$anterior", null] }, null,
                                       { $round: [{ $subtract: ["$promedio", "$anterior"] }, 2] }] } } }
  ]).toArray();
}

function rfc3(universidad) {
  return db.usuarios.aggregate([
    { $match: { universidad: universidad, roles: "conductor", "resumen_conductor.total_resenas": { $gt: 0 } } },
    { $lookup: { from: "usuarios", let: { zona: "$zona" }, as: "zonal", pipeline: [
        { $match: { $expr: { $and: [ { $eq: ["$zona", "$$zona"] }, { $in: ["conductor", "$roles"] },
                                     { $gt: ["$resumen_conductor.total_resenas", 0] } ] } } },
        { $group: { _id: null,
                    suma: { $sum: { $multiply: ["$resumen_conductor.promedio", "$resumen_conductor.total_resenas"] } },
                    total: { $sum: "$resumen_conductor.total_resenas" } } } ] } },
    { $unwind: "$zonal" },
    { $project: { _id: 0, id_conductor: "$_id", nombre: 1, zona: 1,
                  promedio: "$resumen_conductor.promedio",
                  total_resenas: "$resumen_conductor.total_resenas",
                  pct_respondidas: porcentaje("$resumen_conductor.total_respondidas", "$resumen_conductor.total_resenas"),
                  promedio_zonal: { $round: [{ $divide: ["$zonal.suma", "$zonal.total"] }, 2] } } },
    { $addFields: { debajo_promedio_zonal: { $lt: ["$promedio", "$promedio_zonal"] } } },
    { $sort: { promedio: -1 } }
  ]).toArray();
}

function rfa1(conductor, desde, hasta) {
  return db.resenas.aggregate([
    { $match: { id_conductor: conductor, fecha_creacion: { $gte: desde, $lt: hasta } } },
    { $facet: {
        indicadores: [
          { $group: { _id: null,
              promedio: { $avg: { $cond: [{ $in: ["$estado", VISIBLES] }, "$calificacion", null] } },
              total_recibidas: { $sum: 1 },
              visibles: { $sum: { $cond: [{ $in: ["$estado", VISIBLES] }, 1, 0] } },
              respondidas: { $sum: { $cond: [{ $and: [{ $in: ["$estado", VISIBLES] }, TIENE_RESPUESTA] }, 1, 0] } },
              eliminadas: { $sum: { $cond: [{ $eq: ["$estado", "eliminada"] }, 1, 0] } } } },
          { $project: { _id: 0, promedio: { $round: ["$promedio", 2] }, total_recibidas: 1, eliminadas: 1,
                        pct_respondidas: porcentaje("$respondidas", "$visibles") } } ],
        evolucion: [
          { $match: { estado: { $in: VISIBLES } } },
          { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$fecha_creacion", timezone: TZ } },
                      promedio: { $avg: "$calificacion" }, total: { $sum: 1 } } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, mes: "$_id", promedio: { $round: ["$promedio", 2] }, total: 1 } } ] } },
    { $project: { indicadores: { $ifNull: [{ $arrayElemAt: ["$indicadores", 0] },
                    { promedio: null, total_recibidas: 0, eliminadas: 0, pct_respondidas: 0 }] },
                  evolucion: 1 } }
  ]).toArray()[0];
}

function rfa2(pasajero, desde, hasta) {
  return db.usuarios.aggregate([
    { $match: { _id: pasajero } },
    { $lookup: { from: "resenas", let: { id: "$_id" }, as: "escritas", pipeline: [
        { $match: { $expr: { $and: [ { $eq: ["$pasajero.id_estudiante", "$$id"] },
                                     { $gte: ["$fecha_creacion", desde] },
                                     { $lt: ["$fecha_creacion", hasta] } ] },
                    estado: { $in: VISIBLES } } },
        { $group: { _id: null, total: { $sum: 1 }, promedio: { $avg: "$calificacion" },
                    con_respuesta: { $sum: { $cond: [TIENE_RESPUESTA, 1, 0] } } } } ] } },
    { $lookup: { from: "calificaciones", let: { id: "$_id" }, as: "recibidas", pipeline: [
        { $match: { $expr: { $and: [ { $eq: ["$id_pasajero", "$$id"] },
                                     { $gte: ["$fecha_creacion", desde] },
                                     { $lt: ["$fecha_creacion", hasta] } ] } } },
        { $group: { _id: null, total: { $sum: 1 }, promedio: { $avg: "$puntuacion" } } } ] } },
    { $project: { _id: 0, id_pasajero: "$_id", nombre: 1,
                  total_resenas_escritas: { $ifNull: [{ $arrayElemAt: ["$escritas.total", 0] }, 0] },
                  promedio_otorgado: { $round: [{ $arrayElemAt: ["$escritas.promedio", 0] }, 2] },
                  resenas_con_respuesta: { $ifNull: [{ $arrayElemAt: ["$escritas.con_respuesta", 0] }, 0] },
                  calificaciones_recibidas: { $ifNull: [{ $arrayElemAt: ["$recibidas.total", 0] }, 0] },
                  promedio_recibido: { $round: [{ $arrayElemAt: ["$recibidas.promedio", 0] }, 2] } } }
  ]).toArray()[0];
}

print("\n=== RFC1 – Top 10 conductores (2026, todas las zonas) ===");
printjson(rfc1(P.desde, P.hasta, null));
print("\n=== RFC1 – Top 10 conductores (2026, zona " + P.zona + ") ===");
printjson(rfc1(P.desde, P.hasta, P.zona));
print("\n=== RFC2 – Evolución mensual del conductor " + P.conductor + " en " + P.anio + " ===");
printjson(rfc2(P.conductor, P.anio));
print("\n=== RFC3 – Conductores de " + P.universidad + " ===");
printjson(rfc3(P.universidad));
print("\n=== RFA1 – Tablero del conductor " + P.conductor + " (2026) ===");
printjson(rfa1(P.conductor, P.desde, P.hasta));
print("\n=== RFA2 – Tablero del pasajero " + P.pasajero + " (2026) ===");
printjson(rfa2(P.pasajero, P.desde, P.hasta));