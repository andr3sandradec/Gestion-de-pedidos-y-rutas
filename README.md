Control de Pedidos y Rutas — Cali

Aplicacion web responsive para la gestion de domicilios en Santiago de Cali, disenada para registrar pedidos en tiempo real, controlar pagos con comprobantes, separar jornadas, mover la cocina entre puntos de preparacion, optimizar rutas de entrega y generar minifacturas listas para enviar por WhatsApp.

Funcionalidades principales:

Gestion de pedidos (CRUD): Crear, editar, eliminar y consultar pedidos almacenados en MySQL.

Jornadas por fecha, horario y actividad: Crear y separar jornadas (por ejemplo, viernes de hamburguesas o sabado de postres), filtrar pedidos por jornada o ver todos sin perder registros anteriores.

Cocina movible (2 o mas puntos): Arrastrar el icono de la cocina en el mapa o usar el boton Mover Cocina para cambiar el punto de partida. La ubicacion se guarda en MySQL y en el respaldo JSON.

Control de pagos y comprobantes:

Resumen en vivo de clientes, total de unidades, dinero recaudado y dinero pendiente.

Filtros rapidos: Todos, Ya pagaron y Faltan por pagar.

Subida y visualizacion de fotos de comprobantes de pago (Nequi, Daviplata, Bancolombia, Efectivo) guardadas en la carpeta uploads/.

Doble confirmacion: Proteccion contra clics accidentales al editar, borrar, registrar o quitar pagos, marcar entregas o eliminar jornadas.

Mapa interactivo de Cali (Leaflet + OpenStreetMap + Vista Satelite):

