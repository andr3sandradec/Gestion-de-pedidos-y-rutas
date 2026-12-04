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

function generarCodigoPersona($nombre, $indice = 1) {
    $limpio = trim((string)$nombre);
    if ($limpio === '') {
        return 'P' . $indice;
    }
    $partes = preg_split('/\s+/', $limpio);
    $iniciales = '';
    foreach ($partes as $pt) {
        if ($pt !== '') {
            $iniciales .= mb_strtoupper(mb_substr($pt, 0, 1, 'UTF-8'), 'UTF-8');
            if (mb_strlen($iniciales, 'UTF-8') >= 2) break;
        }
    }
    return $iniciales !== '' ? $iniciales : ('P' . $indice);
}

function normalizarUnidadesPago($raw, $cantidad, $pagadoLegacy = 0, $metodoLegacy = 'Pendiente') {
    $cantidad = max(1, (int)$cantidad);
    $lista = [];
    if (is_string($raw) && trim($raw) !== '') {
        $dec = json_decode($raw, true);
        if (is_array($dec)) {
            $lista = $dec;
        }
    } elseif (is_array($raw)) {
        $lista = $raw;
    }

    $resultado = [];
    $usarLegacy = (count($lista) === 0);
    for ($i = 0; $i < $cantidad; $i++) {
        $item = $lista[$i] ?? null;
        if ($usarLegacy) {
            $estaPagada = ((int)$pagadoLegacy === 1);
            $metodo = $estaPagada ? (($metodoLegacy && $metodoLegacy !== 'Pendiente') ? $metodoLegacy : 'Nequi') : 'Pendiente';
            $resultado[] = [
                'num' => $i + 1,
                'pagada' => $estaPagada,
                'metodo' => $metodo,
                'fecha' => $estaPagada ? date('Y-m-d') : null
            ];
        } else {
            $estaPagada = !empty($item['pagada']);
            $metodoRaw = trim((string)($item['metodo'] ?? ''));
            $metodo = $estaPagada ? ($metodoRaw !== '' && $metodoRaw !== 'Pendiente' ? $metodoRaw : 'Nequi') : 'Pendiente';
            $fecha = $estaPagada ? (!empty($item['fecha']) ? (string)$item['fecha'] : date('Y-m-d')) : null;
            $resultado[] = [
                'num' => $i + 1,
                'pagada' => $estaPagada,
                'metodo' => $metodo,
                'fecha' => $fecha
            ];
        }
    }
    return $resultado;
}

function resumenPagosUnidades($unidades, $precioUnitario) {
    $totalUds = count($unidades);
    $pagadas = 0;
    $conteoMetodos = [];
    foreach ($unidades as $u) {
        if (!empty($u['pagada'])) {
            $pagadas++;
            $m = trim((string)($u['metodo'] ?? 'Nequi'));
            if ($m === '' || $m === 'Pendiente') $m = 'Nequi';
            $conteoMetodos[$m] = ($conteoMetodos[$m] ?? 0) + 1;
        }
    }

    $montoPagado = $pagadas * (float)$precioUnitario;
    if ($pagadas <= 0) {
        $estado = 'pendiente';
        $pagadoFlag = 0;
        $metodoStr = 'Pendiente';
    } elseif ($pagadas < $totalUds) {
        $estado = 'parcial';
        $pagadoFlag = 0;
        $partes = [];
        foreach ($conteoMetodos as $m => $c) {
            $partes[] = "{$c}x {$m}";
        }
        $metodoStr = implode(', ', $partes);
    } else {
        $estado = 'pagado';
        $pagadoFlag = 1;
        if (count($conteoMetodos) === 1) {
            $keys = array_keys($conteoMetodos);
            $metodoStr = $keys[0];
        } else {
            $partes = [];
            foreach ($conteoMetodos as $m => $c) {
                $partes[] = "{$c}x {$m}";
            }
            $metodoStr = implode(', ', $partes);
        }
    }

    return [
        'unidades_pagadas' => $pagadas,
        'monto_pagado' => $montoPagado,
        'estado_pago' => $estado,
        'pagado' => $pagadoFlag,
        'metodo_pago' => mb_substr($metodoStr, 0, 155, 'UTF-8')
    ];
}

