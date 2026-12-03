<?php
$host = '127.0.0.1';
$db   = 'pedidos_burger_db';
$user = 'root';
$pass = '';
$charset = 'utf8mb4';

$options = [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES   => false,
];

try {
    $pdoRoot = new PDO("mysql:host=$host;charset=$charset", $user, $pass, $options);
    $pdoRoot->exec("CREATE DATABASE IF NOT EXISTS `$db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdoRoot = null;

    $pdo = new PDO("mysql:host=$host;dbname=$db;charset=$charset", $user, $pass, $options);

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS jornadas (
            id INT AUTO_INCREMENT PRIMARY KEY,
            fecha DATE NOT NULL,
            horario VARCHAR(80) NOT NULL DEFAULT '6:30 PM - 8:30 PM',
            actividad VARCHAR(120) NOT NULL DEFAULT 'Hamburguesas',
            creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS config_mapa (
            id INT PRIMARY KEY,
            cocina_lat DECIMAL(10, 8) NOT NULL DEFAULT 3.45160000,
            cocina_lng DECIMAL(11, 8) NOT NULL DEFAULT -76.53200000,
            modo_fin ENUM('ninguno', 'cocina', 'personalizado') NOT NULL DEFAULT 'cocina',
            fin_lat DECIMAL(10, 8) DEFAULT NULL,
            fin_lng DECIMAL(11, 8) DEFAULT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $colsMapaStmt = $pdo->prepare("
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'config_mapa'
    ");
    $colsMapaStmt->execute([$db]);
    $existingMapaCols = $colsMapaStmt->fetchAll(PDO::FETCH_COLUMN);
    if (!in_array('modo_fin', $existingMapaCols, true)) {
        $pdo->exec("ALTER TABLE config_mapa ADD COLUMN modo_fin ENUM('ninguno', 'cocina', 'personalizado') NOT NULL DEFAULT 'cocina'");
    }
    if (!in_array('fin_lat', $existingMapaCols, true)) {
        $pdo->exec("ALTER TABLE config_mapa ADD COLUMN fin_lat DECIMAL(10, 8) DEFAULT NULL");
    }
    if (!in_array('fin_lng', $existingMapaCols, true)) {
        $pdo->exec("ALTER TABLE config_mapa ADD COLUMN fin_lng DECIMAL(11, 8) DEFAULT NULL");
    }

    $pdo->exec("INSERT IGNORE INTO config_mapa (id, cocina_lat, cocina_lng, modo_fin) VALUES (1, 3.45160000, -76.53200000, 'cocina')");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS costos_ingredientes (
            id INT AUTO_INCREMENT PRIMARY KEY,
            categoria ENUM('ingrediente', 'empaque') NOT NULL DEFAULT 'ingrediente',
            nombre VARCHAR(120) NOT NULL,
            costo_unitario DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $colsIngStmt = $pdo->prepare("
        SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'costos_ingredientes'
    ");
    $colsIngStmt->execute([$db]);
    $existingIngCols = $colsIngStmt->fetchAll(PDO::FETCH_COLUMN);
    if (!in_array('categoria', $existingIngCols, true)) {
        $pdo->exec("ALTER TABLE costos_ingredientes ADD COLUMN categoria ENUM('ingrediente', 'empaque') NOT NULL DEFAULT 'ingrediente' AFTER id");
    }

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS config_finanzas (
            id INT PRIMARY KEY,
            precio_venta_base DECIMAL(10, 2) NOT NULL DEFAULT 25000.00,
            retail_objetivo DECIMAL(6, 2) NOT NULL DEFAULT 40.00,
            gasto_agua DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            gasto_luz DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            gasto_gas DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
            gasto_otros DECIMAL(10, 2) NOT NULL DEFAULT 0.00
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
    $pdo->exec("INSERT IGNORE INTO config_finanzas (id, precio_venta_base, retail_objetivo, gasto_agua, gasto_luz, gasto_gas, gasto_otros) VALUES (1, 25000.00, 40.00, 0.00, 0.00, 0.00, 0.00)");

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS pedidos (
            id INT AUTO_INCREMENT PRIMARY KEY,
            cliente_nombre VARCHAR(120) NOT NULL,
            telefono VARCHAR(30) DEFAULT '',
            barrio VARCHAR(100) NOT NULL,
            direccion VARCHAR(220) NOT NULL,
            latitud DECIMAL(10, 8) DEFAULT NULL,
            longitud DECIMAL(11, 8) DEFAULT NULL,
            cantidad INT NOT NULL DEFAULT 1,
            precio_unitario DECIMAL(10, 2) NOT NULL DEFAULT 25000.00,
            total DECIMAL(10, 2) NOT NULL DEFAULT 25000.00,
            pagado TINYINT(1) NOT NULL DEFAULT 0,
            metodo_pago VARCHAR(60) NOT NULL DEFAULT 'Pendiente',
            observaciones TEXT,
            comprobante VARCHAR(255) DEFAULT NULL,
            entregado TINYINT(1) NOT NULL DEFAULT 0,
            orden_ruta INT DEFAULT NULL,
            jornada_id INT DEFAULT NULL,
            fecha_pedido DATE NOT NULL,
            creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $colsStmt = $pdo->prepare("
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'pedidos'
    ");
    $colsStmt->execute([$db]);
    $existingCols = $colsStmt->fetchAll(PDO::FETCH_COLUMN);

    if (!in_array('comprobante', $existingCols, true)) {
        $pdo->exec("ALTER TABLE pedidos ADD COLUMN comprobante VARCHAR(255) DEFAULT NULL");
    }
    if (!in_array('jornada_id', $existingCols, true)) {
        $pdo->exec("ALTER TABLE pedidos ADD COLUMN jornada_id INT DEFAULT NULL");
    }

    $tipoMetodoStmt = $pdo->prepare("
        SELECT DATA_TYPE
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'pedidos' AND COLUMN_NAME = 'metodo_pago'
    ");
    $tipoMetodoStmt->execute([$db]);
    if ($tipoMetodoStmt->fetchColumn() === 'enum') {
        $pdo->exec("ALTER TABLE pedidos MODIFY COLUMN metodo_pago VARCHAR(60) NOT NULL DEFAULT 'Pendiente'");
    }
    
} catch (PDOException $e) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'Error de conexión a MySQL: ' . $e->getMessage()]);
    exit;
}
