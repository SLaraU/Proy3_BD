from datetime import date, datetime, time, timedelta, timezone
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

client = MongoClient(os.environ["MONGO_URI"], tz_aware=True)
db = client[os.environ["MONGO_DB"]]

VISIBLES = ["publicada", "destacada"]
TIENE_RESPUESTA = {"$ne": [{"$type": "$respuesta"}, "missing"]}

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

@app.put("/resenas/{id_resena}")
def editar_resena(id_resena: str, e: EdicionResena):
    filtro = {"_id": oid(id_resena), "pasajero.id_estudiante": e.id_pasajero, "estado": {"$ne": "eliminada"}}
    r = escribir(lambda: db.resenas.find_one_and_update(filtro, {"$set": {
        "calificacion": e.calificacion, "comentario": e.comentario, "fecha_edicion": ahora()}}))
    if not r:
        raise HTTPException(404, "La reseña no existe, no es tuya o fue eliminada")
    actualizar_resumen_conductor(r["id_conductor"])
    return {"mensaje": "Reseña actualizada"}

@app.delete("/resenas/{id_resena}")
def eliminar_resena_pasajero(id_resena: str, id_pasajero: int):
    filtro = {"_id": oid(id_resena), "pasajero.id_estudiante": id_pasajero, "estado": {"$ne": "eliminada"}}
    r = escribir(lambda: db.resenas.find_one_and_update(filtro, {"$set": {
        "estado": "eliminada", "eliminacion": {"por": "pasajero", "fecha": ahora()}}}))
    if not r:
        raise HTTPException(404, "La reseña no existe, no es tuya o ya fue eliminada")
    actualizar_resumen_conductor(r["id_conductor"])
    return {"mensaje": "Reseña eliminada"}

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

@app.get("/conductores/{id_conductor}/resenas/recibidas")
def historial_conductor(id_conductor: int, orden: str = Query("fecha", pattern="^(fecha|calificacion)$")):
    campo = "calificacion" if orden == "calificacion" else "fecha_creacion"
    cursor = db.resenas.aggregate([
        {"$match": {"id_conductor": id_conductor}},
        {"$addFields": {"tiene_respuesta": TIENE_RESPUESTA}},
        {"$sort": {campo: -1, "_id": -1}},
    ])
    return [a_json(r) for r in cursor]

@app.put("/resenas/{id_resena}/respuesta")
def responder_resena(id_resena: str, resp: Respuesta):
    filtro = {"_id": oid(id_resena), "id_conductor": resp.id_conductor, "estado": {"$ne": "eliminada"}}
    actual = db.resenas.find_one(filtro, {"respuesta": 1})
    if not actual:
        raise HTTPException(404, "La reseña no existe, no es de tu perfil o fue eliminada")
    if "respuesta" in actual:
        cambios = {"respuesta.texto": resp.texto, "respuesta.fecha_edicion": ahora()}
    else:
        cambios = {"respuesta": {"texto": resp.texto, "fecha": ahora()}}
    escribir(lambda: db.resenas.update_one(filtro, {"$set": cambios}))
    actualizar_resumen_conductor(resp.id_conductor)
    return {"mensaje": "Respuesta guardada"}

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

@app.put("/resenas/{id_resena}/destacada")
def destacar_resena(id_resena: str, id_conductor: int, destacada: bool = True):
    filtro = {"_id": oid(id_resena), "id_conductor": id_conductor, "estado": {"$in": VISIBLES}}
    r = escribir(lambda: db.resenas.find_one_and_update(
        filtro, {"$set": {"estado": "destacada" if destacada else "publicada"}}))
    if not r:
        raise HTTPException(404, "La reseña no existe, no es de tu perfil o fue eliminada")
    return {"mensaje": "Reseña actualizada"}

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

@app.get("/pasajeros/{id_pasajero}/calificaciones")
def calificaciones_pasajero(id_pasajero: int):
    cursor = db.calificaciones.find({"id_pasajero": id_pasajero}).sort("fecha_creacion", -1)
    return {
        "perfil": db.usuarios.find_one({"_id": id_pasajero}),
        "calificaciones": [a_json(c) for c in cursor],
    }

