# Control de Pedidos y Rutas — Cali

**Sistema web de gestión de domicilios, pedidos y logística de entregas.**

## 1. Descripción del proyecto

Control de Pedidos y Rutas es una aplicación web responsive desarrollada para facilitar la administración de pedidos y domicilios en Santiago de Cali, Colombia.

El sistema centraliza la gestión de pedidos, el seguimiento de pagos, la organización de jornadas de trabajo, la ubicación de puntos de preparación y la planificación de rutas de entrega mediante un mapa interactivo.

Su objetivo principal es ofrecer una herramienta práctica y organizada para negocios de comida y emprendimientos que necesitan controlar sus operaciones diarias, reducir errores en la gestión de pedidos y optimizar los tiempos de entrega.

La aplicación cuenta con almacenamiento persistente en MySQL, generación automática de respaldos en formato JSON y acceso remoto mediante Cloudflare Tunnel.

## 2. Funcionalidades principales

### 2.1. Gestión de pedidos (CRUD)

Administración completa de los pedidos registrados en el sistema.

- Crear nuevos pedidos.
- Consultar los pedidos existentes.
- Editar información de pedidos registrados.
- Eliminar pedidos mediante confirmación.
- Almacenar toda la información en una base de datos MySQL.
- Conservar los registros anteriores independientemente de la jornada seleccionada.

### 2.2. Gestión de jornadas

Permite organizar los pedidos según la fecha, el horario y la actividad comercial.

Por ejemplo:
- Viernes de hamburguesas.
- Sábado de postres.
- Domingo de promociones especiales.

Funcionalidades:
- Crear y eliminar jornadas.
- Asignar fechas y actividades.
- Consultar los pedidos correspondientes a cada jornada.
- Filtrar entre una jornada específica y la totalidad de los pedidos.
- Mantener los registros históricos de jornadas anteriores.

### 2.3. Gestión de puntos de preparación (Cocina)

El sistema permite trabajar con dos o más puntos de preparación, facilitando la organización de las entregas cuando el lugar de despacho cambia.

- Visualizar la ubicación actual de la cocina en el mapa.
- Arrastrar el marcador para modificar su posición.
- Cambiar la ubicación mediante el botón «Mover Cocina».
- Actualizar el punto de partida utilizado por el optimizador de rutas.
- Guardar automáticamente la ubicación seleccionada en MySQL y en el respaldo JSON.

### 2.4. Control de pagos y comprobantes

Seguimiento del estado financiero de los pedidos mediante información actualizada en tiempo real.

**Indicadores generales:**
- Cantidad de clientes registrados.
- Total de unidades solicitadas.
- Dinero recaudado.
- Dinero pendiente por cobrar.

**Filtros de pago:**
- Todos: muestra la totalidad de los pedidos.
- Ya pagaron: muestra los pedidos con pago confirmado.
- Faltan por pagar: identifica los pedidos pendientes.

**Comprobantes:**
- Subida de fotografías de comprobantes de pago.
- Visualización de las imágenes registradas.
- Almacenamiento local de archivos en la carpeta `uploads/`.
- Compatibilidad con comprobantes de Nequi, Daviplata, Bancolombia y pagos en efectivo.

### 2.5. Mapa interactivo de Cali

Integración de Leaflet y OpenStreetMap para visualizar los domicilios y administrar sus ubicaciones geográficas.

**Características:**
- Mapa interactivo con vista convencional y satelital.
- Buscador adaptado a la nomenclatura de direcciones de Cali.

Ejemplo: `Carrera 1a 12#70-34`.

- Detección de dirección y barrio al seleccionar una ubicación en el mapa.
- Posibilidad de modificar las coordenadas arrastrando el marcador.
- Margen visual de referencia de 15 metros para la ubicación seleccionada.
- Marcadores interactivos vinculados con los pedidos de la tabla.
- Acceso a las mismas acciones disponibles en la gestión de pedidos.

**Identificación visual de pagos:**
- Amarillo: pedido pagado.
- Rojo: pedido pendiente de pago.

### 2.6. Optimización de rutas y GPS

El sistema incorpora un optimizador de recorridos que calcula el orden de entrega de los domicilios tomando como referencia la ubicación actual de la cocina.

