<?php
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
require_once 'db.php';

$archivoBackup = __DIR__ . '/backup_pedidos.json';

function parseCoord($val) {
    if ($val === null \vert{}\vert{}$val === '') {
        return null;
    }
    $clean = str_replace(',', '.', trim((string)$val));
    return is_numeric($clean) ? (float)$clean : null;
}

// Guarda copia espejo de pedidos, jornadas y cocina en backup_pedidos.json
function guardarBackupJSON($pdo, $ruta) {$backup = [
        'cocina'   => $pdo->query("SELECT * FROM config_mapa WHERE id = 1")->fetch() ?: ['id' => 1, 'cocina_lat' => 3.4516, 'cocina_lng' => -76.5320],
        'jornadas' => $pdo->query("SELECT * FROM jornadas ORDER BY id ASC")->fetchAll(),
        'pedidos'  => $pdo->query("SELECT * FROM pedidos ORDER BY id ASC")->fetchAll(),
    ];
    file_put_contents($ruta, json_encode($backup, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE), LOCK_EX);
}

// Restaura desde backup_pedidos.json si MySQL está vacío (soporta formato nuevo y viejo)
function restaurarDesdeJSON($pdo, $ruta,$forzar = false) {
    if (!file_exists($ruta)) return 0;
    $raw = json_decode(file_get_contents($ruta), true);
    if (!is_array($raw) \vert{}\vert{} count($raw) === 0) return 0;

    $totalPedidos = (int)$pdo->query("SELECT COUNT(*) FROM pedidos")->fetchColumn();
    $totalJornadas = (int)$pdo->query("SELECT COUNT(*) FROM jornadas")->fetchColumn();
    if (($totalPedidos > 0 || $totalJornadas > 0) && !$forzar) return 0;

    $esNuevo = isset($raw['pedidos']) && is_array($raw['pedidos']);
    $listaPedidos =$esNuevo ? $raw['pedidos'] :$raw;
    $listaJornadas = ($esNuevo && isset($raw['jornadas']) && is_array($raw['jornadas'])) ? $raw['jornadas'] : [];$cocinaData = ($esNuevo && isset($raw['cocina']) && is_array($raw['cocina'])) ?$raw['cocina'] : null;

    $pdo->beginTransaction();
    if ($forzar) {$pdo->exec("DELETE FROM pedidos");
        $pdo->exec("DELETE FROM jornadas");
    }

    if ($cocinaData && isset($cocinaData['cocina_lat'],$cocinaData['cocina_lng'])) {
        $stmtC =$pdo->prepare("
            INSERT INTO config_mapa (id, cocina_lat, cocina_lng) VALUES (1, ?, ?)
            ON DUPLICATE KEY UPDATE cocina_lat = VALUES(cocina_lat), cocina_lng = VALUES(cocina_lng)
        ");
        $stmtC->execute([(float)$cocinaData['cocina_lat'], (float)$cocinaData['cocina_lng']]);
    }

    if (count($listaJornadas) > 0) {
        $stmtJ =$pdo->prepare("INSERT IGNORE INTO jornadas (id, fecha, horario, actividad, creado_en) VALUES (?, ?, ?, ?, ?)");
        foreach ($listaJornadas as $j) {$stmtJ->execute([
                (int)$j['id'],$j['fecha'] ?? date('Y-m-d'),
                $j['horario'] ?? '6:30 PM - 8:30 PM',
                $j['actividad'] ?? 'Hamburguesas',$j['creado_en'] ?? date('Y-m-d H:i:s')
            ]);
        }
    }

    if (count($listaPedidos) > 0) {
        $stmtP =$pdo->prepare("
            INSERT IGNORE INTO pedidos (
                id, cliente_nombre, telefono, barrio, direccion, latitud, longitud,
                cantidad, precio_unitario, total, pagado, metodo_pago, observaciones,
                comprobante, entregado, orden_ruta, jornada_id, fecha_pedido, creado_en
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        foreach ($listaPedidos as $p) {$stmtP->execute([
                (int)$p['id'],
                $p['cliente_nombre'],$p['telefono'] ?? '',
                $p['barrio'],$p['direccion'],
                parseCoord($p['latitud'] ?? null),
                parseCoord($p['longitud'] ?? null),
                (int)($p['cantidad'] ?? 1),
                (float)($p['precio_unitario'] ?? 25000), (float)($p['total'] ?? 25000),
                (int)($p['pagado'] ?? 0),$p['metodo_pago'] ?? 'Pendiente',
                $p['observaciones'] ?? '',$p['comprobante'] ?? null,
                (int)($p['entregado'] ?? 0), (isset($p['orden_ruta']) && $p['orden_ruta'] !== '') ? (int)$p['orden_ruta'] : null,
                (isset($p['jornada_id']) &&$p['jornada_id'] !== '') ? (int)$p['jornada_id'] : null,$p['fecha_pedido'] ?? date('Y-m-d'),
                $p['creado_en'] ?? date('Y-m-d H:i:s')
            ]);
        }
    }

    $pdo->commit();
    return count($listaPedidos);
}

$action = $_GET['action'] ?? '';$rawBody = file_get_contents('php://input');
$input = json_decode($rawBody, true);
if (!is_array($input)) {$input = [];
}

try {
    switch ($action) {
        // ================= RESTAURAR BACKUP MANUAL =================
        case 'restaurar_backup':
            $restaurados = restaurarDesdeJSON($pdo,$archivoBackup, true);
            echo json_encode(['ok' => true, 'mensaje' => "Se restauraron $restaurados pedidos desde backup_pedidos.json."]);
            break;

        // ================= COCINA =================
        case 'get_cocina':
            restaurarDesdeJSON($pdo,$archivoBackup, false);
            $stmt =$pdo->query("SELECT cocina_lat AS lat, cocina_lng AS lng FROM config_mapa WHERE id = 1");
            $row =$stmt->fetch();
            if (!$row) {$row = ['lat' => 3.4516, 'lng' => -76.5320];
            }
            echo json_encode(['ok' => true, 'data' => [
                'lat' => (float)$row['lat'],
                'lng' => (float)$row['lng']
            ]]);
            break;

        case 'save_cocina':
            $lat = parseCoord($input['lat'] ?? null);
            $lng = parseCoord($input['lng'] ?? null);
            if ($lat === null \vert{}\vert{}$lng === null) {
                throw new Exception('Coordenadas de cocina inválidas.');
            }
            $stmt =$pdo->prepare("
                INSERT INTO config_mapa (id, cocina_lat, cocina_lng) VALUES (1, ?, ?)
                ON DUPLICATE KEY UPDATE cocina_lat = VALUES(cocina_lat), cocina_lng = VALUES(cocina_lng)
            ");
            $stmt->execute([$lat,$lng]);
            guardarBackupJSON($pdo,$archivoBackup);
            echo json_encode(['ok' => true, 'data' => ['lat' => $lat, 'lng' =>$lng]]);
            break;

        // ================= JORNADAS =================
        case 'list_jornadas':
            restaurarDesdeJSON($pdo,$archivoBackup, false);
            $stmt =$pdo->query("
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
            $stmt =$pdo->prepare("INSERT INTO jornadas (fecha, horario, actividad) VALUES (?, ?, ?)");
            $stmt->execute([$fecha, $horario,$actividad]);
            $newId = (int)$pdo->lastInsertId();
            guardarBackupJSON($pdo,$archivoBackup);
            echo json_encode(['ok' => true, 'id' => $newId]);
            break;

        case 'delete_jornada':
            $id = (int)($input['id'] ?? 0);
            if ($id <= 0) {
                throw new Exception('ID de jornada inválido.');
            }
            $pdo->prepare("UPDATE pedidos SET jornada_id = NULL WHERE jornada_id = ?")->execute([$id]);
            $pdo->prepare("DELETE FROM jornadas WHERE id = ?")->execute([$id]);
            guardarBackupJSON($pdo,$archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        // ================= PEDIDOS =================
        case 'list':
            restaurarDesdeJSON($pdo,$archivoBackup, false);
            $jornadaId =$_GET['jornada_id'] ?? 'todas';
            if ($jornadaId !== '' &&$jornadaId !== 'todas') {
                $stmt =$pdo->prepare("
                    SELECT * FROM pedidos
                    WHERE jornada_id = ?
                    ORDER BY COALESCE(orden_ruta, 9999) ASC, id DESC
                ");
                $stmt->execute([(int)$jornadaId]);
            } else {
                $stmt =$pdo->query("
                    SELECT * FROM pedidos
                    ORDER BY COALESCE(orden_ruta, 9999) ASC, id DESC
                ");
            }
            echo json_encode(['ok' => true, 'data' => $stmt->fetchAll()]);
            break;

        case 'create':
            $cliente = trim($input['cliente_nombre'] ?? '');$barrio = trim