from datetime import datetime, timezone
import os

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from pymongo import MongoClient
from pymongo.errors import DuplicateKeyError, OperationFailure
from typing import Optional

app = FastAPI(title="Wheels Alpes - Reseñas y calificaciones")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# tz_aware=True: las fechas salen con zona horaria (UTC) y el navegador las convierte a hora de Bogotá
client = MongoClient(os.environ["MONGO_URI"], tz_aware=True)
db = client[os.environ["MONGO_DB"]]

VISIBLES = ["publicada", "destacada"]
TIENE_RESPUESTA = {"$ne": [{"$type": "$respuesta"}, "missing"]}


# Modelos de entrada
class Usuario(BaseModel):
    nombre: str
    universidad: str
    zona: Optional[str] = None
    roles: list[str]

class Recorrido(BaseModel):
    id_conductor: int
    placa: str
    fecha_hora_salida: datetime
    zona_origen: str
    pasajeros: list[int] = []

class NuevaResena(BaseModel):
    id_viaje: int
    id_pasajero: int
    calificacion: int = Field(ge=1, le=5)
    comentario: str = Field(min_length=1, max_length=1000)

class EdicionResena(BaseModel):
    id_pasajero: int
    calificacion: int = Field(ge=1, le=5)
    comentario: str = Field(min_length=1, max_length=1000)

class Respuesta(BaseModel):
    id_conductor: int
    texto: str = Field(min_length=1, max_length=1000)

class Moderacion(BaseModel):
    id_conductor: int
    motivo: Optional[str] = Field(default=None, max_length=300)

class NuevaCalificacion(BaseModel):
    id_viaje: int
    id_conductor: int
    id_pasajero: int
    puntuacion: int = Field(ge=1, le=5)
    comentario: Optional[str] = Field(default=None, min_length=1, max_length=280)


# Utilidades
def ahora():
    return datetime.now(timezone.utc)

def oid(id_resena: str) -> ObjectId:
    try:
        return ObjectId(id_resena)
    except InvalidId:
        raise HTTPException(404, "Reseña no encontrada")

def a_json(doc):
    doc["_id"] = str(doc["_id"])
    return doc

def escribir(operacion):
    """Ejecuta una escritura y traduce los errores de MongoDB a respuestas HTTP."""
    try:
        return operacion()
    except DuplicateKeyError:
        raise HTTPException(409, "Ya existe un registro para ese pasajero en ese recorrido")
    except OperationFailure as e:
        if e.code == 121:
            raise HTTPException(400, "El documento no cumple el esquema de validación")
        raise

def actualizar_resumen_conductor(id_conductor: int):
    r = list(db.resenas.aggregate([
        {"$match": {"id_conductor": id_conductor, "estado": {"$in": VISIBLES}}},
        {"$group": {"_id": None,
                    "promedio": {"$avg": "$calificacion"},
                    "total": {"$sum": 1},
                    "respondidas": {"$sum": {"$cond": [TIENE_RESPUESTA, 1, 0]}}}},
    ]))
    resumen = ({"promedio": round(r[0]["promedio"], 2), "total_resenas": r[0]["total"],
                "total_respondidas": r[0]["respondidas"]} if r
               else {"promedio": 0, "total_resenas": 0, "total_respondidas": 0})
    db.usuarios.update_one({"_id": id_conductor}, {"$set": {"resumen_conductor": resumen}})

def actualizar_resumen_pasajero(id_pasajero: int):
    r = list(db.calificaciones.aggregate([
        {"$match": {"id_pasajero": id_pasajero}},
        {"$group": {"_id": None, "promedio": {"$avg": "$puntuacion"}, "total": {"$sum": 1}}},
    ]))
    resumen = ({"promedio": round(r[0]["promedio"], 2), "total_calificaciones": r[0]["total"]} if r
               else {"promedio": 0, "total_calificaciones": 0})
    db.usuarios.update_one({"_id": id_pasajero}, {"$set": {"resumen_pasajero": resumen}})


@app.get("/")
def inicio():
    return {"estado": "API Wheels Alpes funcionando"}


# Sincronización desde Oracle
@app.put("/usuarios/{id_estudiante}")
def sincronizar_usuario(id_estudiante: int, u: Usuario):
    escribir(lambda: db.usuarios.update_one(
        {"_id": id_estudiante},
        {"$set": u.model_dump(exclude_none=True),
         "$setOnInsert": {"resumen_conductor": {"promedio": 0, "total_resenas": 0, "total_respondidas": 0},
                          "resumen_pasajero": {"promedio": 0, "total_calificaciones": 0}}},
        upsert=True))
    return {"mensaje": "Usuario sincronizado"}

