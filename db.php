<?php
$host = '127.0.0.1';
$db   = 'pedidos_burger_db';$user = 'root';
$pass = '';$charset = 'utf8mb4';

$options = [
    PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
    PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    PDO::ATTR_EMULATE_PREPARES   => false,
];

try {
    $pdoRoot = new PDO("mysql:host=$host;charset=$charset", $user,$pass, $options);$pdoRoot->exec("CREATE DATABASE IF NOT EXISTS `$db` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdoRoot = null;

    $pdo = new PDO("mysql:host=$host;dbname=$db;charset=$charset", $user, $pass,$options);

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
            cocina_lng DECIMAL(11, 8) NOT NULL DEFAULT -76.53200000
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");
    $pdo->exec("INSERT IGNORE INTO config_mapa (id, cocina_lat, cocina_lng) VALUES (1, 3.45160000, -76.53200000)");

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
            metodo_pago ENUM('Pendiente', 'Nequi', 'Daviplata', 'Bancolombia', 'Efectivo') NOT NULL DEFAULT 'Pendiente',
            observaciones TEXT,
            comprobante VARCHAR(255) DEFAULT NULL,
            entregado TINYINT(1) NOT NULL DEFAULT 0,
            orden_ruta INT DEFAULT NULL,
            jornada_id INT DEFAULT NULL,
            fecha_pedido DATE NOT NULL,
            creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    ");

    $colsStmt =$pdo->prepare("
        SELECT COLUMN_NAME
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'pedidos'
    ");
    $colsStmt->execute([$db]);
    $existingCols =$colsStmt->fetchAll(PDO::FETCH_COLUMN);

    if (!in_array('comprobante', $existingCols, true)) {$pdo->exec("ALTER TABLE pedidos ADD COLUMN comprobante VARCHAR(255) DEFAULT NULL");
    }
    if (!in_array('jornada_id', $existingCols, true)) {$pdo->exec("ALTER TABLE pedidos ADD COLUMN jornada_id INT DEFAULT NULL");
    }
} catch (PDOException $e) {
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'Error de conexión a MySQL: ' . $e->getMessage()]);
    exit;
}