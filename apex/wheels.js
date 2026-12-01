(function () {
    "use strict";
  
    const API = "https://CAMBIAR.onrender.com";
  
    const ZONAS = ["Usaquén", "Chapinero", "Santa Fe", "San Cristóbal", "Usme", "Tunjuelito", "Bosa", "Kennedy",
      "Fontibón", "Engativá", "Suba", "Barrios Unidos", "Teusaquillo", "Los Mártires", "Antonio Nariño",
      "Puente Aranda", "La Candelaria", "Rafael Uribe Uribe", "Ciudad Bolívar", "Sumapaz"];
    const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  
    const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const fecha = d => d ? new Date(d).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "medium", timeStyle: "short" }) : "";
    const estrellas = n => "★".repeat(n || 0) + "☆".repeat(5 - (n || 0));
    const num = (x, d = 2) => (x === null || x === undefined) ? "—" : Number(x).toFixed(d);
    const local = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const hoy = () => local(new Date());
    const haceUnAnio = () => { const d = new Date(); d.setFullYear(d.getFullYear() - 1); return local(d); };
  
    async function api(metodo, ruta, cuerpo) {
      const r = await fetch(API + ruta, {
        method: metodo,
        headers: cuerpo ? { "Content-Type": "application/json" } : {},
        body: cuerpo ? JSON.stringify(cuerpo) : undefined
      });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok) {
        let msg = datos.detail || ("Error " + r.status);
        if (Array.isArray(msg)) msg = msg.map(e => e.msg).join("; ");
        throw new Error(msg);
      }
      return datos;
    }
  
    function aviso(texto, error) {
      if (window.apex && apex.message) {
        apex.message.clearErrors();
        if (error) apex.message.showErrors([{ type: "error", location: "page", message: texto, unsafe: false }]);
        else apex.message.showPageSuccess(texto);
      } else alert(texto);
    }
  
    async function intentar(fn, exito) {
      try { await fn(); if (exito) aviso(exito); }
      catch (e) { aviso(e.message, true); }
    }
  
    function tabla(columnas, filas, vacio) {
      if (!filas.length) return `<p class="wa-vacio">${esc(vacio || "No hay datos.")}</p>`;
      return `<div class="wa-scroll"><table class="wa-tabla"><thead><tr>${columnas.map(c => `<th>${esc(c.t)}</th>`).join("")}</tr></thead>
        <tbody>${filas.map(f => `<tr>${columnas.map(c => `<td class="${c.cls || ""}">${c.html ? c.html(f) : esc(c.v(f))}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
  
    function grafica(puntos, titulo) {
      if (!puntos.length) return `<p class="wa-vacio">No hay reseñas en ese período.</p>`;
      const W = 680, H = 250, m = { l: 44, r: 34, t: 22, b: 32 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b;
      const x = i => m.l + (puntos.length === 1 ? iw / 2 : i * iw / (puntos.length - 1));
      const y = v => m.t + ih - (v / 5) * ih;
      const lineas = [1, 2, 3, 4, 5].map(v => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="wa-grid"/>
        <text x="${m.l - 8}" y="${y(v) + 4}" class="wa-eje" text-anchor="end">${v}</text>`).join("");
      const camino = puntos.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.y)}`).join(" ");
      const marcas = puntos.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.y)}" r="4" class="wa-punto"><title>${esc(p.x)}: ${num(p.y)}</title></circle>
        <text x="${x(i)}" y="${H - 10}" class="wa-eje" text-anchor="middle">${esc(p.x)}</text>
        <text x="${x(i)}" y="${y(p.y) - 9}" class="wa-valor" text-anchor="middle">${num(p.y)}</text>`).join("");
      return `<figure class="wa-fig"><figcaption>${esc(titulo)}</figcaption>
        <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(titulo)}">${lineas}<path d="${camino}" class="wa-linea"/>${marcas}</svg></figure>`;
    }
  
    const kpi = (etiqueta, valor) => `<div class="wa-kpi"><span>${esc(etiqueta)}</span><strong>${esc(valor)}</strong></div>`;
    const opciones = (lista, valor, texto, sel) => lista.map(o => `<option value="${esc(valor(o))}" ${String(valor(o)) === String(sel) ? "selected" : ""}>${esc(texto(o))}</option>`).join("");
    const selectEstrellas = (nombre, sel) => `<select name="${nombre}">${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${n === sel ? "selected" : ""}>${n} – ${estrellas(n)}</option>`).join("")}</select>`;
  
    async function vistaResenar(el, yo) {
      const [recorridos, historial] = await Promise.all([api("GET", `/pasajeros/${yo}/recorridos`), api("GET", `/pasajeros/${yo}/resenas`)]);
      const pendientes = recorridos.filter(r => !r.ya_resenado);
      el.innerHTML = `
        <h3>Nueva reseña (RF1)</h3>
        ${pendientes.length ? `<form class="wa-form" data-accion="crear">
          <label>Recorrido completado<select name="id_viaje">${opciones(pendientes, r => r.id_viaje,
            r => `#${r.id_viaje} · ${fecha(r.fecha_hora_salida)} · ${r.conductor} · ${r.zona_origen}`)}</select></label>
          <label>Calificación${selectEstrellas("calificacion", 5)}</label>
          <label class="wa-ancho">Comentario<textarea name="comentario" maxlength="1000" required></textarea></label>
          <button class="t-Button t-Button--hot">Publicar reseña</button></form>`
          : `<p class="wa-vacio">No tienes recorridos completados pendientes por reseñar.</p>`}
        <h3>Mis reseñas (RF5)</h3>
        ${tabla([
          { t: "Fecha", v: r => fecha(r.fecha_creacion) },
          { t: "Conductor", v: r => r.conductor },
          { t: "Calificación", v: r => estrellas(r.calificacion), cls: "wa-estrellas" },
          { t: "Comentario", html: r => esc(r.comentario) + (r.fecha_edicion ? ` <em class="wa-nota">(editada ${esc(fecha(r.fecha_edicion))})</em>` : "") },
          { t: "Estado", html: r => `<span class="wa-estado wa-${esc(r.estado)}">${esc(r.estado)}</span>` },
          { t: "Respuesta del conductor", v: r => r.respuesta ? r.respuesta.texto : "—" },
          { t: "", html: r => r.estado === "eliminada" ? "" :
              `<button class="t-Button t-Button--small" data-accion="editar" data-id="${r._id}">Editar</button>
               <button class="t-Button t-Button--small t-Button--danger" data-accion="eliminar" data-id="${r._id}">Eliminar</button>` }
        ], historial, "Todavía no has escrito reseñas.")}`;
  
      const porId = Object.fromEntries(historial.map(r => [r._id, r]));
      el.onsubmit = e => {
        e.preventDefault();
        const f = new FormData(e.target);
        if (e.target.dataset.accion === "crear")
          intentar(async () => {
            await api("POST", "/resenas", { id_viaje: +f.get("id_viaje"), id_pasajero: yo, calificacion: +f.get("calificacion"), comentario: f.get("comentario") });
            await vistaResenar(el, yo);
          }, "Reseña publicada");
        if (e.target.dataset.accion === "guardar")
          intentar(async () => {
            await api("PUT", `/resenas/${e.target.dataset.id}`, { id_pasajero: yo, calificacion: +f.get("calificacion"), comentario: f.get("comentario") });
            await vistaResenar(el, yo);
          }, "Reseña actualizada");
      };
      el.onclick = e => {
        const b = e.target.closest("button[data-accion]"); if (!b || !b.dataset.id) return;
        const id = b.dataset.id;
        if (b.dataset.accion === "editar") {
          const r = porId[id];
          b.closest("tr").insertAdjacentHTML("afterend", `<tr><td colspan="7"><form class="wa-form" data-accion="guardar" data-id="${id}">
            <label>Calificación${selectEstrellas("calificacion", r.calificacion)}</label>
            <label class="wa-ancho">Comentario<textarea name="comentario" maxlength="1000" required>${esc(r.comentario)}</textarea></label>
            <button class="t-Button t-Button--hot">Guardar cambios</button></form></td></tr>`);
          b.disabled = true;
        }
        if (b.dataset.accion === "eliminar" && confirm("¿Eliminar esta reseña?"))
          intentar(async () => { await api("DELETE", `/resenas/${id}?id_pasajero=${yo}`); await vistaResenar(el, yo); }, "Reseña eliminada");
      };
    }
  
    async function vistaResenasConductor(el) {
      const conductores = await api("GET", "/conductores");
      const estado = { id: conductores[0]?._id, orden: "fecha", pagina: 1, tamano: 5 };
      el.innerHTML = `<form class="wa-form wa-filtros">
          <label>Conductor<select name="id">${opciones(conductores, c => c._id, c => `${c.nombre} (${c.universidad})`)}</select></label>
          <label>Ordenar por<select name="orden"><option value="fecha">Más recientes</option><option value="utilidad">Más útiles</option></select></label>
        </form><div class="wa-res"></div>`;
      const res = el.querySelector(".wa-res");
      async function cargar() {
        const d = await api("GET", `/conductores/${estado.id}/resenas?orden=${estado.orden}&pagina=${estado.pagina}&tamano=${estado.tamano}`);
        const paginas = Math.max(1, Math.ceil(d.total / estado.tamano));
        const p = d.perfil || {}, rc = p.resumen_conductor || {};
        res.innerHTML = `<div class="wa-kpis">${kpi("Calificación promedio", num(rc.promedio))}${kpi("Reseñas", rc.total_resenas ?? 0)}${kpi("Zona", p.zona || "—")}</div>
          ${d.resenas.map(r => `<article class="wa-resena">
            <header><span class="wa-estrellas">${estrellas(r.calificacion)}</span> <strong>${esc(r.pasajero.nombre)}</strong>
              <span class="wa-nota">${esc(fecha(r.fecha_creacion))} · ${r.votos_utiles} votos útiles${r.estado === "destacada" ? " · ⭐ destacada" : ""}</span></header>
            <p>${esc(r.comentario)}</p>
            ${r.respuesta ? `<blockquote><strong>Respuesta del conductor:</strong> ${esc(r.respuesta.texto)}</blockquote>` : ""}
          </article>`).join("") || `<p class="wa-vacio">Este conductor aún no tiene reseñas.</p>`}
          <div class="wa-paginas"><button class="t-Button" data-p="-1" ${estado.pagina <= 1 ? "disabled" : ""}>‹ Anterior</button>
            <span>Página ${estado.pagina} de ${paginas} (${d.total} reseñas)</span>
            <button class="t-Button" data-p="1" ${estado.pagina >= paginas ? "disabled" : ""}>Siguiente ›</button></div>`;
      }
      el.onchange = e => { estado[e.target.name] = e.target.value; estado.pagina = 1; intentar(cargar); };
      el.onclick = e => { const b = e.target.closest("button[data-p]"); if (b) { estado.pagina += +b.dataset.p; intentar(cargar); } };
      await cargar();
    }
  
    async function vistaRecibidas(el, yo, orden = "fecha") {
      const lista = await api("GET", `/conductores/${yo}/resenas/recibidas?orden=${orden}`);
      el.innerHTML = `<form class="wa-form wa-filtros"><label>Ordenar por<select name="orden">
          <option value="fecha" ${orden === "fecha" ? "selected" : ""}>Fecha</option>
          <option value="calificacion" ${orden === "calificacion" ? "selected" : ""}>Calificación</option></select></label></form>
        ${lista.map(r => `<article class="wa-resena wa-${esc(r.estado)}" data-id="${r._id}">
          <header><span class="wa-estrellas">${estrellas(r.calificacion)}</span> <strong>${esc(r.pasajero.nombre)}</strong>
            <span class="wa-nota">${esc(fecha(r.fecha_creacion))} · recorrido #${r.id_viaje}</span>
            <span class="wa-estado wa-${esc(r.estado)}">${esc(r.estado)}</span></header>
          <p>${esc(r.comentario)}</p>
          ${r.respuesta ? `<blockquote><strong>Tu respuesta:</strong> ${esc(r.respuesta.texto)}</blockquote>` : ""}
          ${r.estado === "eliminada" ? `<p class="wa-nota">Eliminada por el ${esc(r.eliminacion.por)} el ${esc(fecha(r.eliminacion.fecha))}${r.eliminacion.motivo ? " – " + esc(r.eliminacion.motivo) : ""}</p>` : `
          <form class="wa-form" data-accion="responder">
            <label class="wa-ancho">${r.respuesta ? "Editar respuesta" : "Responder públicamente (RF7)"}<textarea name="texto" maxlength="1000" required>${r.respuesta ? esc(r.respuesta.texto) : ""}</textarea></label>
            <button class="t-Button t-Button--hot">Guardar respuesta</button>
            <button type="button" class="t-Button" data-accion="destacar" data-valor="${r.estado !== "destacada"}">${r.estado === "destacada" ? "Quitar destacada" : "Destacar"}</button>
            <button type="button" class="t-Button t-Button--danger" data-accion="eliminar">Eliminar (RF8)</button>
          </form>`}
        </article>`).join("") || `<p class="wa-vacio">Todavía no has recibido reseñas.</p>`}`;
      const recargar = () => vistaRecibidas(el, yo, el.querySelector("[name=orden]").value);
      el.onchange = e => { if (e.target.name === "orden") intentar(recargar); };
      el.onsubmit = e => {
        e.preventDefault();
        const id = e.target.closest("article").dataset.id, texto = new FormData(e.target).get("texto");
        intentar(async () => { await api("PUT", `/resenas/${id}/respuesta`, { id_conductor: yo, texto }); await recargar(); }, "Respuesta guardada");
      };
      el.onclick = e => {
        const b = e.target.closest("button[type=button]"); if (!b) return;
        const id = b.closest("article").dataset.id;
        if (b.dataset.accion === "destacar")
          intentar(async () => { await api("PUT", `/resenas/${id}/destacada?id_conductor=${yo}&destacada=${b.dataset.valor}`); await recargar(); }, "Reseña actualizada");
        if (b.dataset.accion === "eliminar") {
          const motivo = prompt("Motivo de la eliminación (opcional):");
          if (motivo === null) return;
          intentar(async () => { await api("POST", `/resenas/${id}/eliminacion`, { id_conductor: yo, motivo: motivo || null }); await recargar(); }, "Reseña eliminada");
        }
      };
    }
  
    async function vistaCalificar(el, yo) {
      const recorridos = await api("GET", `/conductores/${yo}/recorridos`);
      el.innerHTML = recorridos.map(r => `<article class="wa-resena"><header><strong>Recorrido #${r.id_viaje}</strong>
          <span class="wa-nota">${esc(fecha(r.fecha_hora_salida))} · ${esc(r.zona_origen)}</span></header>
          ${r.pasajeros.map(p => `<div class="wa-pasajero"><span>${esc(p.nombre)}</span>
            ${p.puntuacion ? `<span class="wa-estrellas">${estrellas(p.puntuacion)}</span><span class="wa-nota">ya calificado</span>`
              : `<form class="wa-form wa-linea-form" data-viaje="${r.id_viaje}" data-pasajero="${p.id_estudiante}">
                  ${selectEstrellas("puntuacion", 5)}
                  <input name="comentario" maxlength="280" placeholder="Comentario breve (opcional)">
                  <button class="t-Button t-Button--hot t-Button--small">Calificar</button></form>`}</div>`).join("")}
        </article>`).join("") || `<p class="wa-vacio">No tienes recorridos completados.</p>`;
      el.onsubmit = e => {
        e.preventDefault();
        const f = new FormData(e.target), d = e.target.dataset;
        intentar(async () => {
          await api("POST", "/calificaciones", { id_viaje: +d.viaje, id_conductor: yo, id_pasajero: +d.pasajero,
            puntuacion: +f.get("puntuacion"), comentario: f.get("comentario") || null });
          await vistaCalificar(el, yo);
        }, "Calificación registrada");
      };
    }
  
    async function vistaConsultas(el, yo) {
      const [conductores, universidades] = await Promise.all([api("GET", "/conductores"), api("GET", "/universidades")]);
      const anio = new Date().getFullYear();
      el.innerHTML = `
        <section><h3>RFC1 – Top 10 conductores por calificación</h3>
          <form class="wa-form wa-filtros" data-q="rfc1">
            <label>Desde<input type="date" name="desde" value="${haceUnAnio()}" required></label>
            <label>Hasta<input type="date" name="hasta" value="${hoy()}" required></label>
            <label>Zona de origen<select name="zona"><option value="">Todas</option>${opciones(ZONAS, z => z, z => z)}</select></label>
            <button class="t-Button t-Button--hot">Consultar</button></form><div class="wa-res"></div></section>
        <section><h3>RFC2 – Evolución de la reputación de un conductor</h3>
          <form class="wa-form wa-filtros" data-q="rfc2">
            <label>Conductor<select name="id">${opciones(conductores, c => c._id, c => `${c.nombre} (${c.universidad})`, yo)}</select></label>
            <label>Año<input type="number" name="anio" value="${anio}" min="2020" max="${anio}" required></label>
            <button class="t-Button t-Button--hot">Consultar</button></form><div class="wa-res"></div></section>
        <section><h3>RFC3 – Perfil comparativo por universidad</h3>
          <form class="wa-form wa-filtros" data-q="rfc3">
            <label>Universidad<select name="universidad">${opciones(universidades, u => u, u => u)}</select></label>
            <button class="t-Button t-Button--hot">Consultar</button></form><div class="wa-res"></div></section>`;
      const consultas = {
        async rfc1(f, res) {
          const q = new URLSearchParams({ desde: f.get("desde"), hasta: f.get("hasta") });
          if (f.get("zona")) q.set("zona", f.get("zona"));
          const d = await api("GET", "/consultas/top-conductores?" + q);
          res.innerHTML = tabla([
            { t: "#", v: r => d.indexOf(r) + 1 }, { t: "Conductor", v: r => r.nombre }, { t: "Zona", v: r => r.zona },
            { t: "Calificación promedio", v: r => num(r.promedio), cls: "wa-num" }, { t: "Reseñas recibidas", v: r => r.total_resenas, cls: "wa-num" },
            { t: "Viajes completados", v: r => r.viajes_completados, cls: "wa-num" }], d, "No hay reseñas en ese período.");
        },
        async rfc2(f, res) {
          const d = await api("GET", `/conductores/${f.get("id")}/evolucion?anio=${f.get("anio")}`);
          res.innerHTML = grafica(d.map(m => ({ x: MESES[m.mes - 1], y: m.promedio })), "Calificación promedio por mes (escala 1 a 5)") +
            tabla([{ t: "Mes", v: m => MESES[m.mes - 1] }, { t: "Promedio", v: m => num(m.promedio), cls: "wa-num" },
              { t: "Reseñas", v: m => m.total_resenas, cls: "wa-num" },
              { t: "Variación vs. mes anterior", html: m => m.variacion === null ? "—" :
                  `<span class="${m.variacion >= 0 ? "wa-sube" : "wa-baja"}">${m.variacion >= 0 ? "▲ +" : "▼ "}${num(m.variacion)}</span>`, cls: "wa-num" }], d, "");
        },
        async rfc3(f, res) {
          const d = await api("GET", "/consultas/universidad?universidad=" + encodeURIComponent(f.get("universidad")));
          res.innerHTML = tabla([
            { t: "Conductor", v: r => r.nombre }, { t: "Zona", v: r => r.zona },
            { t: "Calificación promedio", v: r => num(r.promedio), cls: "wa-num" }, { t: "Promedio de su zona", v: r => num(r.promedio_zonal), cls: "wa-num" },
            { t: "Reseñas", v: r => r.total_resenas, cls: "wa-num" }, { t: "% con respuesta", v: r => num(r.pct_respondidas, 1) + " %", cls: "wa-num" },
            { t: "Frente a su zona", html: r => r.debajo_promedio_zonal ? `<span class="wa-baja">▼ Por debajo</span>` : `<span class="wa-sube">▲ Igual o por encima</span>` }],
            d, "Esa universidad no tiene conductores activos.");
        }
      };
      el.onsubmit = e => {
        e.preventDefault();
        const res = e.target.nextElementSibling;
        intentar(() => consultas[e.target.dataset.q](new FormData(e.target), res));
      };
    }
  
    async function vistaTablero(el, yo, tipo) {
      el.innerHTML = `<form class="wa-form wa-filtros">
          <label>Desde<input type="date" name="desde" value="${haceUnAnio()}" required></label>
          <label>Hasta<input type="date" name="hasta" value="${hoy()}" required></label>
          <button class="t-Button t-Button--hot">Actualizar</button></form><div class="wa-res"></div>`;
      const res = el.querySelector(".wa-res");
      async function cargar() {
        const f = new FormData(el.querySelector("form"));
        const q = `?desde=${f.get("desde")}&hasta=${f.get("hasta")}`;
        if (tipo === "conductor") {
          const d = await api("GET", `/conductores/${yo}/tablero${q}`), i = d.indicadores;
          res.innerHTML = `<div class="wa-kpis">${kpi("Calificación promedio", num(i.promedio))}${kpi("Reseñas recibidas", i.total_recibidas)}
            ${kpi("% respondidas", num(i.pct_respondidas, 1) + " %")}${kpi("Reseñas eliminadas", i.eliminadas)}</div>
            ${grafica(d.evolucion.map(m => ({ x: MESES[+m.mes.slice(5) - 1] + " " + m.mes.slice(2, 4), y: m.promedio })), "Evolución de tu calificación promedio por mes")}`;
        } else {
          const d = await api("GET", `/pasajeros/${yo}/tablero${q}`);
          res.innerHTML = `<div class="wa-kpis">${kpi("Reseñas escritas", d.total_resenas_escritas)}${kpi("Promedio que has otorgado", num(d.promedio_otorgado))}
            ${kpi("Reseñas con respuesta", d.resenas_con_respuesta)}${kpi("Promedio que has recibido", num(d.promedio_recibido))}
            ${kpi("Calificaciones recibidas", d.calificaciones_recibidas)}</div>`;
        }
      }
      el.onsubmit = e => { e.preventDefault(); intentar(cargar); };
      await cargar();
    }
  
    const VISTAS = {
      "resenar": vistaResenar,
      "resenas-conductor": vistaResenasConductor,
      "recibidas": (el, yo) => vistaRecibidas(el, yo),
      "calificar": vistaCalificar,
      "consultas": vistaConsultas,
      "tablero-conductor": (el, yo) => vistaTablero(el, yo, "conductor"),
      "tablero-pasajero": (el, yo) => vistaTablero(el, yo, "pasajero")
    };
  
    const CSS = `
    .wa{--wa-borde:#d6d6d6;--wa-suave:#f5f5f5;--wa-acento:#0572ce;--wa-texto:#262626;--wa-tenue:#6b6b6b;color:var(--wa-texto);font-size:14px}
    .wa h3{margin:18px 0 8px;font-size:16px}
    .wa-form{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:flex-end;margin:6px 0 12px}
    .wa-form label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--wa-tenue)}
    .wa-form .wa-ancho{flex:1 1 100%}
    .wa-form select,.wa-form input,.wa-form textarea{font:inherit;color:var(--wa-texto);padding:6px 8px;border:1px solid var(--wa-borde);border-radius:4px;background:#fff;min-width:160px}
    .wa-form textarea{min-height:64px;width:100%;box-sizing:border-box}
    .wa-linea-form{margin:0}
    .wa-scroll{overflow-x:auto}
    .wa-tabla{border-collapse:collapse;width:100%;margin:6px 0 14px}
    .wa-tabla th,.wa-tabla td{border-bottom:1px solid var(--wa-borde);padding:7px 9px;text-align:left;vertical-align:top}
    .wa-tabla th{background:var(--wa-suave);font-weight:600;font-size:12px}
    .wa-num{text-align:right !important;font-variant-numeric:tabular-nums}
    .wa-estrellas{color:#c98a00;letter-spacing:1px;white-space:nowrap}
    .wa-nota{color:var(--wa-tenue);font-size:12px}
    .wa-vacio{color:var(--wa-tenue);font-style:italic}
    .wa-estado{font-size:11px;padding:2px 8px;border-radius:10px;background:var(--wa-suave);margin-left:6px}
    .wa-publicada{background:#e6f2ea} .wa-estado.wa-destacada{background:#fff3cd} .wa-estado.wa-eliminada{background:#f8e1e1}
    article.wa-eliminada{opacity:.65}
    .wa-resena{border:1px solid var(--wa-borde);border-radius:6px;padding:10px 14px;margin:0 0 10px}
    .wa-resena header{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
    .wa-resena p{margin:6px 0}
    .wa-resena blockquote{margin:6px 0;padding:6px 10px;border-left:3px solid var(--wa-acento);background:var(--wa-suave)}
    .wa-pasajero{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:6px 0;border-top:1px dashed var(--wa-borde)}
    .wa-pasajero>span:first-child{min-width:200px}
    .wa-paginas{display:flex;gap:12px;align-items:center;justify-content:center;margin:8px 0}
    .wa-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:8px 0 14px}
    .wa-kpi{border:1px solid var(--wa-borde);border-radius:6px;padding:10px 12px}
    .wa-kpi span{display:block;font-size:12px;color:var(--wa-tenue)} .wa-kpi strong{font-size:24px}
    .wa-fig{margin:6px 0 14px} .wa-fig figcaption{font-size:12px;color:var(--wa-tenue);margin-bottom:4px}
    .wa-fig svg{width:100%;max-width:720px;height:auto}
    .wa-grid{stroke:#e5e5e5} .wa-eje{font-size:11px;fill:var(--wa-tenue)} .wa-valor{font-size:11px;fill:var(--wa-texto)}
    .wa-linea{fill:none;stroke:var(--wa-acento);stroke-width:2.5} .wa-punto{fill:var(--wa-acento)}
    .wa-sube{color:#1e7d3a} .wa-baja{color:#b3261e}
    .wa section{margin-bottom:22px}`;
  
    function iniciar() {
      if (!document.getElementById("wa-css")) {
        const s = document.createElement("style"); s.id = "wa-css"; s.textContent = CSS; document.head.appendChild(s);
      }
      document.querySelectorAll(".wa[data-vista]").forEach(el => {
        const yo = parseInt(el.dataset.usuario, 10);
        const vista = VISTAS[el.dataset.vista];
        if (!vista) { el.textContent = "Vista desconocida: " + el.dataset.vista; return; }
        if (!yo && el.dataset.vista !== "resenas-conductor") { el.innerHTML = `<p class="wa-vacio">Inicia sesión para ver esta página.</p>`; return; }
        el.innerHTML = `<p class="wa-vacio">Cargando…</p>`;
        vista(el, yo).catch(e => { el.innerHTML = `<p class="wa-baja">No se pudo conectar con la API: ${esc(e.message)}</p>`; });
      });
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
  })();