@app.put("/recorridos/{id_viaje}")
def sincronizar_recorrido(id_viaje: int, r: Recorrido):
    escribir(lambda: db.recorridos.replace_one(
        {"_id": id_viaje}, {"_id": id_viaje, **r.model_dump()}, upsert=True))
    return {"mensaje": "Recorrido sincronizado"}


# Reseñas: pasajero
# RF1
@app.post("/resenas", status_code=201)
def crear_resena(r: NuevaResena):
    recorrido = db.recorridos.find_one({"_id": r.id_viaje, "pasajeros": r.id_pasajero})
    if not recorrido:
        raise HTTPException(403, "No participaste en un recorrido completado con ese id")
    pasajero = db.usuarios.find_one({"_id": r.id_pasajero}, {"nombre": 1})
    if not pasajero:
        raise HTTPException(404, "El pasajero no está sincronizado en MongoDB")
    doc = {
        "id_viaje": r.id_viaje,
        "id_conductor": recorrido["id_conductor"],
        "pasajero": {"id_estudiante": r.id_pasajero, "nombre": pasajero["nombre"]},
        "calificacion": r.calificacion,
        "comentario": r.comentario,
        "fecha_creacion": ahora(),
        "estado": "publicada",
        "votos_utiles": 0,
    }
    res = escribir(lambda: db.resenas.insert_one(doc))
    actualizar_resumen_conductor(recorrido["id_conductor"])
    return {"mensaje": "Reseña creada", "_id": str(res.inserted_id)}

# RF2
@app.put("/resenas/{id_resena}")
def editar_resena(id_resena: str, e: EdicionResena):
    filtro = {"_id": oid(id_resena), "pasajero.id_estudiante": e.id_pasajero, "estado": {"$ne": "eliminada"}}
    r = escribir(lambda: db.resenas.find_one_and_update(filtro, {"$set": {
        "calificacion": e.calificacion, "comentario": e.comentario, "fecha_edicion": ahora()}}))
    if not r:
        raise HTTPException(404, "La reseña no existe, no es tuya o fue eliminada")
    actualizar_resumen_conductor(r["id_conductor"])
    return {"mensaje": "Reseña actualizada"}

# RF3
@app.delete("/resenas/{id_resena}")
def eliminar_resena_pasajero(id_resena: str, id_pasajero: int):
    filtro = {"_id": oid(id_resena), "pasajero.id_estudiante": id_pasajero, "estado": {"$ne": "eliminada"}}
    r = escribir(lambda: db.resenas.find_one_and_update(filtro, {"$set": {
        "estado": "eliminada", "eliminacion": {"por": "pasajero", "fecha": ahora()}}}))
    if not r:
        raise HTTPException(404, "La reseña no existe, no es tuya o ya fue eliminada")
    actualizar_resumen_conductor(r["id_conductor"])
    return {"mensaje": "Reseña eliminada"}

# RF5
@app.get("/pasajeros/{id_pasajero}/resenas")
def historial_pasajero(id_pasajero: int):
    cursor = db.resenas.aggregate([
        {"$match": {"pasajero.id_estudiante": id_pasajero}},
        {"$sort": {"fecha_creacion": -1}},
        {"$lookup": {"from": "usuarios", "localField": "id_conductor", "foreignField": "_id", "as": "c"}},
        {"$addFields": {"conductor": {"$arrayElemAt": ["$c.nombre", 0]}, "tiene_respuesta": TIENE_RESPUESTA}},
        {"$project": {"c": 0}},
    ])
    return [a_json(r) for r in cursor]


# Reseñas: perfil público y conductor
# RF4 (público)
@app.get("/conductores/{id_conductor}/resenas")
def resenas_publicas(id_conductor: int,
                     orden: str = Query("fecha", pattern="^(fecha|utilidad)$"),
                     pagina: int = Query(1, ge=1),
                     tamano: int = Query(10, ge=1, le=50)):
    filtro = {"id_conductor": id_conductor, "estado": {"$in": VISIBLES}}
    campo = "votos_utiles" if orden == "utilidad" else "fecha_creacion"
    cursor = (db.resenas.find(filtro, {"eliminacion": 0})
              .sort([(campo, -1), ("_id", -1)])
              .skip((pagina - 1) * tamano).limit(tamano))
    return {
        "perfil": db.usuarios.find_one({"_id": id_conductor}),
        "total": db.resenas.count_documents(filtro),
        "pagina": pagina,
        "resenas": [a_json(r) for r in cursor],
    }

