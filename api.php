<?php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
require_once 'db.php';

$archivoBackup = __DIR__ . '/backup_pedidos.json';

function parseCoord($val) {
    if ($val === null || $val === '') {
        return null;
    }
    $clean = str_replace(',', '.', trim((string)$val));
    return is_numeric($clean) ? (float)$clean : null;
}

function guardarBackupJSON($pdo, $ruta) {
    $backup = [
        'cocina'       => $pdo->query("SELECT * FROM config_mapa WHERE id = 1")->fetch() ?: [
            'id' => 1, 'cocina_lat' => 3.4516, 'cocina_lng' => -76.5320,
            'modo_fin' => 'cocina', 'fin_lat' => null, 'fin_lng' => null
        ],
        'finanzas'     => $pdo->query("SELECT * FROM config_finanzas WHERE id = 1")->fetch() ?: [
            'id' => 1, 'precio_venta_base' => 25000, 'retail_objetivo' => 40,
            'gasto_agua' => 0, 'gasto_luz' => 0, 'gasto_gas' => 0, 'gasto_otros' => 0
        ],
        'ingredientes' => $pdo->query("SELECT * FROM costos_ingredientes ORDER BY id ASC")->fetchAll(),
        'jornadas'     => $pdo->query("SELECT * FROM jornadas ORDER BY id ASC")->fetchAll(),
        'pedidos'      => $pdo->query("SELECT * FROM pedidos ORDER BY id ASC")->fetchAll(),
    ];
    file_put_contents($ruta, json_encode($backup, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
}

function restaurarDesdeJSON($pdo, $ruta, $forzar = false) {
    if (!file_exists($ruta)) return 0;
    $raw = json_decode(file_get_contents($ruta), true);
    if (!is_array($raw) || count($raw) === 0) return 0;

    $totalPedidos = (int)$pdo->query("SELECT COUNT(*) FROM pedidos")->fetchColumn();
    $totalJornadas = (int)$pdo->query("SELECT COUNT(*) FROM jornadas")->fetchColumn();
    if (($totalPedidos > 0 || $totalJornadas > 0) && !$forzar) return 0;

    $esNuevo = isset($raw['pedidos']) && is_array($raw['pedidos']);
    $listaPedidos = $esNuevo ? $raw['pedidos'] : $raw;
    $listaJornadas = ($esNuevo && isset($raw['jornadas']) && is_array($raw['jornadas'])) ? $raw['jornadas'] : [];
    $listaIngredientes = ($esNuevo && isset($raw['ingredientes']) && is_array($raw['ingredientes'])) ? $raw['ingredientes'] : [];
    $cocinaData = ($esNuevo && isset($raw['cocina']) && is_array($raw['cocina'])) ? $raw['cocina'] : null;
    $finanzasData = ($esNuevo && isset($raw['finanzas']) && is_array($raw['finanzas'])) ? $raw['finanzas'] : null;

    $pdo->beginTransaction();
    if ($forzar) {
        $pdo->exec("DELETE FROM pedidos");
        $pdo->exec("DELETE FROM jornadas");
        $pdo->exec("DELETE FROM costos_ingredientes");
    }

    if ($cocinaData && isset($cocinaData['cocina_lat'], $cocinaData['cocina_lng'])) {
        $modoFin = in_array($cocinaData['modo_fin'] ?? 'cocina', ['ninguno', 'cocina', 'personalizado'], true)
            ? ($cocinaData['modo_fin'] ?? 'cocina')
            : 'cocina';
        $stmtC = $pdo->prepare("
            INSERT INTO config_mapa (id, cocina_lat, cocina_lng, modo_fin, fin_lat, fin_lng)
            VALUES (1, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                cocina_lat = VALUES(cocina_lat),
                cocina_lng = VALUES(cocina_lng),
                modo_fin   = VALUES(modo_fin),
                fin_lat    = VALUES(fin_lat),
                fin_lng    = VALUES(fin_lng)
        ");
        $stmtC->execute([
            (float)$cocinaData['cocina_lat'],
            (float)$cocinaData['cocina_lng'],
            $modoFin,
            parseCoord($cocinaData['fin_lat'] ?? null),
            parseCoord($cocinaData['fin_lng'] ?? null)
        ]);
    }

    if ($finanzasData) {
        $stmtF = $pdo->prepare("
            INSERT INTO config_finanzas (id, precio_venta_base, retail_objetivo, gasto_agua, gasto_luz, gasto_gas, gasto_otros)
            VALUES (1, ?, ?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                precio_venta_base = VALUES(precio_venta_base),
                retail_objetivo   = VALUES(retail_objetivo),
                gasto_agua        = VALUES(gasto_agua),
                gasto_luz         = VALUES(gasto_luz),
                gasto_gas         = VALUES(gasto_gas),
                gasto_otros       = VALUES(gasto_otros)
        ");
        $stmtF->execute([
            max(0, (float)($finanzasData['precio_venta_base'] ?? 25000)),
            max(0, min(95, (float)($finanzasData['retail_objetivo'] ?? 40))),
            max(0, (float)($finanzasData['gasto_agua'] ?? 0)),
            max(0, (float)($finanzasData['gasto_luz'] ?? 0)),
            max(0, (float)($finanzasData['gasto_gas'] ?? 0)),
            max(0, (float)($finanzasData['gasto_otros'] ?? 0))
        ]);
    }

    if (count($listaIngredientes) > 0) {
        $stmtI = $pdo->prepare("INSERT IGNORE INTO costos_ingredientes (id, categoria, nombre, costo_unitario, creado_en) VALUES (?, ?, ?, ?, ?)");
        foreach ($listaIngredientes as $ing) {
            $cat = in_array($ing['categoria'] ?? 'ingrediente', ['ingrediente', 'empaque'], true)
                ? ($ing['categoria'] ?? 'ingrediente')
                : 'ingrediente';
            $stmtI->execute([
                (int)$ing['id'],
                $cat,
                $ing['nombre'] ?? 'Insumo',
                max(0, (float)($ing['costo_unitario'] ?? 0)),
                $ing['creado_en'] ?? date('Y-m-d H:i:s')
            ]);
        }
    }

    if (count($listaJornadas) > 0) {
        $stmtJ = $pdo->prepare("INSERT IGNORE INTO jornadas (id, fecha, horario, actividad, creado_en) VALUES (?, ?, ?, ?, ?)");
        foreach ($listaJornadas as $j) {
            $stmtJ->execute([
                (int)$j['id'],
                $j['fecha'] ?? date('Y-m-d'),
                $j['horario'] ?? '6:30 PM - 8:30 PM',
                $j['actividad'] ?? 'Hamburguesas',
                $j['creado_en'] ?? date('Y-m-d H:i:s')
            ]);
        }
    }

    if (count($listaPedidos) > 0) {
        $stmtP = $pdo->prepare("
            INSERT IGNORE INTO pedidos (
                id, cliente_nombre, telefono, barrio, direccion, latitud, longitud,
                cantidad, precio_unitario, total, pagado, metodo_pago, observaciones,
                comprobante, entregado, orden_ruta, jornada_id, fecha_pedido, creado_en
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        foreach ($listaPedidos as $p) {
            $stmtP->execute([
                (int)$p['id'],
                $p['cliente_nombre'],
                $p['telefono'] ?? '',
                $p['barrio'],
                $p['direccion'],
                parseCoord($p['latitud'] ?? null),
                parseCoord($p['longitud'] ?? null),
                (int)($p['cantidad'] ?? 1),
                (float)($p['precio_unitario'] ?? 25000),
                (float)($p['total'] ?? 25000),
                (int)($p['pagado'] ?? 0),
                $p['metodo_pago'] ?? 'Pendiente',
                $p['observaciones'] ?? '',
                $p['comprobante'] ?? null,
                (int)($p['entregado'] ?? 0),
                (isset($p['orden_ruta']) && $p['orden_ruta'] !== '') ? (int)$p['orden_ruta'] : null,
                (isset($p['jornada_id']) && $p['jornada_id'] !== '') ? (int)$p['jornada_id'] : null,
                $p['fecha_pedido'] ?? date('Y-m-d'),
                $p['creado_en'] ?? date('Y-m-d H:i:s')
            ]);
        }
    }

    $pdo->commit();
    return count($listaPedidos);
}

$action = $_GET['action'] ?? '';
$rawBody = file_get_contents('php://input');
$input = json_decode($rawBody, true);
if (!is_array($input)) {
    $input = [];
}

try {
    switch ($action) {
        case 'restaurar_backup':
            $restaurados = restaurarDesdeJSON($pdo, $archivoBackup, true);
            echo json_encode(['ok' => true, 'mensaje' => "Se restauraron $restaurados pedidos desde backup_pedidos.json."]);
            break;

        case 'get_cocina':
            restaurarDesdeJSON($pdo, $archivoBackup, false);
            $stmt = $pdo->query("SELECT cocina_lat AS lat, cocina_lng AS lng, modo_fin, fin_lat, fin_lng FROM config_mapa WHERE id = 1");
            $row = $stmt->fetch();
            if (!$row) {
                $row = ['lat' => 3.4516, 'lng' => -76.5320, 'modo_fin' => 'cocina', 'fin_lat' => null, 'fin_lng' => null];
            }
            echo json_encode(['ok' => true, 'data' => [
                'lat'      => (float)$row['lat'],
                'lng'      => (float)$row['lng'],
                'modo_fin' => $row['modo_fin'] ?? 'cocina',
                'fin_lat'  => $row['fin_lat'] !== null ? (float)$row['fin_lat'] : null,
                'fin_lng'  => $row['fin_lng'] !== null ? (float)$row['fin_lng'] : null
            ]]);
            break;

        case 'save_cocina':
            $lat = parseCoord($input['lat'] ?? null);
            $lng = parseCoord($input['lng'] ?? null);
            if ($lat === null || $lng === null) {
                throw new Exception('Coordenadas de cocina inválidas.');
            }
            $stmt = $pdo->prepare("
                INSERT INTO config_mapa (id, cocina_lat, cocina_lng) VALUES (1, ?, ?)
                ON DUPLICATE KEY UPDATE cocina_lat = VALUES(cocina_lat), cocina_lng = VALUES(cocina_lng)
            ");
            $stmt->execute([$lat, $lng]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'data' => ['lat' => $lat, 'lng' => $lng]]);
            break;

        case 'save_fin':
            $modoFin = in_array($input['modo_fin'] ?? 'cocina', ['ninguno', 'cocina', 'personalizado'], true)
                ? $input['modo_fin']
                : 'cocina';
            $finLat = parseCoord($input['fin_lat'] ?? null);
            $finLng = parseCoord($input['fin_lng'] ?? null);
            $stmt = $pdo->prepare("
                UPDATE config_mapa
                SET modo_fin = ?, fin_lat = ?, fin_lng = ?
                WHERE id = 1
            ");
            $stmt->execute([$modoFin, $finLat, $finLng]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'data' => [
                'modo_fin' => $modoFin,
                'fin_lat'  => $finLat,
                'fin_lng'  => $finLng
            ]]);
            break;

        case 'get_finanzas':
            $stmt = $pdo->query("SELECT * FROM config_finanzas WHERE id = 1");
            $row = $stmt->fetch();
            if (!$row) {
                $row = [
                    'precio_venta_base' => 25000,
                    'retail_objetivo'   => 40,
                    'gasto_agua'        => 0,
                    'gasto_luz'         => 0,
                    'gasto_gas'         => 0,
                    'gasto_otros'       => 0
                ];
            }
            echo json_encode(['ok' => true, 'data' => [
                'precio_venta_base' => (float)$row['precio_venta_base'],
                'retail_objetivo'   => (float)$row['retail_objetivo'],
                'gasto_agua'        => (float)$row['gasto_agua'],
                'gasto_luz'         => (float)$row['gasto_luz'],
                'gasto_gas'         => (float)$row['gasto_gas'],
                'gasto_otros'       => (float)$row['gasto_otros']
            ]]);
            break;

        case 'save_finanzas':
            $precio = max(0, (float)($input['precio_venta_base'] ?? 25000));
            $retail = max(0, min(95, (float)($input['retail_objetivo'] ?? 40)));
            $agua   = max(0, (float)($input['gasto_agua'] ?? 0));
            $luz    = max(0, (float)($input['gasto_luz'] ?? 0));
            $gas    = max(0, (float)($input['gasto_gas'] ?? 0));
            $otros  = max(0, (float)($input['gasto_otros'] ?? 0));

            $stmt = $pdo->prepare("
                INSERT INTO config_finanzas (id, precio_venta_base, retail_objetivo, gasto_agua, gasto_luz, gasto_gas, gasto_otros)
                VALUES (1, ?, ?, ?, ?, ?, ?)
                ON DUPLICATE KEY UPDATE
                    precio_venta_base = VALUES(precio_venta_base),
                    retail_objetivo   = VALUES(retail_objetivo),
                    gasto_agua        = VALUES(gasto_agua),
                    gasto_luz         = VALUES(gasto_luz),
                    gasto_gas         = VALUES(gasto_gas),
                    gasto_otros       = VALUES(gasto_otros)
            ");
            $stmt->execute([$precio, $retail, $agua, $luz, $gas, $otros]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'list_ingredientes':
            $stmt = $pdo->query("SELECT * FROM costos_ingredientes ORDER BY categoria ASC, id ASC");
            echo json_encode(['ok' => true, 'data' => $stmt->fetchAll()]);
            break;

        case 'save_ingrediente':
            $id = (int)($input['id'] ?? 0);
            $categoria = in_array($input['categoria'] ?? 'ingrediente', ['ingrediente', 'empaque'], true)
                ? $input['categoria']
                : 'ingrediente';
            $nombre = trim($input['nombre'] ?? '');
            $costo = max(0, (float)($input['costo_unitario'] ?? 0));
            if ($nombre === '') {
                throw new Exception('Debes escribir el nombre del ingrediente o empaque.');
            }
            if ($id > 0) {
                $stmt = $pdo->prepare("UPDATE costos_ingredientes SET categoria = ?, nombre = ?, costo_unitario = ? WHERE id = ?");
                $stmt->execute([$categoria, $nombre, $costo, $id]);
            } else {
                $stmt = $pdo->prepare("INSERT INTO costos_ingredientes (categoria, nombre, costo_unitario) VALUES (?, ?, ?)");
                $stmt->execute([$categoria, $nombre, $costo]);
                $id = (int)$pdo->lastInsertId();
            }
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'id' => $id]);
            break;

        case 'delete_ingrediente':
            $id = (int)($input['id'] ?? 0);
            if ($id <= 0) {
                throw new Exception('ID de insumo inválido.');
            }
            $pdo->prepare("DELETE FROM costos_ingredientes WHERE id = ?")->execute([$id]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'list_jornadas':
            restaurarDesdeJSON($pdo, $archivoBackup, false);
            $stmt = $pdo->query("
                SELECT j.*, COUNT(p.id) AS total_pedidos
                FROM jornadas j
                LEFT JOIN pedidos p ON p.jornada_id = j.id
                GROUP BY j.id
                ORDER BY j.fecha DESC, j.id DESC
            ");
            echo json_encode(['ok' => true, 'data' => $stmt->fetchAll()]);
            break;

        case 'create_jornada':
            $fecha = !empty($input['fecha']) ? trim($input['fecha']) : date('Y-m-d');
            $horario = trim($input['horario'] ?? '6:30 PM - 8:30 PM');
            $actividad = trim($input['actividad'] ?? 'Hamburguesas');
            if ($actividad === '') {
                throw new Exception('Debes escribir qué se va a realizar en la jornada.');
            }
            $stmt = $pdo->prepare("INSERT INTO jornadas (fecha, horario, actividad) VALUES (?, ?, ?)");
            $stmt->execute([$fecha, $horario, $actividad]);
            $newId = (int)$pdo->lastInsertId();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'id' => $newId]);
            break;

        case 'delete_jornada':
            $id = (int)($input['id'] ?? 0);
            if ($id <= 0) {
                throw new Exception('ID de jornada inválido.');
            }
            $pdo->prepare("UPDATE pedidos SET jornada_id = NULL WHERE jornada_id = ?")->execute([$id]);
            $pdo->prepare("DELETE FROM jornadas WHERE id = ?")->execute([$id]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'list':
            restaurarDesdeJSON($pdo, $archivoBackup, false);
            $jornadaId = $_GET['jornada_id'] ?? 'todas';
            if ($jornadaId !== '' && $jornadaId !== 'todas') {
                $stmt = $pdo->prepare("
                    SELECT * FROM pedidos
                    WHERE jornada_id = ?
                    ORDER BY COALESCE(orden_ruta, 9999) ASC, id DESC
                ");
                $stmt->execute([(int)$jornadaId]);
            } else {
                $stmt = $pdo->query("
                    SELECT * FROM pedidos
                    ORDER BY COALESCE(orden_ruta, 9999) ASC, id DESC
                ");
            }
            echo json_encode(['ok' => true, 'data' => $stmt->fetchAll()]);
            break;

        case 'create':
            $cliente = trim($input['cliente_nombre'] ?? '');
            $barrio = trim($input['barrio'] ?? '');
            $direccion = trim($input['direccion'] ?? '');
            if ($cliente === '' || $barrio === '' || $direccion === '') {
                throw new Exception('Nombre, barrio y dirección son obligatorios.');
            }

            $cantidad = max(1, (int)($input['cantidad'] ?? 1));
            $precio = max(0, (float)($input['precio_unitario'] ?? 25000));
            $total = $cantidad * $precio;
            $jornadaId = (isset($input['jornada_id']) && $input['jornada_id'] !== '' && $input['jornada_id'] !== 'todas')
                ? (int)$input['jornada_id']
                : null;
            $fechaPedido = !empty($input['fecha_pedido']) ? trim($input['fecha_pedido']) : date('Y-m-d');

            $stmt = $pdo->prepare("
                INSERT INTO pedidos (
                    cliente_nombre, telefono, barrio, direccion, latitud, longitud,
                    cantidad, precio_unitario, total, pagado, metodo_pago, observaciones,
                    fecha_pedido, jornada_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Pendiente', ?, ?, ?)
            ");
            $stmt->execute([
                $cliente,
                trim($input['telefono'] ?? ''),
                $barrio,
                $direccion,
                parseCoord($input['latitud'] ?? null),
                parseCoord($input['longitud'] ?? null),
                $cantidad,
                $precio,
                $total,
                trim($input['observaciones'] ?? ''),
                $fechaPedido,
                $jornadaId
            ]);
            $newId = (int)$pdo->lastInsertId();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'id' => $newId]);
            break;

        case 'update':
            $id = (int)($input['id'] ?? 0);
            if ($id <= 0) {
                throw new Exception('ID de pedido inválido.');
            }
            $cliente = trim($input['cliente_nombre'] ?? '');
            $barrio = trim($input['barrio'] ?? '');
            $direccion = trim($input['direccion'] ?? '');
            if ($cliente === '' || $barrio === '' || $direccion === '') {
                throw new Exception('Nombre, barrio y dirección son obligatorios.');
            }

            $cantidad = max(1, (int)($input['cantidad'] ?? 1));
            $precio = max(0, (float)($input['precio_unitario'] ?? 25000));
            $total = $cantidad * $precio;
            $jornadaId = (isset($input['jornada_id']) && $input['jornada_id'] !== '' && $input['jornada_id'] !== 'todas')
                ? (int)$input['jornada_id']
                : null;
            $fechaPedido = !empty($input['fecha_pedido']) ? trim($input['fecha_pedido']) : date('Y-m-d');

            $stmt = $pdo->prepare("
                UPDATE pedidos SET
                    cliente_nombre = ?, telefono = ?, barrio = ?, direccion = ?,
                    latitud = ?, longitud = ?, cantidad = ?, precio_unitario = ?,
                    total = ?, observaciones = ?, fecha_pedido = ?, jornada_id = ?
                WHERE id = ?
            ");
            $stmt->execute([
                $cliente,
                trim($input['telefono'] ?? ''),
                $barrio,
                $direccion,
                parseCoord($input['latitud'] ?? null),
                parseCoord($input['longitud'] ?? null),
                $cantidad,
                $precio,
                $total,
                trim($input['observaciones'] ?? ''),
                $fechaPedido,
                $jornadaId,
                $id
            ]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'toggle_pago':
            $id = (int)($input['id'] ?? 0);
            $pagado = !empty($input['pagado']) ? 1 : 0;
            $metodo = $pagado ? ($input['metodo_pago'] ?? 'Nequi') : 'Pendiente';
            $stmt = $pdo->prepare("UPDATE pedidos SET pagado = ?, metodo_pago = ? WHERE id = ?");
            $stmt->execute([$pagado, $metodo, $id]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'upload_comprobante':
            $id = (int)($_POST['id'] ?? 0);
            if ($id <= 0 || empty($_FILES['foto']) || $_FILES['foto']['error'] !== UPLOAD_ERR_OK) {
                throw new Exception('No se recibió una imagen válida.');
            }
            $ext = strtolower(pathinfo($_FILES['foto']['name'], PATHINFO_EXTENSION));
            if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp'], true)) {
                throw new Exception('Solo se permiten imágenes JPG, PNG o WEBP.');
            }
            $dir = __DIR__ . '/uploads';
            if (!is_dir($dir)) {
                mkdir($dir, 0777, true);
            }
            $nombreArchivo = 'comprobante_' . $id . '_' . time() . '.' . $ext;
            $rutaDestino = $dir . '/' . $nombreArchivo;
            if (!move_uploaded_file($_FILES['foto']['tmp_name'], $rutaDestino)) {
                throw new Exception('No se pudo guardar la imagen en el servidor.');
            }
            $rutaRelativa = 'uploads/' . $nombreArchivo;
            $stmt = $pdo->prepare("UPDATE pedidos SET comprobante = ? WHERE id = ?");
            $stmt->execute([$rutaRelativa, $id]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'comprobante' => $rutaRelativa]);
            break;

        case 'toggle_entrega':
            $id = (int)($input['id'] ?? 0);
            $entregado = !empty($input['entregado']) ? 1 : 0;
            $stmt = $pdo->prepare("UPDATE pedidos SET entregado = ? WHERE id = ?");
            $stmt->execute([$entregado, $id]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'save_order':
            $ordenes = $input['ordenes'] ?? [];
            $pdo->beginTransaction();
            $stmt = $pdo->prepare("UPDATE pedidos SET orden_ruta = ? WHERE id = ?");
            foreach ($ordenes as $item) {
                $stmt->execute([(int)$item['orden'], (int)$item['id']]);
            }
            $pdo->commit();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'delete':
            $id = (int)($input['id'] ?? 0);
            $stmt = $pdo->prepare("DELETE FROM pedidos WHERE id = ?");
            $stmt->execute([$id]);
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        default:
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'Acción no válida']);
    }
} catch (Exception $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
}