Buscador optimizado para nomenclatura de Cali (ej. Carrera 1a 12#70-34).

Deteccion automatica de barrio y direccion al hacer clic en el mapa o arrastrar el pin (margen visual de 15 m).

Puntos interactivos con las mismas acciones de la tabla y codigo de colores: Amarillo (ya pago) y Rojo (sin pagar).

Optimizacion de rutas y GPS:

Calcula el orden mas corto de entregas desde la cocina actual usando OSRM sobre calles reales de Cali.

Genera enlaces directos a Google Maps (ruta completa por tandas de hasta 10 paradas) y Waze (parada por parada).

Minifactura en imagen (PNG): Genera un comprobante con el logo de la marca (logo.png), detalle del pedido, observaciones y estado de pago, descargable con un clic para compartir por WhatsApp.

Respaldo automatico en JSON para Git/GitHub: Cada cambio en pedidos, jornadas o cocina actualiza automaticamente backup_pedidos.json para tener respaldo portable sin bases de datos de pago en la nube.

Estructura del proyecto:
C:\xampp\htdocs\Gestion-de-pedidos-y-rutas\

SQL\database.sql # Script SQL para crear la base de datos y tablas (jornadas, config_mapa, pedidos)

api.php # Backend en PHP (endpoints REST, cocina, jornadas, fotos y respaldo JSON)

app.js # Logica del frontend, mapa, optimizador OSRM y minifacturas

backup_pedidos.json # Respaldo espejo automatico generado al guardar, editar o borrar datos

db.php # Conexion PDO a MySQL y auto-migracion segura de tablas y columnas

index.html # Interfaz principal (Bootstrap 5 + Leaflet + html2canvas)

logo.png # Logo de la marca (aparece en la barra superior y minifactura)

README.md # Documentacion del proyecto

uploads/ # Carpeta creada automaticamente para las fotos de comprobantes

Requisitos previos:

XAMPP (con Apache y MySQL).

Visual Studio Code (opcional, recomendado para manejar la terminal).

Cloudflare Tunnel (cloudflared) para acceder desde celulares o portatiles en otras redes.

Git / GitHub (opcional, recomendado mantener el repositorio en Privado por contener datos de clientes).

Instalacion y puesta en marcha local:

Ubicar o clonar el proyecto: Coloca o clona la carpeta dentro de:
C:\xampp\htdocs\Gestion-de-pedidos-y-rutas
(No importa desde que archivo abras la terminal en VS Code; verifica que el prompt este en C:\xampp\htdocs\Gestion-de-pedidos-y-rutas o escribe cd C:\xampp\htdocs\Gestion-de-pedidos-y-rutas).

Encender XAMPP: Abre el Panel de Control de XAMPP y dale Start a Apache y MySQL.

Crear o actualizar la base de datos:
db.php crea automaticamente la base de datos pedidos_burger_db y las tablas jornadas, config_mapa y pedidos (y agrega columnas faltantes sin borrar pedidos existentes).
Tambien puedes importar manualmente SQL\database.sql desde http://localhost/phpmyadmin en la pestana Importar o SQL.
Si clonas el proyecto en otro PC y MySQL esta vacio, al abrir la aplicacion se restaura automaticamente desde backup_pedidos.json.

Abrir en tu computador:
http://localhost/Gestion-de-pedidos-y-rutas/

Instalacion de Cloudflare Tunnel (acceso desde cualquier red):
Cloudflare Tunnel crea un enlace publico seguro (https://...) conectado directamente a tu XAMPP local, sin necesidad de estar en el mismo Wi-Fi.

Instalar cloudflared (solo se hace una vez por equipo):
Abre la terminal en Visual Studio Code (Ctrl + N) y ejecuta:
winget install --id Cloudflare.cloudflared
Si solicita aceptar los terminos de origen ([Y/N]), escribe y y presiona Enter.
(Si al terminar el comando cloudflared aun no es reconocido, recarga el PATH en la terminal con:
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User"))

Iniciar el tunel para abrir la pagina web:
Con Apache y MySQL encendidos en XAMPP, ejecuta este comando en la terminal:
cloudflared tunnel --protocol http2 --url http://localhost:80

Abrir en el celular o en otro computador:
En unos segundos, la terminal mostrara un recuadro con una URL temporal similar a:
https://ejemplo-aleatorio.trycloudflare.com
Busca el recuadro Your quick Tunnel has been created!, espera a ver Registered tunnel connection y para abrir la aplicacion agrega /Gestion-de-pedidos-y-rutas/ al final del enlace:
https://ejemplo-aleatorio.trycloudflare.com/Gestion-de-pedidos-y-rutas/

Acceso en el mismo Wi-Fi (sin Cloudflare):

Abre la terminal y ejecuta ipconfig para ver tu Direccion IPv4 (ej. 192.168.1.5).

En el celular o portatil conectado al mismo Wi-Fi, entra a:
http://TU_IPV4/Gestion-de-pedidos-y-rutas/

Si no carga, permite el puerto TCP 80 en las reglas de entrada del Firewall de Windows Defender.

Sincronizacion con GitHub (backup_pedidos.json):

Subir cambios y respaldo:
git add .
git commit -m "respaldo pedidos y configuracion"
git push

Forzar carga del JSON en otro PC tras un git pull:
Entra una vez a:
http://localhost/Gestion-de-pedidos-y-rutas/api.php?action=restaurar_backup

Errores comunes y como corregirlos:

cloudflared : El termino 'cloudflared' no se reconoce: La terminal no cargo el PATH actualizado o falta instalarlo. Recarga el PATH con $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User") o ejecuta & "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --protocol http2 --url http://localhost:80. Si no existe, instalalo con winget install --id Cloudflare.cloudflared.

Error 1033 (Cloudflare Tunnel error): Se cerro la terminal del tunel, el PC se suspendio, el enlace es viejo o la red bloqueo QUIC. Verifica que la terminal siga abierta con Registered tunnel connection o presiona Ctrl + C y vuelve a correr cloudflared tunnel --protocol http2 --url http://localhost:80 para obtener un enlace nuevo.

Not Found en Apache: Falta el nombre de la carpeta al final de la URL o los archivos quedaron dentro de una subcarpeta extra. Revisa con dir que index.html este directo en Gestion-de-pedidos-y-rutas y abre https://tu-link.trycloudflare.com/Gestion-de-pedidos-y-rutas/.

Forbidden en Apache: Permisos restrictivos en Apache. Abre C:\xampp\apache\conf\httpd.conf (code C:\xampp\apache\conf\httpd.conf), busca <Directory "C:/xampp/htdocs">, verifica que tenga Require all granted, guarda y reinicia Apache en XAMPP.

Parse error o respuesta invalida del servidor en api.php: Caracteres extranos o errores de sintaxis al copiar o pegar en PHP 8. Revisa con C:\xampp\php\php.exe -l C:\xampp\htdocs\Gestion-de-pedidos-y-rutas\api.php y reemplaza api.php por una copia limpia si reporta error.

php : El termino 'php' no se reconoce: C:\xampp\php no esta en el PATH. Usa C:\xampp\php\php.exe en lugar de php.

Notas importantes:

Persistencia de datos: La base de datos vive en tu MySQL local (XAMPP) y se respalda en backup_pedidos.json. Cerrar Cloudflare o apagar el computador no borra los pedidos guardados.

Enlace temporal: Cada vez que cierres la terminal (Ctrl + C) y vuelvas a ejecutar cloudflared, se generara un enlace nuevo para compartir.

Mantener activo: Mientras esten tomando o repartiendo pedidos, manten encendido XAMPP (Apache y MySQL) y la terminal de Cloudflare abierta.