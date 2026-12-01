CREATE OR REPLACE PROCEDURE sincronizar_mongo AS
  url   VARCHAR2(200) := 'https://CAMBIAR.onrender.com';
  resp  CLOB;
  n_est NUMBER := 0;
  n_via NUMBER := 0;

  PROCEDURE enviar(ruta VARCHAR2, cuerpo CLOB) IS
  BEGIN
    apex_web_service.clear_request_headers;
    apex_web_service.set_request_headers('Content-Type', 'application/json');
    resp := apex_web_service.make_rest_request(p_url => url || ruta, p_http_method => 'PUT', p_body => cuerpo);
    IF apex_web_service.g_status_code <> 200 THEN
      dbms_output.put_line('ERROR ' || ruta || ' -> ' || apex_web_service.g_status_code || ': ' || SUBSTR(resp, 1, 300));
    END IF;
  END;
BEGIN
  FOR e IN (
    SELECT id_estudiante,
           JSON_OBJECT(
             'nombre'      VALUE SUBSTR(nombre || ' ' || apellidos, 1, 131),
             'universidad' VALUE universidad,
             'zona'        VALUE zona,
             'roles'       VALUE CASE WHEN zona IS NOT NULL THEN JSON_ARRAY('conductor', 'pasajero')
                                      ELSE JSON_ARRAY('pasajero') END FORMAT JSON
             ABSENT ON NULL RETURNING CLOB) AS cuerpo
      FROM (SELECT es.*,
                   (SELECT p.localidad
                      FROM viajes v
                      JOIN vehiculos ve ON ve.placa = v.placa
                      JOIN paradas p ON p.id_viaje = v.id_viaje AND p.num_parada = 1
                     WHERE ve.id_estudiante = es.id_estudiante
                     GROUP BY p.localidad
                     ORDER BY COUNT(*) DESC, p.localidad
                     FETCH FIRST 1 ROW ONLY) AS zona
              FROM estudiantes es))
  LOOP
    enviar('/usuarios/' || e.id_estudiante, e.cuerpo);
    n_est := n_est + 1;
  END LOOP;

  FOR v IN (
    SELECT vi.id_viaje,
           JSON_OBJECT(
             'id_conductor'      VALUE ve.id_estudiante,
             'placa'             VALUE vi.placa,
             'fecha_hora_salida' VALUE TO_CHAR(vi.fecha_hora_salida, 'YYYY-MM-DD"T"HH24:MI:SS') || '-05:00',
             'zona_origen'       VALUE p.localidad,
             'pasajeros'         VALUE (SELECT JSON_ARRAYAGG(s.id_estudiante RETURNING CLOB)
                                          FROM solicitudes s
                                         WHERE s.id_viaje = vi.id_viaje AND s.estado_solicitud = 'Aceptada')
             RETURNING CLOB) AS cuerpo
      FROM viajes vi
      JOIN vehiculos ve ON ve.placa = vi.placa
      JOIN paradas p ON p.id_viaje = vi.id_viaje AND p.num_parada = 1
     WHERE vi.estado = 'Completado')
  LOOP
    enviar('/recorridos/' || v.id_viaje, REPLACE(v.cuerpo, '"pasajeros":null', '"pasajeros":[]'));
    n_via := n_via + 1;
  END LOOP;

  dbms_output.put_line('Estudiantes sincronizados: ' || n_est);
  dbms_output.put_line('Recorridos sincronizados: ' || n_via);
END;
/

BEGIN
  sincronizar_mongo;
END;
/