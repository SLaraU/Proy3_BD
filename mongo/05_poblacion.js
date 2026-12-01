db = db.getSiblingDB("ISIS2304D09202620");

let semilla = 20262;
function azar() {
  semilla |= 0; semilla = (semilla + 0x6D2B79F5) | 0;
  let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const entero = (a, b) => a + Math.floor(azar() * (b - a + 1));
const elegir = arr => arr[Math.floor(azar() * arr.length)];
const prob = p => azar() < p;
const limitar = (x, a, b) => Math.max(a, Math.min(b, x));

const UNIVERSIDADES = ["Universidad de los Andes", "Pontificia Universidad Javeriana", "Universidad del Rosario"];
const ZONAS = ["Usaquén", "Chapinero", "Suba", "Engativá", "Teusaquillo", "Kennedy", "Fontibón", "Barrios Unidos"];
const NOMBRES = ["Andrés", "Camila", "Santiago", "Valentina", "Juan", "Mariana", "Sebastián", "Laura", "Nicolás",
  "Daniela", "Felipe", "Sofía", "Mateo", "Isabella", "Samuel", "Gabriela", "Tomás", "Paula", "David", "Natalia"];
const APELLIDOS = ["Gómez Ruiz", "Rodríguez Peña", "Martínez Díaz", "López Castro", "García Rojas", "Hernández Vega",
  "Pérez Silva", "Torres Mejía", "Ramírez Ortiz", "Moreno Cárdenas", "Vargas León", "Jiménez Prieto"];
const BUENOS = ["Muy puntual y amable.", "Excelente conducción, muy segura.", "El carro limpio y buena música.",
  "Llegamos rapidísimo, súper recomendado.", "Muy buena conversación durante el viaje."];
const REGULARES = ["Bien en general, pero salió un poco tarde.", "Viaje normal, sin novedades.",
  "Cumplió, aunque cambió el punto de encuentro."];
const MALOS = ["Llegó 20 minutos tarde y no avisó.", "Manejó muy rápido, me sentí inseguro.",
  "Canceló una parada sin explicar.", "El carro estaba sucio."];
const RESPUESTAS = ["¡Gracias por viajar conmigo!", "Gracias por el comentario, lo tendré en cuenta.",
  "Lamento el inconveniente, ya lo corregí.", "Un gusto, nos vemos en el próximo viaje."];
const COMENT_CALIF = ["Muy puntual en el punto de encuentro.", "Buena compañía.", "Llegó tarde a la parada.",
  "Muy respetuoso.", "No avisó que no iba a viajar a tiempo."];

const DIA = 24 * 3600 * 1000;
const INICIO = new Date("2025-01-01T00:00:00Z").getTime();
const FIN = new Date("2026-11-30T00:00:00Z").getTime();

db.usuarios.deleteMany({ _id: { $gte: 7001, $lte: 8999 } });
db.recorridos.deleteMany({ _id: { $gte: 7001, $lte: 8999 } });
db.resenas.deleteMany({ id_viaje: { $gte: 7001, $lte: 8999 } });
db.calificaciones.deleteMany({ id_viaje: { $gte: 7001, $lte: 8999 } });

const usuarios = [];
const conductores = [];
let id = 7001;
const nombreNuevo = () => elegir(NOMBRES) + " " + elegir(APELLIDOS);
const resumenVacio = () => ({ resumen_conductor: { promedio: 0, total_resenas: 0, total_respondidas: 0 },
                             resumen_pasajero: { promedio: 0, total_calificaciones: 0 } });
UNIVERSIDADES.forEach(u => {
  for (let i = 0; i < 8; i++) {
    const c = { _id: id++, nombre: nombreNuevo(), universidad: u, zona: elegir(ZONAS),
                roles: prob(0.4) ? ["conductor", "pasajero"] : ["conductor"], ...resumenVacio() };
    c.calidad = 2.6 + azar() * 2.2;
    c.tendencia = (azar() - 0.5) * 0.12;
    c.responde = azar();
    usuarios.push(c); conductores.push(c);
  }
});
const pasajeros = [];
for (let i = 0; i < 60; i++) {
  const p = { _id: id++, nombre: nombreNuevo(), universidad: elegir(UNIVERSIDADES), roles: ["pasajero"], ...resumenVacio() };
  p.calidad = 3 + azar() * 2;
  usuarios.push(p); pasajeros.push(p);
}
const todosPasajeros = pasajeros.concat(conductores.filter(c => c.roles.includes("pasajero")));

const recorridos = [];
const letras = "ABCDEFGHJKLMNPRSTUVWXYZ";
const placas = {};
conductores.forEach(c => placas[c._id] = [0, 1, 2].map(() => letras[entero(0, 22)]).join("") + String(entero(100, 999)));
for (let i = 0; i < 1000; i++) {
  const c = elegir(conductores);
  const n = entero(1, 4);
  const ps = new Set();
  while (ps.size < n) { const p = elegir(todosPasajeros); if (p._id !== c._id) ps.add(p._id); }
  recorridos.push({ _id: 7001 + i, id_conductor: c._id, placa: placas[c._id],
    fecha_hora_salida: new Date(INICIO + Math.floor(azar() * (FIN - INICIO))),
    zona_origen: prob(0.8) ? c.zona : elegir(ZONAS), pasajeros: [...ps] });
}

const porId = {}; usuarios.forEach(u => porId[u._id] = u);
const resenas = [], calificaciones = [];
recorridos.forEach(r => {
  const c = porId[r.id_conductor];
  const meses = (r.fecha_hora_salida.getTime() - INICIO) / (30 * DIA);
  r.pasajeros.forEach(pid => {
    const p = porId[pid];
    if (prob(0.7)) {
      const estrellas = limitar(Math.round(c.calidad + c.tendencia * meses + (azar() - 0.5) * 2), 1, 5);
      const creada = new Date(r.fecha_hora_salida.getTime() + entero(1, 72) * 3600 * 1000);
      const doc = { id_viaje: r._id, id_conductor: c._id, pasajero: { id_estudiante: pid, nombre: p.nombre },
        calificacion: estrellas, comentario: elegir(estrellas >= 4 ? BUENOS : estrellas === 3 ? REGULARES : MALOS),
        fecha_creacion: creada, estado: "publicada", votos_utiles: entero(0, 25) };
      if (prob(0.1)) doc.fecha_edicion = new Date(creada.getTime() + entero(1, 5) * DIA);
      if (prob(c.responde)) doc.respuesta = { texto: elegir(RESPUESTAS), fecha: new Date(creada.getTime() + entero(2, 96) * 3600 * 1000) };
      if (prob(0.06)) {
        doc.estado = "eliminada";
        doc.eliminacion = prob(0.5)
          ? { por: "pasajero", fecha: new Date(creada.getTime() + entero(1, 10) * DIA) }
          : { por: "conductor", fecha: new Date(creada.getTime() + entero(1, 10) * DIA), motivo: "Contenido ofensivo" };
      } else if (estrellas === 5 && prob(0.2)) doc.estado = "destacada";
      resenas.push(doc);
    }
    if (prob(0.8)) {
      const doc = { id_viaje: r._id, conductor: { id_estudiante: c._id, nombre: c.nombre }, id_pasajero: pid,
        puntuacion: limitar(Math.round(p.calidad + (azar() - 0.5) * 1.5), 1, 5),
        fecha_creacion: new Date(r.fecha_hora_salida.getTime() + entero(1, 48) * 3600 * 1000) };
      if (prob(0.4)) doc.comentario = elegir(COMENT_CALIF);
      calificaciones.push(doc);
    }
  });
});

conductores.forEach(c => {
  const cuenta = {};
  recorridos.filter(r => r.id_conductor === c._id).forEach(r => cuenta[r.zona_origen] = (cuenta[r.zona_origen] || 0) + 1);
  const orden = Object.entries(cuenta).sort((a, b) => b[1] - a[1]);
  if (orden.length) c.zona = orden[0][0];
});

const redondear = x => Math.round(x * 100) / 100;
conductores.forEach(c => {
  const vis = resenas.filter(r => r.id_conductor === c._id && r.estado !== "eliminada");
  c.resumen_conductor = vis.length
    ? { promedio: redondear(vis.reduce((s, r) => s + r.calificacion, 0) / vis.length),
        total_resenas: vis.length, total_respondidas: vis.filter(r => r.respuesta).length }
    : { promedio: 0, total_resenas: 0, total_respondidas: 0 };
});
usuarios.forEach(u => {
  const cal = calificaciones.filter(k => k.id_pasajero === u._id);
  if (cal.length) u.resumen_pasajero = { promedio: redondear(cal.reduce((s, k) => s + k.puntuacion, 0) / cal.length),
                                         total_calificaciones: cal.length };
});

usuarios.forEach(u => { delete u.calidad; delete u.tendencia; delete u.responde; });

db.usuarios.insertMany(usuarios);
db.recorridos.insertMany(recorridos);
db.resenas.insertMany(resenas);
db.calificaciones.insertMany(calificaciones);

print("usuarios:       " + db.usuarios.countDocuments({ _id: { $gte: 7001, $lte: 8999 } }));
print("recorridos:     " + db.recorridos.countDocuments({ _id: { $gte: 7001, $lte: 8999 } }));
print("resenas:        " + db.resenas.countDocuments({ id_viaje: { $gte: 7001, $lte: 8999 } }));
print("calificaciones: " + db.calificaciones.countDocuments({ id_viaje: { $gte: 7001, $lte: 8999 } }));