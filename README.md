**Control de Pedidos y Rutas — Cali**

**Aplicación web responsive para la gestión de domicilios en Santiago de Cali, diseñada para registrar pedidos en tiempo real, controlar pagos con comprobantes, optimizar rutas de entrega y generar minifacturas listas para enviar por WhatsApp.

Funcionalidades principales:**

- Gestión de pedidos (CRUD): Crear, editar, eliminar y consultar pedidos almacenados en MySQL.

- Control de pagos y comprobantes:

- Resumen en vivo de clientes, total de unidades, dinero recaudado y dinero pendiente.

- Filtros rápidos: Todos, Ya pagaron y Faltan por pagar.

- Subida y visualización de fotos de comprobantes de pago (Nequi, Daviplata, Bancolombia, Efectivo) guardadas en la carpeta uploads/.

- Doble confirmación: Protección contra clics accidentales al editar, borrar, registrar/quitar pagos o marcar entregas.

- Mapa interactivo de Cali (Leaflet + OpenStreetMap + Vista Satélite):

- Buscador optimizado para nomenclatura de Cali (ej. Carrera 1a 12#70-34).

- Detección automática de barrio y dirección al hacer clic en el mapa o arrastrar el pin (margen visual de 15 m).

- Código de colores en los marcadores: Amarillo (ya pagó) y Rojo (sin pagar).

**Optimización de rutas y GPS:**

- Calcula el orden más corto de entregas usando OSRM sobre calles reales de Cali.

- Genera enlaces directos a Google Maps (ruta completa por tandas de hasta 10 paradas) y Waze (parada por parada).

- Minifactura en imagen (PNG): Genera un comprobante con el logo de la marca (logo.png), detalle del pedido, observaciones y estado de pago, descargable con un clic para compartir por WhatsApp.

**Estructura del proyecto**

C:\xampp\htdocs\pedidos_burger\
├── api.php          # Backend en PHP (endpoints REST para pedidos, pagos, fotos y rutas)
├── app.js           # Lógica del frontend, mapa, optimizador OSRM y minifacturas
├── database.sql     # Script SQL para crear la base de datos y tablas
├── db.php           # Conexión PDO a MySQL
├── index.html       # Interfaz principal (Bootstrap 5 + Leaflet + html2canvas)
├── logo.png         # Logo de la marca (aparece en la barra superior y minifactura)
└── uploads/         # Carpeta creada automáticamente para las fotos de comprobantes


**Requisitos previos:**

XAMPP (con Apache y MySQL).

Visual Studio Code (opcional, recomendado para manejar la terminal).

Cloudflare Tunnel (cloudflared) para acceder desde celulares o portátiles en otras redes.


**Instalación y puesta en marcha local:**

Ubicar el proyecto:
Copia la carpeta pedidos_burger dentro de:

C:\xampp\htdocs\pedidos_burger


Encender XAMPP:
Abre el Panel de Control de XAMPP y dale Start a Apache y MySQL.

Crear la base de datos:

Entra en tu navegador a http://localhost/phpmyadmin.

Ve a la pestaña SQL, pega el contenido de database.sql y dale Continuar.

(Si ya tenías la base creada sin la columna de fotos, ejecuta: ALTER TABLE pedidos ADD COLUMN comprobante VARCHAR(255) DEFAULT NULL;)

Abrir en tu computador:

http://localhost/pedidos_burger/


**Instalación de Cloudflare Tunnel (acceso desde cualquier red)**

Cloudflare Tunnel crea un enlace público seguro (https://...) conectado directamente a tu XAMPP local, sin necesidad de estar en el mismo Wi-Fi.


**1. Instalar cloudflared (solo se hace una vez)
**
Abre la terminal en Visual Studio Code (Ctrl + Ñ) y ejecuta:

winget install --id Cloudflare.cloudflared


Si solicita aceptar los términos de origen ([Y/N]), escribe y y presiona Enter.

(Si al terminar el comando cloudflared aún no es reconocido, cierra y vuelve a abrir la terminal de VS Code, o ejecuta:

$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")


**2. Iniciar el túnel para abrir la página web
**
Con Apache y MySQL encendidos en XAMPP, ejecuta este comando en la terminal:

cloudflared tunnel --url http://localhost:80


**3. Abrir en el celular o en otro computador
**
En unos segundos, la terminal mostrará un recuadro con una URL temporal similar a:

https://ejemplo-aleatorio.trycloudflare.com


Para abrir la aplicación, agrega /pedidos_burger/ al final del enlace:

https://ejemplo-aleatorio.trycloudflare.com/pedidos_burger/


**Acceso en el mismo Wi-Fi (sin Cloudflare)
**
Abre la terminal y ejecuta ipconfig para ver tu Dirección IPv4 (ej. 192.168.8.11).

En el celular o portátil conectado al mismo Wi-Fi, entra a:

http://TU_IPV4/pedidos_burger/


Si no carga, permite el puerto TCP 80 en las reglas de entrada del Firewall de Windows Defender.

**⚠️ Notas importantes ⚠️**

Persistencia de datos: La base de datos vive en tu MySQL local (XAMPP). Cerrar Cloudflare o apagar el computador no borra los pedidos guardados.

Enlace temporal: Cada vez que cierres la terminal (Ctrl + C) y vuelvas a ejecutar cloudflared tunnel --url http://localhost:80, se generará un enlace nuevo para compartir.

Mantener activo: Mientras estén tomando o repartiendo pedidos, mantén encendido XAMPP (Apache y MySQL) y la terminal de Cloudflare abierta.