Utiliza OSRM (Open Source Routing Machine) para calcular recorridos sobre la infraestructura vial disponible.

**Funcionalidades:**
- Cálculo del orden optimizado de las entregas.
- Utilización de calles reales de Cali para determinar los recorridos.
- Actualización de las rutas cuando cambia la ubicación de la cocina.
- Generación de enlaces de navegación para Google Maps.
- División de recorridos en tandas de hasta 10 paradas.
- Generación de enlaces individuales para cada destino en Waze.

### 2.7. Generación de minifacturas

Generación automática de comprobantes visuales en formato PNG para compartir los detalles de cada pedido.

La minifactura incluye:
- Logo de la marca (`logo.png`).
- Información del pedido.
- Detalle de los productos.
- Observaciones adicionales.
- Valor correspondiente.
- Estado del pago.

La imagen se genera mediante `html2canvas` y puede descargarse directamente para compartirla por WhatsApp.

### 2.8. Respaldo automático de información

El sistema genera un respaldo en formato JSON mediante el archivo `backup_pedidos.json`.

Cada vez que se realizan modificaciones en los pedidos, las jornadas o la configuración de la cocina, se actualiza el respaldo para mantener una copia portable de la información.

**Ventajas:**
- Recuperación de información ante pérdidas de datos en MySQL.
- Facilidad para trasladar la información entre equipos.
- Restauración de registros en una instalación nueva.
- Posibilidad de mantener respaldos mediante Git y GitHub.

## 3. Tecnologías utilizadas

| Tecnología | Función |
|---|---|
| HTML5 | Estructura de la interfaz. |
| CSS3 | Estilos y diseño responsive. |
| JavaScript | Lógica del frontend e interacciones. |
| Bootstrap 5 | Componentes y diseño adaptable. |
| PHP 8 | Backend y API de comunicación. |
| MySQL | Almacenamiento persistente de información. |
| PDO | Conexión y consultas a la base de datos. |
| Leaflet | Implementación del mapa interactivo. |
| OpenStreetMap | Información cartográfica. |
| OSRM | Optimización de recorridos. |
| html2canvas | Generación de minifacturas en imágenes. |
| JSON | Respaldo y recuperación de información. |
| Cloudflare Tunnel | Acceso remoto a la aplicación. |

## 4. Estructura del proyecto

Ubicación principal:

