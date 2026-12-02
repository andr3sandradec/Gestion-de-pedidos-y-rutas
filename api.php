<?php
header('Content-Type: application/json; charset=utf-8');
require_once 'db.php';

$action = $_GET['action'] ?? '';
$input = json_decode(file_get_contents('php://input'), true) ?? [];

try {
    switch ($action) {
        case 'list':
            $fecha = $_GET['fecha'] ?? '';
            if ($fecha !== '') {
                $stmt = $pdo->prepare("SELECT * FROM pedidos WHERE fecha_pedido = ? ORDER BY COALESCE(orden_ruta, 9999) ASC, id DESC");
                $stmt->execute([$fecha]);
            } else {
                $stmt = $pdo->query("SELECT * FROM pedidos ORDER BY COALESCE(orden_ruta, 9999) ASC, id DESC");
            }
            echo json_encode(['ok' => true, 'data' => $stmt->fetchAll()]);
            break;

        case 'create':
            $cantidad = max(1, (int)($input['cantidad'] ?? 1));
            $precio = max(0, (float)($input['precio_unitario'] ?? 25000));
            $total = $cantidad * $precio;

            $stmt = $pdo->prepare("
                INSERT INTO pedidos (
                    cliente_nombre, telefono, barrio, direccion, latitud, longitud,
                    cantidad, precio_unitario, total, pagado, metodo_pago, observaciones, fecha_pedido
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'Pendiente', ?, ?)
            ");
            $stmt->execute([
                trim($input['cliente_nombre'] ?? ''),
                trim($input['telefono'] ?? ''),
                trim($input['barrio'] ?? ''),
                trim($input['direccion'] ?? ''),
                ($input['latitud'] !== '' && $input['latitud'] !== null) ? (float)$input['latitud'] : null,
                ($input['longitud'] !== '' && $input['longitud'] !== null) ? (float)$input['longitud'] : null,
                $cantidad,
                $precio,
                $total,
                trim($input['observaciones'] ?? ''),
                $input['fecha_pedido'] ?: date('Y-m-d')
            ]);
            echo json_encode(['ok' => true, 'id' => $pdo->lastInsertId()]);
            break;

        case 'update':
            $id = (int)($input['id'] ?? 0);
            $cantidad = max(1, (int)($input['cantidad'] ?? 1));
            $precio = max(0, (float)($input['precio_unitario'] ?? 25000));
            $total = $cantidad * $precio;

            $stmt = $pdo->prepare("
                UPDATE pedidos SET
                    cliente_nombre = ?, telefono = ?, barrio = ?, direccion = ?,
                    latitud = ?, longitud = ?, cantidad = ?, precio_unitario = ?,
                    total = ?, observaciones = ?, fecha_pedido = ?
                WHERE id = ?
            ");
            $stmt->execute([
                trim($input['cliente_nombre'] ?? ''),
                trim($input['telefono'] ?? ''),
                trim($input['barrio'] ?? ''),
                trim($input['direccion'] ?? ''),
                ($input['latitud'] !== '' && $input['latitud'] !== null) ? (float)$input['latitud'] : null,
                ($input['longitud'] !== '' && $input['longitud'] !== null) ? (float)$input['longitud'] : null,
                $cantidad,
                $precio,
                $total,
                trim($input['observaciones'] ?? ''),
                $input['fecha_pedido'] ?: date('Y-m-d'),
                $id
            ]);
            echo json_encode(['ok' => true]);
            break;

        case 'toggle_pago':
            $id = (int)($input['id'] ?? 0);
            $pagado = !empty($input['pagado']) ? 1 : 0;
            $metodo = $pagado ? ($input['metodo_pago'] ?? 'Nequi') : 'Pendiente';
            $stmt = $pdo->prepare("UPDATE pedidos SET pagado = ?, metodo_pago = ? WHERE id = ?");
            $stmt->execute([$pagado, $metodo, $id]);
            echo json_encode(['ok' => true]);
            break;

        case 'upload_comprobante':
            $id = (int)($_POST['id'] ?? 0);
            if ($id <= 0 || empty($_FILES['foto']) || $_FILES['foto']['error'] !== UPLOAD_ERR_OK) {
                throw new Exception('No se recibió una imagen válida.');
            }
            $ext = strtolower(pathinfo($_FILES['foto']['name'], PATHINFO_EXTENSION));
            if (!in_array($ext, ['jpg', 'jpeg', 'png', 'webp'])) {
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
            echo json_encode(['ok' => true, 'comprobante' => $rutaRelativa]);
            break;

        case 'toggle_entrega':
            $id = (int)($input['id'] ?? 0);
            $entregado = !empty($input['entregado']) ? 1 : 0;
            $stmt = $pdo->prepare("UPDATE pedidos SET entregado = ? WHERE id = ?");
            $stmt->execute([$entregado, $id]);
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
            echo json_encode(['ok' => true]);
            break;

        case 'delete':
            $id = (int)($input['id'] ?? 0);
            $stmt = $pdo->prepare("DELETE FROM pedidos WHERE id = ?");
            $stmt->execute([$id]);
            echo json_encode(['ok' => true]);
            break;

        default:
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'Acción no válida']);
    }
} catch (Exception $e) {
    if ($pdo->inTransaction()) {
        $pdo->rollBack();
    }
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
}