TZ = "America/Bogota"
BOGOTA = timezone(timedelta(hours=-5))

def rango(desde: date, hasta: date):
    if hasta < desde:
        raise HTTPException(400, "La fecha final es anterior a la inicial")
    inicio = datetime.combine(desde, time.min, BOGOTA)
    fin = datetime.combine(hasta + timedelta(days=1), time.min, BOGOTA)
    return inicio, fin

def porcentaje(parte, total):
    return {"$cond": [{"$gt": [total, 0]},
                      {"$round": [{"$multiply": [{"$divide": [parte, total]}, 100]}, 1]}, 0]}

@app.get("/consultas/top-conductores")
def top_conductores(desde: date, hasta: date, zona: Optional[str] = None):
    inicio, fin = rango(desde, hasta)
    pipeline = [
        {"$match": {"estado": {"$in": VISIBLES}, "fecha_creacion": {"$gte": inicio, "$lt": fin}}},
        {"$group": {"_id": "$id_conductor", "promedio": {"$avg": "$calificacion"}, "total_resenas": {"$sum": 1}}},
        {"$lookup": {"from": "usuarios", "localField": "_id", "foreignField": "_id", "as": "conductor"}},
        {"$unwind": "$conductor"},
    ]
    if zona:
        pipeline.append({"$match": {"conductor.zona": zona}})
    pipeline += [
        {"$sort": {"promedio": -1, "total_resenas": -1}},
        {"$limit": 10},
        {"$lookup": {"from": "recorridos", "let": {"id": "$_id"}, "as": "viajes", "pipeline": [
            {"$match": {"$expr": {"$and": [{"$eq": ["$id_conductor", "$$id"]},
                                           {"$gte": ["$fecha_hora_salida", inicio]},
                                           {"$lt": ["$fecha_hora_salida", fin]}]}}},
            {"$count": "n"}]}},
        {"$project": {"_id": 0, "id_conductor": "$_id", "nombre": "$conductor.nombre", "zona": "$conductor.zona",
                      "promedio": {"$round": ["$promedio", 2]}, "total_resenas": 1,
                      "viajes_completados": {"$ifNull": [{"$arrayElemAt": ["$viajes.n", 0]}, 0]}}},
    ]
    return list(db.resenas.aggregate(pipeline))