`C:\xampp\htdocs\Gestion-de-pedidos-y-rutas\`

```text
Gestion-de-pedidos-y-rutas/
│
├── SQL/
│   └── database.sql
│
├── uploads/
│   └── Comprobantes de pago
│
├── api.php
├── app.js
├── backup_pedidos.json
├── db.php
├── index.html
├── logo.png
└── README.md
```

**Descripción de los archivos principales:**

- `SQL/database.sql`: script SQL para la creación de la base de datos y sus tablas: `jornadas`, `config_mapa` y `pedidos`.
- `api.php`: backend de la aplicación. Gestiona los endpoints de la API, pedidos, jornadas, cocina, comprobantes y respaldos.
- `app.js`: contiene la lógica del frontend, las interacciones con el mapa, la optimización de rutas y la generación de minifacturas.
- `backup_pedidos.json`: archivo de respaldo automático de los pedidos y configuraciones.
- `db.php`: establece la conexión PDO con MySQL y realiza la creación o actualización de tablas y columnas necesarias.
- `index.html`: interfaz principal construida con Bootstrap 5 y Leaflet.
- `logo.png`: imagen de identidad visual utilizada en la aplicación y las minifacturas.
- `README.md`: documentación técnica y guía de instalación.
- `uploads/`: directorio destinado al almacenamiento de fotografías de comprobantes de pago.

## 5. Requisitos previos

Para ejecutar el proyecto se necesitan los siguientes componentes:

| Requisito | Descripción |
|---|---|
| XAMPP | Servidor local con Apache y MySQL. |
| PHP 8 | Entorno de ejecución del backend. |
| MySQL | Sistema de gestión de bases de datos. |
| Visual Studio Code | Editor de código recomendado. |
| Git | Control de versiones (opcional). |
| GitHub | Repositorio remoto y almacenamiento de respaldos (opcional). |
| Cloudflare Tunnel | Acceso remoto desde redes externas (opcional). |

## 6. Instalación y puesta en marcha

### 6.1. Descargar o clonar el proyecto

Ubicar la carpeta del proyecto dentro del directorio de publicación de XAMPP:

`C:\xampp\htdocs\Gestion-de-pedidos-y-rutas`

Si se utiliza una terminal de Visual Studio Code, verificar que se encuentre en la carpeta del proyecto:

```powershell
cd C:\xampp\htdocs\Gestion-de-pedidos-y-rutas
```

### 6.2. Iniciar los servicios de XAMPP

1. Abrir el panel de control de XAMPP.
2. Iniciar Apache.
3. Iniciar MySQL.
4. Verificar que ambos servicios se encuentren activos.

### 6.3. Crear o actualizar la base de datos

El archivo `db.php` se encarga automáticamente de:

- Crear la base de datos `pedidos_burger_db` cuando no existe.
- Crear las tablas `jornadas`, `config_mapa` y `pedidos`.
- Incorporar columnas faltantes sin eliminar los registros existentes.
- Recuperar la información desde `backup_pedidos.json` cuando la base de datos está vacía y existe un respaldo válido.

También es posible importar manualmente el script SQL:

1. Abrir [phpMyAdmin](http://localhost/phpmyadmin).
2. Ingresar a la pestaña SQL o Importar.
3. Seleccionar el archivo `SQL/database.sql`.
4. Ejecutar la importación.

### 6.4. Acceder a la aplicación

Una vez iniciados los servicios, abrir:

[http://localhost/Gestion-de-pedidos-y-rutas/](http://localhost/Gestion-de-pedidos-y-rutas/)

La aplicación estará disponible desde el equipo donde se encuentra instalado XAMPP.

## 7. Acceso remoto mediante Cloudflare Tunnel

Cloudflare Tunnel permite publicar temporalmente la aplicación local mediante una dirección HTTPS, sin necesidad de configurar directamente una dirección IP pública ni abrir puertos de entrada en el router.

Esto permite acceder a la aplicación desde celulares y computadores conectados a otras redes.

### 7.1. Instalar cloudflared

La instalación se realiza una sola vez por equipo.

Abrir una terminal de PowerShell y ejecutar:

```powershell
winget install --id Cloudflare.cloudflared
```

Si solicita aceptar los términos de origen, escribir `Y` y presionar Enter.

Si el comando todavía no es reconocido, actualizar el PATH de la terminal:

```powershell
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
```

### 7.2. Iniciar el túnel

Con Apache y MySQL activos, ejecutar:

```powershell
cloudflared tunnel --protocol http2 --url http://localhost:80
```

Esperar hasta que la terminal muestre el mensaje:

`Your quick Tunnel has been created!`

Posteriormente, verificar que aparezca:

`Registered tunnel connection`

### 7.3. Acceder desde otros dispositivos

Cloudflare generará una dirección temporal similar a:

`https://ejemplo-aleatorio.trycloudflare.com`

Para ingresar a la aplicación, agregar el nombre de la carpeta al final:

`https://ejemplo-aleatorio.trycloudflare.com/Gestion-de-pedidos-y-rutas/`

**Importante:** el túnel debe permanecer activo mientras se utiliza la aplicación desde otros dispositivos.

## 8. Acceso desde dispositivos conectados a la misma red Wi-Fi

También es posible acceder a la aplicación sin utilizar Cloudflare Tunnel, siempre que los dispositivos estén conectados a la misma red local.

### Procedimiento

1. Abrir PowerShell.
2. Ejecutar:

```powershell
ipconfig
```

3. Identificar la dirección IPv4 del equipo donde se ejecuta XAMPP.

Ejemplo:

`192.168.1.5`

4. Desde el celular o computador conectado a la misma red, ingresar:

`http://192.168.1.5/Gestion-de-pedidos-y-rutas/`

Si no se puede establecer la conexión, verificar las reglas de entrada del Firewall de Windows Defender y permitir el tráfico TCP por el puerto 80.

