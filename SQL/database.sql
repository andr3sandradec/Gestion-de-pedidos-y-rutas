CREATE DATABASE IF NOT EXISTS pedidos_burger_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE pedidos_burger_db;

CREATE TABLE IF NOT EXISTS jornadas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    fecha DATE NOT NULL,
    horario VARCHAR(80) NOT NULL DEFAULT '6:30 PM - 8:30 PM',
    actividad VARCHAR(120) NOT NULL DEFAULT 'Hamburguesas',
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS config_mapa (
    id INT PRIMARY KEY,
    cocina_lat DECIMAL(10, 8) NOT NULL DEFAULT 3.45160000,
    cocina_lng DECIMAL(11, 8) NOT NULL DEFAULT -76.53200000
);

INSERT IGNORE INTO config_mapa (id, cocina_lat, cocina_lng)
VALUES (1, 3.45160000, -76.53200000);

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
);