@app.get("/conductores/{id_conductor}/evolucion")
def evolucion_conductor(id_conductor: int, anio: int = Query(..., ge=2000, le=2100)):
    inicio, fin = rango(date(anio, 1, 1), date(anio, 12, 31))
    return list(db.resenas.aggregate([
        {"$match": {"id_conductor": id_conductor, "estado": {"$in": VISIBLES},
                    "fecha_creacion": {"$gte": inicio, "$lt": fin}}},
        {"$group": {"_id": {"$month": {"date": "$fecha_creacion", "timezone": TZ}},
                    "promedio": {"$avg": "$calificacion"}, "total_resenas": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
        {"$setWindowFields": {"sortBy": {"_id": 1},
                              "output": {"anterior": {"$shift": {"output": "$promedio", "by": -1}}}}},
        {"$project": {"_id": 0, "mes": "$_id", "promedio": {"$round": ["$promedio", 2]}, "total_resenas": 1,
                      "variacion": {"$cond": [{"$eq": ["$anterior", None]}, None,
                                              {"$round": [{"$subtract": ["$promedio", "$anterior"]}, 2]}]}}},
    ]))

@app.get("/consultas/universidad")
def perfil_universidad(universidad: str):
    return list(db.usuarios.aggregate([
        {"$match": {"universidad": universidad, "roles": "conductor", "resumen_conductor.total_resenas": {"$gt": 0}}},
        {"$lookup": {"from": "usuarios", "let": {"zona": "$zona"}, "as": "zonal", "pipeline": [
            {"$match": {"$expr": {"$and": [{"$eq": ["$zona", "$$zona"]}, {"$in": ["conductor", "$roles"]},
                                           {"$gt": ["$resumen_conductor.total_resenas", 0]}]}}},
            {"$group": {"_id": None,
                        "suma": {"$sum": {"$multiply": ["$resumen_conductor.promedio",
                                                        "$resumen_conductor.total_resenas"]}},
                        "total": {"$sum": "$resumen_conductor.total_resenas"}}}]}},
        {"$unwind": "$zonal"},
        {"$project": {"_id": 0, "id_conductor": "$_id", "nombre": 1, "zona": 1,
                      "promedio": "$resumen_conductor.promedio",
                      "total_resenas": "$resumen_conductor.total_resenas",
                      "pct_respondidas": porcentaje("$resumen_conductor.total_respondidas",
                                                    "$resumen_conductor.total_resenas"),
                      "promedio_zonal": {"$round": [{"$divide": ["$zonal.suma", "$zonal.total"]}, 2]}}},
        {"$addFields": {"debajo_promedio_zonal": {"$lt": ["$promedio", "$promedio_zonal"]}}},
        {"$sort": {"promedio": -1}},
    ]))

@app.get("/conductores/{id_conductor}/tablero")
def tablero_conductor(id_conductor: int, desde: date, hasta: date):
    inicio, fin = rango(desde, hasta)
    visible = {"$in": ["$estado", VISIBLES]}
    r = list(db.resenas.aggregate([
        {"$match": {"id_conductor": id_conductor, "fecha_creacion": {"$gte": inicio, "$lt": fin}}},
        {"$facet": {
            "indicadores": [
                {"$group": {"_id": None,
                    "promedio": {"$avg": {"$cond": [visible, "$calificacion", None]}},
                    "total_recibidas": {"$sum": 1},
                    "visibles": {"$sum": {"$cond": [visible, 1, 0]}},
                    "respondidas": {"$sum": {"$cond": [{"$and": [visible, TIENE_RESPUESTA]}, 1, 0]}},
                    "eliminadas": {"$sum": {"$cond": [{"$eq": ["$estado", "eliminada"]}, 1, 0]}}}},
                {"$project": {"_id": 0, "promedio": {"$round": ["$promedio", 2]}, "total_recibidas": 1,
                              "eliminadas": 1, "pct_respondidas": porcentaje("$respondidas", "$visibles")}}],
            "evolucion": [
                {"$match": {"estado": {"$in": VISIBLES}}},
                {"$group": {"_id": {"$dateToString": {"format": "%Y-%m", "date": "$fecha_creacion", "timezone": TZ}},
                            "promedio": {"$avg": "$calificacion"}, "total": {"$sum": 1}}},
                {"$sort": {"_id": 1}},
                {"$project": {"_id": 0, "mes": "$_id", "promedio": {"$round": ["$promedio", 2]}, "total": 1}}]}},
    ]))[0]
    vacio = {"promedio": None, "total_recibidas": 0, "eliminadas": 0, "pct_respondidas": 0}
    return {"indicadores": r["indicadores"][0] if r["indicadores"] else vacio, "evolucion": r["evolucion"]}

@app.get("/pasajeros/{id_pasajero}/tablero")
def tablero_pasajero(id_pasajero: int, desde: date, hasta: date):
    inicio, fin = rango(desde, hasta)
    r = list(db.usuarios.aggregate([
        {"$match": {"_id": id_pasajero}},
        {"$lookup": {"from": "resenas", "let": {"id": "$_id"}, "as": "escritas", "pipeline": [
            {"$match": {"$expr": {"$and": [{"$eq": ["$pasajero.id_estudiante", "$$id"]},
                                           {"$gte": ["$fecha_creacion", inicio]},
                                           {"$lt": ["$fecha_creacion", fin]}]},
                        "estado": {"$in": VISIBLES}}},
            {"$group": {"_id": None, "total": {"$sum": 1}, "promedio": {"$avg": "$calificacion"},
                        "con_respuesta": {"$sum": {"$cond": [TIENE_RESPUESTA, 1, 0]}}}}]}},
        {"$lookup": {"from": "calificaciones", "let": {"id": "$_id"}, "as": "recibidas", "pipeline": [
            {"$match": {"$expr": {"$and": [{"$eq": ["$id_pasajero", "$$id"]},
                                           {"$gte": ["$fecha_creacion", inicio]},
                                           {"$lt": ["$fecha_creacion", fin]}]}}},
            {"$group": {"_id": None, "total": {"$sum": 1}, "promedio": {"$avg": "$puntuacion"}}}]}},
        {"$project": {"_id": 0, "id_pasajero": "$_id", "nombre": 1,
                      "total_resenas_escritas": {"$ifNull": [{"$arrayElemAt": ["$escritas.total", 0]}, 0]},
                      "promedio_otorgado": {"$round": [{"$arrayElemAt": ["$escritas.promedio", 0]}, 2]},
                      "resenas_con_respuesta": {"$ifNull": [{"$arrayElemAt": ["$escritas.con_respuesta", 0]}, 0]},
                      "calificaciones_recibidas": {"$ifNull": [{"$arrayElemAt": ["$recibidas.total", 0]}, 0]},
                      "promedio_recibido": {"$round": [{"$arrayElemAt": ["$recibidas.promedio", 0]}, 2]}}},
    ]))
    if not r:
        raise HTTPException(404, "El pasajero no está sincronizado en MongoDB")
    return r[0]

@app.get("/conductores")
def listar_conductores():
    return list(db.usuarios.find({"roles": "conductor"},
                                 {"nombre": 1, "universidad": 1, "zona": 1, "resumen_conductor": 1}).sort("nombre", 1))

@app.get("/universidades")
def listar_universidades():
    return sorted(db.usuarios.distinct("universidad", {"roles": "conductor"}))

@app.get("/pasajeros/{id_pasajero}/recorridos")
def recorridos_pasajero(id_pasajero: int):
    return list(db.recorridos.aggregate([
        {"$match": {"pasajeros": id_pasajero}},
        {"$sort": {"fecha_hora_salida": -1}},
        {"$lookup": {"from": "usuarios", "localField": "id_conductor", "foreignField": "_id", "as": "c"}},
        {"$lookup": {"from": "resenas", "let": {"v": "$_id"}, "as": "r", "pipeline": [
            {"$match": {"$expr": {"$eq": ["$id_viaje", "$$v"]}, "pasajero.id_estudiante": id_pasajero}},
            {"$project": {"_id": 1}}]}},
        {"$project": {"id_viaje": "$_id", "_id": 0, "fecha_hora_salida": 1, "zona_origen": 1,
                      "conductor": {"$arrayElemAt": ["$c.nombre", 0]},
                      "ya_resenado": {"$gt": [{"$size": "$r"}, 0]}}},
    ]))

@app.get("/conductores/{id_conductor}/recorridos")
def recorridos_conductor(id_conductor: int):
    return list(db.recorridos.aggregate([
        {"$match": {"id_conductor": id_conductor}},
        {"$sort": {"fecha_hora_salida": -1}},
        {"$lookup": {"from": "usuarios", "localField": "pasajeros", "foreignField": "_id", "as": "ps"}},
        {"$lookup": {"from": "calificaciones", "localField": "_id", "foreignField": "id_viaje", "as": "cs"}},
        {"$project": {"id_viaje": "$_id", "_id": 0, "fecha_hora_salida": 1, "zona_origen": 1,
                      "pasajeros": {"$map": {"input": "$ps", "as": "p", "in": {
                          "id_estudiante": "$$p._id", "nombre": "$$p.nombre",
                          "puntuacion": {"$arrayElemAt": [
                              {"$map": {"input": {"$filter": {"input": "$cs", "as": "c",
                                                              "cond": {"$eq": ["$$c.id_pasajero", "$$p._id"]}}},
                                        "as": "c", "in": "$$c.puntuacion"}}, 0]}}}}}},
    ]))