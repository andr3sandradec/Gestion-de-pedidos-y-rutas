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
    cocina_lng DECIMAL(11, 8) NOT NULL DEFAULT -76.53200000,
    modo_fin ENUM('ninguno', 'cocina', 'personalizado') NOT NULL DEFAULT 'cocina',
    fin_lat DECIMAL(10, 8) DEFAULT NULL,
    fin_lng DECIMAL(11, 8) DEFAULT NULL
);

INSERT IGNORE INTO config_mapa (id, cocina_lat, cocina_lng, modo_fin)
VALUES (1, 3.45160000, -76.53200000, 'cocina');

CREATE TABLE IF NOT EXISTS costos_ingredientes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    categoria ENUM('ingrediente', 'empaque') NOT NULL DEFAULT 'ingrediente',
    nombre VARCHAR(120) NOT NULL,
    costo_unitario DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS config_finanzas (
    id INT PRIMARY KEY,
    precio_venta_base DECIMAL(10, 2) NOT NULL DEFAULT 25000.00,
    retail_objetivo DECIMAL(6, 2) NOT NULL DEFAULT 40.00,
    gasto_agua DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    gasto_luz DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    gasto_gas DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    gasto_otros DECIMAL(10, 2) NOT NULL DEFAULT 0.00
);

INSERT IGNORE INTO config_finanzas (id, precio_venta_base, retail_objetivo, gasto_agua, gasto_luz, gasto_gas, gasto_otros)
VALUES (1, 25000.00, 40.00, 0.00, 0.00, 0.00, 0.00);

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