function recalcularPedidoDesdeCompradores($pdo, $pedidoId) {
    $stmt = $pdo->prepare("SELECT * FROM pedido_compradores WHERE pedido_id = ? ORDER BY id ASC");
    $stmt->execute([(int)$pedidoId]);
    $comps = $stmt->fetchAll();

    if (count($comps) === 0) {
        return;
    }

    $totalCant = 0;
    $totalDinero = 0.0;
    $totalPagadas = 0;
    $totalMontoPagado = 0.0;
    $todosEntregados = 1;
    $conteoMetodos = [];

    foreach ($comps as $c) {
        $cant = max(1, (int)$c['cantidad']);
        $precio = (float)$c['precio_unitario'];
        $unidades = normalizarUnidadesPago($c['pagos_unidades'], $cant, ($c['estado_pago'] === 'pagado' ? 1 : 0), $c['metodo_pago']);
        $res = resumenPagosUnidades($unidades, $precio);

        $totalCant += $cant;
        $totalDinero += ($cant * $precio);
        $totalPagadas += $res['unidades_pagadas'];
        $totalMontoPagado += $res['monto_pagado'];
        if ((int)$c['entregado'] === 0) {
            $todosEntregados = 0;
        }
        foreach ($unidades as $u) {
            if (!empty($u['pagada'])) {
                $m = trim((string)($u['metodo'] ?? 'Nequi'));
                if ($m === '' || $m === 'Pendiente') $m = 'Nequi';
                $conteoMetodos[$m] = ($conteoMetodos[$m] ?? 0) + 1;
            }
        }
    }

    $precioProm = $totalCant > 0 ? ($totalDinero / $totalCant) : 25000.0;
    if ($totalPagadas <= 0) {
        $estado = 'pendiente';
        $pagadoFlag = 0;
        $metodoStr = 'Pendiente';
    } elseif ($totalPagadas < $totalCant) {
        $estado = 'parcial';
        $pagadoFlag = 0;
        $partes = [];
        foreach ($conteoMetodos as $m => $cnt) {
            $partes[] = "{$cnt}x {$m}";
        }
        $metodoStr = implode(', ', $partes);
    } else {
        $estado = 'pagado';
        $pagadoFlag = 1;
        if (count($conteoMetodos) === 1) {
            $keys = array_keys($conteoMetodos);
            $metodoStr = $keys[0];
        } else {
            $partes = [];
            foreach ($conteoMetodos as $m => $cnt) {
                $partes[] = "{$cnt}x {$m}";
            }
            $metodoStr = implode(', ', $partes);
        }
    }

    $upd = $pdo->prepare("
        UPDATE pedidos SET
            es_grupal = 1,
            cantidad = ?,
            precio_unitario = ?,
            total = ?,
            unidades_pagadas = ?,
            monto_pagado = ?,
            estado_pago = ?,
            pagado = ?,
            metodo_pago = ?,
            entregado = ?
        WHERE id = ?
    ");
    $upd->execute([
        $totalCant,
        $precioProm,
        $totalDinero,
        $totalPagadas,
        $totalMontoPagado,
        $estado,
        $pagadoFlag,
        mb_substr($metodoStr, 0, 155, 'UTF-8'),
        $todosEntregados,
        (int)$pedidoId
    ]);
}

function hidratarPedidosConCompradores($pdo, $pedidosRows) {
    if (count($pedidosRows) === 0) return [];
    $ids = array_map(function($r) { return (int)$r['id']; }, $pedidosRows);
    $placeholders = implode(',', array_fill(0, count($ids), '?'));
    $stmt = $pdo->prepare("SELECT * FROM pedido_compradores WHERE pedido_id IN ($placeholders) ORDER BY id ASC");
    $stmt->execute($ids);
    $todosComps = $stmt->fetchAll();

    $porPedido = [];
    foreach ($todosComps as $c) {
        $pid = (int)$c['pedido_id'];
        $unidades = normalizarUnidadesPago($c['pagos_unidades'], (int)$c['cantidad'], ($c['estado_pago'] === 'pagado' ? 1 : 0), $c['metodo_pago']);
        $res = resumenPagosUnidades($unidades, (float)$c['precio_unitario']);
        $c['pagos_unidades'] = $unidades;
        $c['unidades_pagadas'] = $res['unidades_pagadas'];
        $c['monto_pagado'] = $res['monto_pagado'];
        $c['estado_pago'] = $res['estado_pago'];
        $c['metodo_pago'] = $res['metodo_pago'];
        $porPedido[$pid][] = $c;
    }

    foreach ($pedidosRows as &$p) {
        $pid = (int)$p['id'];
        $p['tipo_entrega'] = ($p['tipo_entrega'] ?? 'domicilio') === 'recogida' ? 'recogida' : 'domicilio';
        $p['compradores'] = $porPedido[$pid] ?? [];
        $p['es_grupal'] = (count($p['compradores']) > 0 || (int)($p['es_grupal'] ?? 0) === 1) ? 1 : 0;

        if ($p['es_grupal'] === 1 && count($p['compradores']) > 0) {
            $p['pagos_unidades'] = [];
        } else {
            $unidades = normalizarUnidadesPago($p['pagos_unidades'] ?? null, (int)$p['cantidad'], (int)($p['pagado'] ?? 0), $p['metodo_pago'] ?? 'Pendiente');
            $res = resumenPagosUnidades($unidades, (float)$p['precio_unitario']);
            $p['pagos_unidades'] = $unidades;
            $p['unidades_pagadas'] = $res['unidades_pagadas'];
            $p['monto_pagado'] = $res['monto_pagado'];
            $p['estado_pago'] = $res['estado_pago'];
            $p['pagado'] = $res['pagado'];
            $p['metodo_pago'] = $res['metodo_pago'];
        }
    }
    unset($p);

    return $pedidosRows;
}

function guardarBackupJSON($pdo, $ruta) {
    $backup = [
        'cocina'           => $pdo->query("SELECT * FROM config_mapa WHERE id = 1")->fetch() ?: [
            'id' => 1, 'cocina_lat' => 3.4516, 'cocina_lng' => -76.5320,
            'modo_fin' => 'cocina', 'fin_lat' => null, 'fin_lng' => null
        ],
        'finanzas'         => $pdo->query("SELECT * FROM config_finanzas WHERE id = 1")->fetch() ?: [
            'id' => 1, 'precio_venta_base' => 25000, 'retail_objetivo' => 40,
            'gasto_agua' => 0, 'gasto_luz' => 0, 'gasto_gas' => 0, 'gasto_otros' => 0
        ],
        'ingredientes'     => $pdo->query("SELECT * FROM costos_ingredientes ORDER BY id ASC")->fetchAll(),
        'compras_grupales' => $pdo->query("SELECT * FROM compras_grupales ORDER BY id ASC")->fetchAll(),
        'jornadas'         => $pdo->query("SELECT * FROM jornadas ORDER BY id ASC")->fetchAll(),
        'pedidos'          => $pdo->query("SELECT * FROM pedidos ORDER BY id ASC")->fetchAll(),
        'compradores'      => $pdo->query("SELECT * FROM pedido_compradores ORDER BY id ASC")->fetchAll(),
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
    $listaCompradores = ($esNuevo && isset($raw['compradores']) && is_array($raw['compradores'])) ? $raw['compradores'] : [];
    $listaJornadas = ($esNuevo && isset($raw['jornadas']) && is_array($raw['jornadas'])) ? $raw['jornadas'] : [];
    $listaIngredientes = ($esNuevo && isset($raw['ingredientes']) && is_array($raw['ingredientes'])) ? $raw['ingredientes'] : [];
    $listaComprasGrupales = ($esNuevo && isset($raw['compras_grupales']) && is_array($raw['compras_grupales'])) ? $raw['compras_grupales'] : [];
    $cocinaData = ($esNuevo && isset($raw['cocina']) && is_array($raw['cocina'])) ? $raw['cocina'] : null;
    $finanzasData = ($esNuevo && isset($raw['finanzas']) && is_array($raw['finanzas'])) ? $raw['finanzas'] : null;

    $pdo->beginTransaction();
    if ($forzar) {
        $pdo->exec("DELETE FROM pedido_compradores");
        $pdo->exec("DELETE FROM pedidos");
        $pdo->exec("DELETE FROM jornadas");
        $pdo->exec("DELETE FROM costos_ingredientes");
        $pdo->exec("DELETE FROM compras_grupales");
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

    if (count($listaComprasGrupales) > 0) {
        $stmtCG = $pdo->prepare("INSERT IGNORE INTO compras_grupales (id, jornada_id, fecha, categoria, concepto, cantidad_desc, costo_total, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
        foreach ($listaComprasGrupales as $cg) {
            $stmtCG->execute([
                (int)$cg['id'],
                (isset($cg['jornada_id']) && $cg['jornada_id'] !== '') ? (int)$cg['jornada_id'] : null,
                $cg['fecha'] ?? date('Y-m-d'),
                in_array($cg['categoria'] ?? 'ingrediente', ['ingrediente', 'empaque', 'otro'], true) ? $cg['categoria'] : 'ingrediente',
                $cg['concepto'] ?? 'Compra',
                $cg['cantidad_desc'] ?? '',
                max(0, (float)($cg['costo_total'] ?? 0)),
                $cg['creado_en'] ?? date('Y-m-d H:i:s')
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
                tipo_entrega, es_grupal, cantidad, precio_unitario, total, pagado,
                estado_pago, unidades_pagadas, monto_pagado, metodo_pago, pagos_unidades,
                observaciones, comprobante, entregado, orden_ruta, jornada_id, fecha_pedido, creado_en
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        foreach ($listaPedidos as $p) {
            $cant = max(1, (int)($p['cantidad'] ?? 1));
            $precio = (float)($p['precio_unitario'] ?? 25000);
            $total = (float)($p['total'] ?? ($cant * $precio));
            $pagado = (int)($p['pagado'] ?? 0);
            $estadoPago = $p['estado_pago'] ?? ($pagado === 1 ? 'pagado' : 'pendiente');
            $udsPagadas = isset($p['unidades_pagadas']) ? (int)$p['unidades_pagadas'] : ($pagado === 1 ? $cant : 0);
            $montoPagado = isset($p['monto_pagado']) ? (float)$p['monto_pagado'] : ($pagado === 1 ? $total : 0);
            $pagosJson = isset($p['pagos_unidades'])
                ? (is_string($p['pagos_unidades']) ? $p['pagos_unidades'] : json_encode($p['pagos_unidades'], JSON_UNESCAPED_UNICODE))
                : null;

            $stmtP->execute([
                (int)$p['id'],
                $p['cliente_nombre'],
                $p['telefono'] ?? '',
                $p['barrio'],
                $p['direccion'],
                parseCoord($p['latitud'] ?? null),
                parseCoord($p['longitud'] ?? null),
                ($p['tipo_entrega'] ?? 'domicilio') === 'recogida' ? 'recogida' : 'domicilio',
                (int)($p['es_grupal'] ?? 0),
                $cant,
                $precio,
                $total,
                $pagado,
                $estadoPago,
                $udsPagadas,
                $montoPagado,
                $p['metodo_pago'] ?? 'Pendiente',
                $pagosJson,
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

    if (count($listaCompradores) > 0) {
        $stmtPC = $pdo->prepare("
            INSERT IGNORE INTO pedido_compradores (
                id, pedido_id, codigo, nombre, telefono, cantidad, precio_unitario, total,
                unidades_pagadas, monto_pagado, estado_pago, metodo_pago, pagos_unidades,
                comprobante, entregado, observaciones, creado_en
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ");
        foreach ($listaCompradores as $c) {
            $pagosJson = isset($c['pagos_unidades'])
                ? (is_string($c['pagos_unidades']) ? $c['pagos_unidades'] : json_encode($c['pagos_unidades'], JSON_UNESCAPED_UNICODE))
                : null;
            $stmtPC->execute([
                (int)$c['id'],
                (int)$c['pedido_id'],
                $c['codigo'] ?? '',
                $c['nombre'] ?? 'Cliente',
                $c['telefono'] ?? '',
                max(1, (int)($c['cantidad'] ?? 1)),
                (float)($c['precio_unitario'] ?? 25000),
                (float)($c['total'] ?? 25000),
                (int)($c['unidades_pagadas'] ?? 0),
                (float)($c['monto_pagado'] ?? 0),
                $c['estado_pago'] ?? 'pendiente',
                $c['metodo_pago'] ?? 'Pendiente',
                $pagosJson,
                $c['comprobante'] ?? null,
                (int)($c['entregado'] ?? 0),
                $c['observaciones'] ?? '',
                $c['creado_en'] ?? date('Y-m-d H:i:s')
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

        // ================= COMPRAS GRUPALES (FINANZAS REALES DEL LOTE) =================
        case 'list_compras_grupales':
            $jornadaId = $_GET['jornada_id'] ?? 'todas';
            if ($jornadaId !== '' && $jornadaId !== 'todas') {
                $stmt = $pdo->prepare("SELECT * FROM compras_grupales WHERE jornada_id = ? OR jornada_id IS NULL ORDER BY fecha DESC, id DESC");
                $stmt->execute([(int)$jornadaId]);
            } else {
                $stmt = $pdo->query("SELECT * FROM compras_grupales ORDER BY fecha DESC, id DESC");
            }
            echo json_encode(['ok' => true, 'data' => $stmt->fetchAll()]);
            break;

        case 'save_compra_grupal':
            $id = (int)($input['id'] ?? 0);
            $jornadaId = (isset($input['jornada_id']) && $input['jornada_id'] !== '' && $input['jornada_id'] !== 'todas')
                ? (int)$input['jornada_id']
                : null;
            $fecha = !empty($input['fecha']) ? trim($input['fecha']) : date('Y-m-d');
            $categoria = in_array($input['categoria'] ?? 'ingrediente', ['ingrediente', 'empaque', 'otro'], true)
                ? $input['categoria']
                : 'ingrediente';
            $concepto = trim($input['concepto'] ?? '');
            $cantidadDesc = trim($input['cantidad_desc'] ?? '');
            $costoTotal = max(0, (float)($input['costo_total'] ?? 0));
            if ($concepto === '') {
                throw new Exception('Debes escribir el concepto de la compra grupal.');
            }
            if ($id > 0) {
                $stmt = $pdo->prepare("UPDATE compras_grupales SET jornada_id = ?, fecha = ?, categoria = ?, concepto = ?, cantidad_desc = ?, costo_total = ? WHERE id = ?");
                $stmt->execute([$jornadaId, $fecha, $categoria, $concepto, $cantidadDesc, $costoTotal, $id]);
            } else {
                $stmt = $pdo->prepare("INSERT INTO compras_grupales (jornada_id, fecha, categoria, concepto, cantidad_desc, costo_total) VALUES (?, ?, ?, ?, ?, ?)");
                $stmt->execute([$jornadaId, $fecha, $categoria, $concepto, $cantidadDesc, $costoTotal]);
                $id = (int)$pdo->lastInsertId();
            }
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'id' => $id]);
            break;

        case 'delete_compra_grupal':
            $id = (int)($input['id'] ?? 0);
            if ($id <= 0) {
                throw new Exception('ID de compra grupal inválido.');
            }
            $pdo->prepare("DELETE FROM compras_grupales WHERE id = ?")->execute([$id]);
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
            $pdo->prepare("UPDATE compras_grupales SET jornada_id = NULL WHERE jornada_id = ?")->execute([$id]);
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
                    ORDER BY CASE WHEN tipo_entrega = 'recogida' THEN 0 ELSE 1 END ASC, COALESCE(orden_ruta, 9999) ASC, id DESC
                ");
                $stmt->execute([(int)$jornadaId]);
            } else {
                $stmt = $pdo->query("
                    SELECT * FROM pedidos
                    ORDER BY CASE WHEN tipo_entrega = 'recogida' THEN 0 ELSE 1 END ASC, COALESCE(orden_ruta, 9999) ASC, id DESC
                ");
            }
            $rows = $stmt->fetchAll();
            $hidratados = hidratarPedidosConCompradores($pdo, $rows);
            echo json_encode(['ok' => true, 'data' => $hidratados]);
            break;

        case 'create':
            $cliente = trim($input['cliente_nombre'] ?? '');
            $barrio = trim($input['barrio'] ?? '');
            $direccion = trim($input['direccion'] ?? '');
            $tipoEntrega = ($input['tipo_entrega'] ?? 'domicilio') === 'recogida' ? 'recogida' : 'domicilio';
            $esGrupal = !empty($input['es_grupal']) ? 1 : 0;
            $compradoresIn = (isset($input['compradores']) && is_array($input['compradores'])) ? $input['compradores'] : [];

            if ($esGrupal === 1) {
                $compradoresValidos = array_values(array_filter($compradoresIn, function($c) {
                    return trim((string)($c['nombre'] ?? '')) !== '';
                }));
                if (count($compradoresValidos) === 0) {
                    throw new Exception('En una entrega para varias personas debes agregar al menos un comprador.');
                }
                if ($cliente === '') {
                    $cliente = ($tipoEntrega === 'recogida') ? 'Recogida en local' : ('Grupo: ' . trim($compradoresValidos[0]['nombre']));
                }
            } else {
                $compradoresValidos = [];
            }

            if ($barrio === '' && $tipoEntrega === 'recogida') $barrio = 'Local / Recogida';
            if ($direccion === '' && $tipoEntrega === 'recogida') $direccion = 'Punto de preparación / Recogida';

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

            $unidadesInit = normalizarUnidadesPago([], $cantidad, 0, 'Pendiente');

            $pdo->beginTransaction();
            $stmt = $pdo->prepare("
                INSERT INTO pedidos (
                    cliente_nombre, telefono, barrio, direccion, latitud, longitud,
                    tipo_entrega, es_grupal, cantidad, precio_unitario, total,
                    pagado, estado_pago, unidades_pagadas, monto_pagado, metodo_pago, pagos_unidades,
                    observaciones, fecha_pedido, jornada_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'pendiente', 0, 0, 'Pendiente', ?, ?, ?, ?)
            ");
            $stmt->execute([
                $cliente,
                trim($input['telefono'] ?? ''),
                $barrio,
                $direccion,
                parseCoord($input['latitud'] ?? null),
                parseCoord($input['longitud'] ?? null),
                $tipoEntrega,
                $esGrupal,
                $cantidad,
                $precio,
                $total,
                $esGrupal === 1 ? null : json_encode($unidadesInit, JSON_UNESCAPED_UNICODE),
                trim($input['observaciones'] ?? ''),
                $fechaPedido,
                $jornadaId
            ]);
            $newId = (int)$pdo->lastInsertId();

            if ($esGrupal === 1) {
                $stmtC = $pdo->prepare("
                    INSERT INTO pedido_compradores (
                        pedido_id, codigo, nombre, telefono, cantidad, precio_unitario, total,
                        unidades_pagadas, monto_pagado, estado_pago, metodo_pago, pagos_unidades, observaciones
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 'pendiente', 'Pendiente', ?, ?)
                ");
                foreach ($compradoresValidos as $idx => $c) {
                    $cNombre = trim($c['nombre']);
                    $cCodigo = trim($c['codigo'] ?? '');
                    if ($cCodigo === '') $cCodigo = generarCodigoPersona($cNombre, $idx + 1);
                    $cCant = max(1, (int)($c['cantidad'] ?? 1));
                    $cPrecio = max(0, (float)($c['precio_unitario'] ?? $precio));
                    $cTotal = $cCant * $cPrecio;
                    $cUnidades = normalizarUnidadesPago([], $cCant, 0, 'Pendiente');
                    $stmtC->execute([
                        $newId,
                        mb_substr($cCodigo, 0, 18, 'UTF-8'),
                        $cNombre,
                        trim($c['telefono'] ?? ''),
                        $cCant,
                        $cPrecio,
                        $cTotal,
                        json_encode($cUnidades, JSON_UNESCAPED_UNICODE),
                        trim($c['observaciones'] ?? '')
                    ]);
                }
                recalcularPedidoDesdeCompradores($pdo, $newId);
            }

            $pdo->commit();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'id' => $newId]);
            break;

        case 'update':
            $id = (int)($input['id'] ?? 0);
            if ($id <= 0) {
                throw new Exception('ID de pedido inválido.');
            }

            $stmtOld = $pdo->prepare("SELECT * FROM pedidos WHERE id = ?");
            $stmtOld->execute([$id]);
            $pedidoViejo = $stmtOld->fetch();
            if (!$pedidoViejo) {
                throw new Exception('Pedido no encontrado.');
            }

            $cliente = trim($input['cliente_nombre'] ?? '');
            $barrio = trim($input['barrio'] ?? '');
            $direccion = trim($input['direccion'] ?? '');
            $tipoEntrega = ($input['tipo_entrega'] ?? 'domicilio') === 'recogida' ? 'recogida' : 'domicilio';
            $esGrupal = !empty($input['es_grupal']) ? 1 : 0;
            $compradoresIn = (isset($input['compradores']) && is_array($input['compradores'])) ? $input['compradores'] : [];

            if ($esGrupal === 1) {
                $compradoresValidos = array_values(array_filter($compradoresIn, function($c) {
                    return trim((string)($c['nombre'] ?? '')) !== '';
                }));
                if (count($compradoresValidos) === 0) {
                    throw new Exception('En una entrega para varias personas debes mantener al menos un comprador.');
                }
                if ($cliente === '') {
                    $cliente = ($tipoEntrega === 'recogida') ? 'Recogida en local' : ('Grupo: ' . trim($compradoresValidos[0]['nombre']));
                }
            } else {
                $compradoresValidos = [];
            }

            if ($barrio === '' && $tipoEntrega === 'recogida') $barrio = 'Local / Recogida';
            if ($direccion === '' && $tipoEntrega === 'recogida') $direccion = 'Punto de preparación / Recogida';

            if ($cliente === '' || $barrio === '' || $direccion === '') {
                throw new Exception('Nombre, barrio y dirección son obligatorios.');
            }

            $cantidad = max(1, (int)($input['cantidad'] ?? 1));
            $precio = max(0, (float)($input['precio_unitario'] ?? 25000));
            $total = $cantidad * $precio;
            $jornadaId = (isset($input['jornada_id']) && $input['jornada_id'] !== '' && $input['jornada_id'] !== 'todas')
                ? (int)$input['jornada_id']
                : null;
            $fechaPedido = !empty($input['fecha_pedido']) ? trim($input['fecha_pedido']) : ($pedidoViejo['fecha_pedido'] ?? date('Y-m-d'));

            $pdo->beginTransaction();

            if ($esGrupal === 0) {
                // Si antes era grupal, limpiamos sub-compradores
                $pdo->prepare("DELETE FROM pedido_compradores WHERE pedido_id = ?")->execute([$id]);
                $unidades = normalizarUnidadesPago($pedidoViejo['pagos_unidades'], $cantidad, (int)$pedidoViejo['pagado'], $pedidoViejo['metodo_pago']);
                $res = resumenPagosUnidades($unidades, $precio);

                $stmt = $pdo->prepare("
                    UPDATE pedidos SET
                        cliente_nombre = ?, telefono = ?, barrio = ?, direccion = ?,
                        latitud = ?, longitud = ?, tipo_entrega = ?, es_grupal = 0,
                        cantidad = ?, precio_unitario = ?, total = ?,
                        pagado = ?, estado_pago = ?, unidades_pagadas = ?, monto_pagado = ?,
                        metodo_pago = ?, pagos_unidades = ?,
                        observaciones = ?, fecha_pedido = ?, jornada_id = ?,
                        orden_ruta = CASE WHEN ? = 'recogida' THEN NULL ELSE orden_ruta END
                    WHERE id = ?
                ");
                $stmt->execute([
                    $cliente,
                    trim($input['telefono'] ?? ''),
                    $barrio,
                    $direccion,
                    parseCoord($input['latitud'] ?? null),
                    parseCoord($input['longitud'] ?? null),
                    $tipoEntrega,
                    $cantidad,
                    $precio,
                    $total,
                    $res['pagado'],
                    $res['estado_pago'],
                    $res['unidades_pagadas'],
                    $res['monto_pagado'],
                    $res['metodo_pago'],
                    json_encode($unidades, JSON_UNESCAPED_UNICODE),
                    trim($input['observaciones'] ?? ''),
                    $fechaPedido,
                    $jornadaId,
                    $tipoEntrega,
                    $id
                ]);
            } else {
                // Actualizamos cabecera del punto
                $stmt = $pdo->prepare("
                    UPDATE pedidos SET
                        cliente_nombre = ?, telefono = ?, barrio = ?, direccion = ?,
                        latitud = ?, longitud = ?, tipo_entrega = ?, es_grupal = 1,
                        observaciones = ?, fecha_pedido = ?, jornada_id = ?,
                        orden_ruta = CASE WHEN ? = 'recogida' THEN NULL ELSE orden_ruta END
                    WHERE id = ?
                ");
                $stmt->execute([
                    $cliente,
                    trim($input['telefono'] ?? ''),
                    $barrio,
                    $direccion,
                    parseCoord($input['latitud'] ?? null),
                    parseCoord($input['longitud'] ?? null),
                    $tipoEntrega,
                    trim($input['observaciones'] ?? ''),
                    $fechaPedido,
                    $jornadaId,
                    $tipoEntrega,
                    $id
                ]);

                // Sincronizar compradores preservando pagos/comprobantes/entregas de los existentes
                $stmtEx = $pdo->prepare("SELECT * FROM pedido_compradores WHERE pedido_id = ?");
                $stmtEx->execute([$id]);
                $existentesMap = [];
                foreach ($stmtEx->fetchAll() as $rowC) {
                    $existentesMap[(int)$rowC['id']] = $rowC;
                }

                $idsConservados = [];
                $stmtUpdC = $pdo->prepare("
                    UPDATE pedido_compradores SET
                        codigo = ?, nombre = ?, telefono = ?, cantidad = ?, precio_unitario = ?, total = ?,
                        unidades_pagadas = ?, monto_pagado = ?, estado_pago = ?, metodo_pago = ?,
                        pagos_unidades = ?, observaciones = ?
                    WHERE id = ? AND pedido_id = ?
                ");
                $stmtInsC = $pdo->prepare("
                    INSERT INTO pedido_compradores (
                        pedido_id, codigo, nombre, telefono, cantidad, precio_unitario, total,
                        unidades_pagadas, monto_pagado, estado_pago, metodo_pago, pagos_unidades, observaciones
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 'pendiente', 'Pendiente', ?, ?)
                ");

                foreach ($compradoresValidos as $idx => $c) {
                    $cid = (int)($c['id'] ?? 0);
                    $cNombre = trim($c['nombre']);
                    $cCodigo = trim($c['codigo'] ?? '');
                    if ($cCodigo === '') $cCodigo = generarCodigoPersona($cNombre, $idx + 1);
                    $cCant = max(1, (int)($c['cantidad'] ?? 1));
                    $cPrecio = max(0, (float)($c['precio_unitario'] ?? $precio));
                    $cTotal = $cCant * $cPrecio;

                    if ($cid > 0 && isset($existentesMap[$cid])) {
                        $viejoC = $existentesMap[$cid];
                        $unidadesC = normalizarUnidadesPago($viejoC['pagos_unidades'], $cCant, ($viejoC['estado_pago'] === 'pagado' ? 1 : 0), $viejoC['metodo_pago']);
                        $resC = resumenPagosUnidades($unidadesC, $cPrecio);
                        $stmtUpdC->execute([
                            mb_substr($cCodigo, 0, 18, 'UTF-8'),
                            $cNombre,
                            trim($c['telefono'] ?? ''),
                            $cCant,
                            $cPrecio,
                            $cTotal,
                            $resC['unidades_pagadas'],
                            $resC['monto_pagado'],
                            $resC['estado_pago'],
                            $resC['metodo_pago'],
                            json_encode($unidadesC, JSON_UNESCAPED_UNICODE),
                            trim($c['observaciones'] ?? ''),
                            $cid,
                            $id
                        ]);
                        $idsConservados[] = $cid;
                    } else {
                        $unidadesC = normalizarUnidadesPago([], $cCant, 0, 'Pendiente');
                        $stmtInsC->execute([
                            $id,
                            mb_substr($cCodigo, 0, 18, 'UTF-8'),
                            $cNombre,
                            trim($c['telefono'] ?? ''),
                            $cCant,
                            $cPrecio,
                            $cTotal,
                            json_encode($unidadesC, JSON_UNESCAPED_UNICODE),
                            trim($c['observaciones'] ?? '')
                        ]);
                        $idsConservados[] = (int)$pdo->lastInsertId();
                    }
                }

                // Eliminar los compradores que fueron removidos en la edición
                foreach (array_keys($existentesMap) as $oldCid) {
                    if (!in_array($oldCid, $idsConservados, true)) {
                        $pdo->prepare("DELETE FROM pedido_compradores WHERE id = ? AND pedido_id = ?")->execute([$oldCid, $id]);
                    }
                }

                recalcularPedidoDesdeCompradores($pdo, $id);
            }

            $pdo->commit();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'save_pagos_unidades':
            $pedidoId = (int)($input['pedido_id'] ?? 0);
            if ($pedidoId <= 0) {
                throw new Exception('ID de pedido inválido.');
            }
            $stmtP = $pdo->prepare("SELECT * FROM pedidos WHERE id = ?");
            $stmtP->execute([$pedidoId]);
            $pedido = $stmtP->fetch();
            if (!$pedido) {
                throw new Exception('Pedido no encontrado.');
            }

            $pdo->beginTransaction();

            // Soporta actualizar múltiples compradores en un solo guardado (modo grupal) o un pedido individual
            if (isset($input['compradores_pagos']) && is_array($input['compradores_pagos']) && count($input['compradores_pagos']) > 0) {
                $stmtSelC = $pdo->prepare("SELECT * FROM pedido_compradores WHERE id = ? AND pedido_id = ?");
                $stmtUpdC = $pdo->prepare("
                    UPDATE pedido_compradores SET
                        unidades_pagadas = ?, monto_pagado = ?, estado_pago = ?, metodo_pago = ?, pagos_unidades = ?
                    WHERE id = ? AND pedido_id = ?
                ");
                foreach ($input['compradores_pagos'] as $itemC) {
                    $cid = (int)($itemC['comprador_id'] ?? 0);
                    if ($cid <= 0) continue;
                    $stmtSelC->execute([$cid, $pedidoId]);
                    $comp = $stmtSelC->fetch();
                    if (!$comp) continue;
                    $unidades = normalizarUnidadesPago($itemC['pagos_unidades'] ?? [], (int)$comp['cantidad'], 0, 'Pendiente');
                    $res = resumenPagosUnidades($unidades, (float)$comp['precio_unitario']);
                    $stmtUpdC->execute([
                        $res['unidades_pagadas'],
                        $res['monto_pagado'],
                        $res['estado_pago'],
                        $res['metodo_pago'],
                        json_encode($unidades, JSON_UNESCAPED_UNICODE),
                        $cid,
                        $pedidoId
                    ]);
                }
                recalcularPedidoDesdeCompradores($pdo, $pedidoId);
            } elseif (!empty($input['comprador_id'])) {
                $cid = (int)$input['comprador_id'];
                $stmtSelC = $pdo->prepare("SELECT * FROM pedido_compradores WHERE id = ? AND pedido_id = ?");
                $stmtSelC->execute([$cid, $pedidoId]);
                $comp = $stmtSelC->fetch();
                if (!$comp) {
                    throw new Exception('Comprador no encontrado.');
                }
                $unidades = normalizarUnidadesPago($input['pagos_unidades'] ?? [], (int)$comp['cantidad'], 0, 'Pendiente');
                $res = resumenPagosUnidades($unidades, (float)$comp['precio_unitario']);
                $stmtUpdC = $pdo->prepare("
                    UPDATE pedido_compradores SET
                        unidades_pagadas = ?, monto_pagado = ?, estado_pago = ?, metodo_pago = ?, pagos_unidades = ?
                    WHERE id = ? AND pedido_id = ?
                ");
                $stmtUpdC->execute([
                    $res['unidades_pagadas'],
                    $res['monto_pagado'],
                    $res['estado_pago'],
                    $res['metodo_pago'],
                    json_encode($unidades, JSON_UNESCAPED_UNICODE),
                    $cid,
                    $pedidoId
                ]);
                recalcularPedidoDesdeCompradores($pdo, $pedidoId);
            } else {
                $unidades = normalizarUnidadesPago($input['pagos_unidades'] ?? [], (int)$pedido['cantidad'], 0, 'Pendiente');
                $res = resumenPagosUnidades($unidades, (float)$pedido['precio_unitario']);
                $stmtUpdP = $pdo->prepare("
                    UPDATE pedidos SET
                        pagado = ?, estado_pago = ?, unidades_pagadas = ?, monto_pagado = ?, metodo_pago = ?, pagos_unidades = ?
                    WHERE id = ?
                ");
                $stmtUpdP->execute([
                    $res['pagado'],
                    $res['estado_pago'],
                    $res['unidades_pagadas'],
                    $res['monto_pagado'],
                    $res['metodo_pago'],
                    json_encode($unidades, JSON_UNESCAPED_UNICODE),
                    $pedidoId
                ]);
            }

            $pdo->commit();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'toggle_pago':
            $id = (int)($input['id'] ?? 0);
            $pagado = !empty($input['pagado']) ? 1 : 0;
            $metodo = $pagado ? ($input['metodo_pago'] ?? 'Nequi') : 'Pendiente';

            $stmtP = $pdo->prepare("SELECT * FROM pedidos WHERE id = ?");
            $stmtP->execute([$id]);
            $p = $stmtP->fetch();
            if (!$p) throw new Exception('Pedido no encontrado.');

            $pdo->beginTransaction();
            if ((int)$p['es_grupal'] === 1) {
                $stmtComps = $pdo->prepare("SELECT * FROM pedido_compradores WHERE pedido_id = ?");
                $stmtComps->execute([$id]);
                $stmtUpdC = $pdo->prepare("
                    UPDATE pedido_compradores SET
                        unidades_pagadas = ?, monto_pagado = ?, estado_pago = ?, metodo_pago = ?, pagos_unidades = ?
                    WHERE id = ?
                ");
                foreach ($stmtComps->fetchAll() as $c) {
                    $unidades = normalizarUnidadesPago([], (int)$c['cantidad'], $pagado, $metodo);
                    $res = resumenPagosUnidades($unidades, (float)$c['precio_unitario']);
                    $stmtUpdC->execute([
                        $res['unidades_pagadas'],
                        $res['monto_pagado'],
                        $res['estado_pago'],
                        $res['metodo_pago'],
                        json_encode($unidades, JSON_UNESCAPED_UNICODE),
                        (int)$c['id']
                    ]);
                }
                recalcularPedidoDesdeCompradores($pdo, $id);
            } else {
                $unidades = normalizarUnidadesPago([], (int)$p['cantidad'], $pagado, $metodo);
                $res = resumenPagosUnidades($unidades, (float)$p['precio_unitario']);
                $stmt = $pdo->prepare("
                    UPDATE pedidos SET
                        pagado = ?, estado_pago = ?, unidades_pagadas = ?, monto_pagado = ?, metodo_pago = ?, pagos_unidades = ?
                    WHERE id = ?
                ");
                $stmt->execute([
                    $res['pagado'],
                    $res['estado_pago'],
                    $res['unidades_pagadas'],
                    $res['monto_pagado'],
                    $res['metodo_pago'],
                    json_encode($unidades, JSON_UNESCAPED_UNICODE),
                    $id
                ]);
            }
            $pdo->commit();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'upload_comprobante':
            $id = (int)($_POST['id'] ?? 0);
            $compradorId = (int)($_POST['comprador_id'] ?? 0);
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
            $sufijo = $compradorId > 0 ? ('_c' . $compradorId) : '';
            $nombreArchivo = 'comprobante_' . $id . $sufijo . '_' . time() . '.' . $ext;
            $rutaDestino = $dir . '/' . $nombreArchivo;
            if (!move_uploaded_file($_FILES['foto']['tmp_name'], $rutaDestino)) {
                throw new Exception('No se pudo guardar la imagen en el servidor.');
            }
            $rutaRelativa = 'uploads/' . $nombreArchivo;
            if ($compradorId > 0) {
                $stmt = $pdo->prepare("UPDATE pedido_compradores SET comprobante = ? WHERE id = ? AND pedido_id = ?");
                $stmt->execute([$rutaRelativa, $compradorId, $id]);
            } else {
                $stmt = $pdo->prepare("UPDATE pedidos SET comprobante = ? WHERE id = ?");
                $stmt->execute([$rutaRelativa, $id]);
            }
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true, 'comprobante' => $rutaRelativa]);
            break;

        case 'toggle_entrega':
            $id = (int)($input['id'] ?? 0);
            $entregado = !empty($input['entregado']) ? 1 : 0;
            $pdo->beginTransaction();
            $pdo->prepare("UPDATE pedidos SET entregado = ? WHERE id = ?")->execute([$entregado, $id]);
            $pdo->prepare("UPDATE pedido_compradores SET entregado = ? WHERE pedido_id = ?")->execute([$entregado, $id]);
            $pdo->commit();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'toggle_entrega_comprador':
            $pedidoId = (int)($input['pedido_id'] ?? 0);
            $compradorId = (int)($input['comprador_id'] ?? 0);
            $entregado = !empty($input['entregado']) ? 1 : 0;
            if ($pedidoId <= 0 || $compradorId <= 0) {
                throw new Exception('Datos de comprador inválidos.');
            }
            $pdo->beginTransaction();
            $pdo->prepare("UPDATE pedido_compradores SET entregado = ? WHERE id = ? AND pedido_id = ?")->execute([$entregado, $compradorId, $pedidoId]);
            recalcularPedidoDesdeCompradores($pdo, $pedidoId);
            $pdo->commit();
            guardarBackupJSON($pdo, $archivoBackup);
            echo json_encode(['ok' => true]);
            break;

        case 'save_order':
            $ordenes = $input['ordenes'] ?? [];
            $pdo->beginTransaction();
            // Limpiamos orden de puntos de recogida para que nunca entren al orden de ruta
            $pdo->exec("UPDATE pedidos SET orden_ruta = NULL WHERE tipo_entrega = 'recogida'");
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
            $pdo->beginTransaction();
            $pdo->prepare("DELETE FROM pedido_compradores WHERE pedido_id = ?")->execute([$id]);
            $pdo->prepare("DELETE FROM pedidos WHERE id = ?")->execute([$id]);
            $pdo->commit();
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