## 9. Sincronización y respaldos mediante GitHub

El proyecto permite utilizar Git y GitHub para mantener sincronizados los archivos de la aplicación y el respaldo JSON.

### 9.1. Subir los cambios

Después de realizar modificaciones, ejecutar:

```bash
git add .
git commit -m "Respaldo de pedidos y configuracion"
git push
```

### 9.2. Actualizar otro equipo

En el segundo equipo, ejecutar:

```bash
git pull
```

Esto actualizará los archivos del proyecto y descargará el respaldo JSON disponible en el repositorio.

### 9.3. Restaurar la información

Si MySQL está vacío y se necesita cargar manualmente la información del respaldo, ingresar a:

`http://localhost/Gestion-de-pedidos-y-rutas/api.php?action=restaurar_backup`

La aplicación utilizará el archivo `backup_pedidos.json` para recuperar los registros correspondientes.

**Recomendación de seguridad:** el repositorio debe mantenerse privado si contiene información de clientes. También se deben excluir credenciales, comprobantes de pago y otros archivos sensibles. No es recomendable utilizar GitHub como mecanismo de sincronización de datos operativos entre varios equipos mientras diferentes personas puedan modificar la misma información.

## 10. Errores frecuentes y soluciones

| Problema | Posible solución |
|---|---|
| `cloudflared` no se reconoce | Actualizar el PATH o reinstalar cloudflared mediante winget. |
| Error 1033 de Cloudflare | Verificar que el túnel siga activo. Si se cerró, iniciarlo nuevamente para obtener otro enlace. |
| Apache muestra Not Found | Verificar que la carpeta del proyecto esté correctamente ubicada y que la URL incluya `Gestion-de-pedidos-y-rutas/`. |
| Apache muestra Forbidden | Revisar los permisos de acceso en `httpd.conf` y verificar que el directorio tenga `Require all granted`. |
| Error de sintaxis en `api.php` | Comprobar la sintaxis utilizando PHP desde la terminal. |
| PHP no se reconoce | Ejecutar PHP mediante su ruta completa dentro de XAMPP. |
| No se cargan los comprobantes | Comprobar los permisos de escritura de la carpeta `uploads/`. |
| No se recuperan los pedidos | Verificar que exista `backup_pedidos.json` y que MySQL esté correctamente configurado. |

**Comandos útiles de diagnóstico:**

Comprobar la sintaxis de PHP:

```powershell
C:\xampp\php\php.exe -l C:\xampp\htdocs\Gestion-de-pedidos-y-rutas\api.php
```

Ejecutar Cloudflare mediante su ruta completa, si no se reconoce el comando:

```powershell
& "C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --protocol http2 --url http://localhost:80
```

Actualizar el PATH de PowerShell:

```powershell
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
```

## 11. Seguridad y consideraciones importantes

- La información de los pedidos se almacena inicialmente en una base de datos MySQL local.
- El respaldo JSON debe mantenerse actualizado y protegido.
- Las fotografías de comprobantes pueden contener información financiera de los clientes y deben tratarse como archivos privados.
- Las credenciales de conexión a MySQL no deben publicarse en repositorios públicos.
- La exposición de la aplicación mediante Cloudflare Tunnel permite el acceso desde redes externas; por tanto, no debe considerarse un sistema protegido para uso público hasta implementar autenticación y autorización.
- Los respaldos en GitHub no sustituyen una estrategia de copias de seguridad independiente.
- Los servicios externos de mapas y optimización de rutas dependen de su disponibilidad y de sus condiciones de uso.

## 12. Próximas funcionalidades y hoja de ruta (Roadmap)

El proyecto está planteado para evolucionar progresivamente, pasando de una herramienta de gestión individual a una plataforma multiusuario que permita administrar diferentes negocios de manera independiente.

El siguiente desarrollo estará enfocado en implementar un sistema de usuarios y autenticación.

### Fase 1. Sistema de usuarios y autenticación

**Objetivo:** permitir que cada persona tenga su propia cuenta y pueda gestionar su información de manera independiente.

Funcionalidades previstas:

- Registro de nuevos usuarios.
- Inicio y cierre de sesión.
- Autenticación mediante correo electrónico y contraseña.
- Recuperación y restablecimiento de contraseñas.
- Protección de las páginas y funcionalidades según el estado de autenticación.
- Almacenamiento seguro de las contraseñas mediante algoritmos de hashing.
- Identificación del usuario propietario de cada pedido, jornada y configuración.

### Fase 2. Separación de información por usuario

**Objetivo:** garantizar que cada cuenta tenga acceso exclusivamente a sus propios datos.

Funcionalidades previstas:

- Asociar los pedidos a un usuario específico.
- Separar las jornadas de cada cuenta.
- Guardar configuraciones de cocina independientes.
- Mantener comprobantes y archivos asociados al propietario correspondiente.
- Evitar que un usuario consulte, modifique o elimine información perteneciente a otra cuenta.
- Generar respaldos independientes por usuario.

Esta fase permitirá que diferentes negocios utilicen la misma instalación sin mezclar sus operaciones.

### Fase 3. Panel de administración y perfiles

**Objetivo:** incorporar herramientas para administrar las cuentas y controlar los permisos dentro de la plataforma.

Funcionalidades previstas:

- Panel de administración general.
- Visualización de usuarios registrados.
- Gestión de cuentas y estados de acceso.
- Roles y permisos.
- Posibilidad de crear cuentas de administrador y usuarios operativos.
- Control de acceso a determinadas funcionalidades.

### Fase 4. Mejoras y expansión de la plataforma

**Objetivo:** ampliar las capacidades del sistema y mejorar su experiencia de uso.

Posibles implementaciones:

- Historial financiero por usuario y negocio.
- Estadísticas de ventas y rendimiento.
- Reportes de ingresos y pedidos por periodos.
- Gestión de varios puntos de preparación por negocio.
- Asignación de domicilios a repartidores.
- Seguimiento del estado de las entregas.
- Notificaciones de nuevos pedidos.
- Mejoras en la experiencia móvil.
- Implementación de una infraestructura de alojamiento y base de datos centralizada.

**Visión del proyecto:** evolucionar hacia una plataforma de gestión de domicilios multiusuario y multinegocio, donde cada persona pueda registrarse, ingresar a su cuenta y administrar sus propios pedidos, jornadas, pagos, ubicaciones y rutas desde cualquier dispositivo.

## 13. Estado actual del proyecto

La versión actual está orientada a la gestión de pedidos y domicilios desde una instalación local, con acceso remoto mediante Cloudflare Tunnel.

| Componente | Estado |
|---|---|
| Gestión de pedidos (CRUD) | Implementado |
| Gestión de jornadas | Implementado |
| Configuración de cocina | Implementado |
| Control de pagos | Implementado |
| Carga de comprobantes | Implementado |
| Mapa interactivo | Implementado |
| Optimización de rutas | Implementado |
| Generación de minifacturas | Implementado |
| Respaldo automático JSON | Implementado |
| Acceso remoto mediante Cloudflare | Implementado |
| Sistema de usuarios | Pendiente |
| Autenticación y autorización | Pendiente |
| Separación de datos por cuenta | Pendiente |
| Panel de administración | Pendiente |

## 14. Mantenimiento y ejecución

Para garantizar el funcionamiento de la aplicación durante las jornadas de trabajo, se deben mantener activos los siguientes servicios:

1. Apache y MySQL desde el panel de control de XAMPP.
2. La terminal de Cloudflare Tunnel mientras se utilice el acceso remoto.
3. El equipo donde se encuentra alojada la aplicación.
4. La conexión a Internet para el acceso externo y los servicios de mapas.

**Persistencia de información:** cerrar Cloudflare Tunnel o apagar el computador no elimina los pedidos almacenados en MySQL. La información permanece guardada localmente y puede recuperarse mediante el respaldo JSON, siempre que este se encuentre disponible y actualizado.

**Enlaces temporales:** cada vez que se detiene y se inicia nuevamente un Quick Tunnel de Cloudflare, se genera una dirección diferente que debe compartirse con los dispositivos que utilizarán la aplicación.

---

**Control de Pedidos y Rutas — Cali**

*Una herramienta en evolución para centralizar, organizar y optimizar la gestión de domicilios.*