# RF9
@app.get("/conductores/{id_conductor}/resenas/recibidas")
def historial_conductor(id_conductor: int, orden: str = Query("fecha", pattern="^(fecha|calificacion)$")):
    campo = "calificacion" if orden == "calificacion" else "fecha_creacion"
    cursor = db.resenas.aggregate([
        {"$match": {"id_conductor": id_conductor}},
        {"$addFields": {"tiene_respuesta": TIENE_RESPUESTA}},
        {"$sort": {campo: -1, "_id": -1}},
    ])
    return [a_json(r) for r in cursor]

# RF7
@app.put("/resenas/{id_resena}/respuesta")
def responder_resena(id_resena: str, resp: Respuesta):
    filtro = {"_id": oid(id_resena), "id_conductor": resp.id_conductor, "estado": {"$ne": "eliminada"}}
    actual = db.resenas.find_one(filtro, {"respuesta": 1})
    if not actual:
        raise HTTPException(404, "La reseña no existe, no es de tu perfil o fue eliminada")
    if "respuesta" in actual:   # editar la respuesta existente
        cambios = {"respuesta.texto": resp.texto, "respuesta.fecha_edicion": ahora()}
    else:                       # primera respuesta
        cambios = {"respuesta": {"texto": resp.texto, "fecha": ahora()}}
    escribir(lambda: db.resenas.update_one(filtro, {"$set": cambios}))
    actualizar_resumen_conductor(resp.id_conductor)
    return {"mensaje": "Respuesta guardada"}

# RF8
@app.post("/resenas/{id_resena}/eliminacion")
def eliminar_resena_conductor(id_resena: str, m: Moderacion):
    eliminacion = {"por": "conductor", "fecha": ahora()}
    if m.motivo:
        eliminacion["motivo"] = m.motivo
    filtro = {"_id": oid(id_resena), "id_conductor": m.id_conductor, "estado": {"$ne": "eliminada"}}
    r = escribir(lambda: db.resenas.find_one_and_update(
        filtro, {"$set": {"estado": "eliminada", "eliminacion": eliminacion}}))
    if not r:
        raise HTTPException(404, "La reseña no existe, no es de tu perfil o ya fue eliminada")
    actualizar_resumen_conductor(m.id_conductor)
    return {"mensaje": "Reseña eliminada"}

# estado "destacada" (RF9)
@app.put("/resenas/{id_resena}/destacada")
def destacar_resena(id_resena: str, id_conductor: int, destacada: bool = True):
    filtro = {"_id": oid(id_resena), "id_conductor": id_conductor, "estado": {"$in": VISIBLES}}
    r = escribir(lambda: db.resenas.find_one_and_update(
        filtro, {"$set": {"estado": "destacada" if destacada else "publicada"}}))
    if not r:
        raise HTTPException(404, "La reseña no existe, no es de tu perfil o fue eliminada")
    return {"mensaje": "Reseña actualizada"}


# Calificaciones
# RF6
@app.post("/calificaciones", status_code=201)
def calificar_pasajero(c: NuevaCalificacion):
    if not db.recorridos.find_one({"_id": c.id_viaje, "id_conductor": c.id_conductor, "pasajeros": c.id_pasajero}):
        raise HTTPException(403, "Ese pasajero no viajó contigo en un recorrido completado con ese id")
    conductor = db.usuarios.find_one({"_id": c.id_conductor}, {"nombre": 1})
    if not conductor:
        raise HTTPException(404, "El conductor no está sincronizado en MongoDB")
    doc = {
        "id_viaje": c.id_viaje,
        "conductor": {"id_estudiante": c.id_conductor, "nombre": conductor["nombre"]},
        "id_pasajero": c.id_pasajero,
        "puntuacion": c.puntuacion,
        "fecha_creacion": ahora(),
    }
    if c.comentario:
        doc["comentario"] = c.comentario
    res = escribir(lambda: db.calificaciones.insert_one(doc))
    actualizar_resumen_pasajero(c.id_pasajero)
    return {"mensaje": "Calificación registrada", "_id": str(res.inserted_id)}

# perfil publico del pasajero
@app.get("/pasajeros/{id_pasajero}/calificaciones")
def calificaciones_pasajero(id_pasajero: int):
    cursor = db.calificaciones.find({"id_pasajero": id_pasajero}).sort("fecha_creacion", -1)
    return {
        "perfil": db.usuarios.find_one({"_id": id_pasajero}),
        "calificaciones": [a_json(c) for c in cursor],
    }