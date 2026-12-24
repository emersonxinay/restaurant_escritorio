# Manual de Instalación y Uso — Hazuki POS

Sistema Punto de Venta (POS) autónomo para restaurantes. Funciona **100% sin internet** en red Wi-Fi local (Windows, macOS, Linux, iPhone y Android) y sincroniza a la nube cuando hay conexión.

---

## 1. Instalación en Escritorio (Caja Principal)

Descarga el instalador correspondiente desde la pestaña **Releases** del repositorio en GitHub:

* **Windows**: Ejecuta `Hazuki POS_x.x.x_x64-setup.exe` y sigue el asistente (*Siguiente → Instalar*).
* **macOS (Intel y Apple Silicon)**: Abre el archivo `.dmg` y arrastra **Hazuki POS** a la carpeta **Aplicaciones**.
* **Linux**: Ejecuta el archivo `.AppImage` (con permiso de ejecución) o instala el paquete `.deb`.

> **Nota:** No requiere instalar Node.js ni bases de datos adicionales. Al abrir por primera vez, el sistema crea su base de datos local SQLite de forma persistente.

### Actualizaciones automáticas

En las versiones posteriores a la **1.2.0**, la app revisa si hay una versión nueva al abrirse y cada 10 minutos. Cuando la hay, aparece una barra verde arriba con **"Actualizar ahora"** (o **"Más tarde"**). Al aceptar, se descarga, se instala y la app se reinicia sola.

* **Tus datos no se tocan:** la base de datos, las fotos y la configuración se guardan en la carpeta de datos del usuario, fuera de la app, y se conservan al actualizar.
* Si la versión nueva necesita cambios en la base de datos, antes se guarda automáticamente una copia en la carpeta `backups` (junto a `database.sqlite`, se conservan las últimas 10). Solo se **agregan** tablas o columnas nuevas; nunca se borra información.
* Las versiones 1.2.0 o anteriores no tienen esta función: instala una vez manualmente la última versión y desde ahí se actualizará sola.

---

## 2. Conectar Celulares y Tablets (iPhone / Android) sin Internet

1. Asegúrate de que el computador de Caja y los teléfonos/tablets estén conectados al **mismo router Wi-Fi** (no se necesita acceso a internet).
2. En el computador de Caja, haz clic en el botón **"QR Móvil"** ubicado en la esquina inferior izquierda.
3. Escanea el código QR con la cámara del iPhone o Android.
4. Para usarlo como aplicación instalada (PWA):
   * **iPhone (Safari)**: Toca **Compartir → Agregar a pantalla de inicio**.
   * **Android (Chrome)**: Toca el menú **⋮ → Instalar aplicación**.

---

## 3. Usuarios por Defecto (Primer Ingreso)

| Rol | Usuario | Contraseña | Pantalla principal |
| :--- | :--- | :--- | :--- |
| **Administrador** | `admin` | `admin123` | `/admin` (y acceso a todas) |
| **Caja** | `caja` | `caja123` | `/cashier` y `/waiter` |
| **Mesero** | `mesero` | `mesero123` | `/waiter` |
| **Cocina** | `cocina` | `cocina123` | `/kds` (Estación Cocina) |
| **Barra** | `barra` | `barra123` | `/kds` (Estación Barra) |
| **Cliente** | `cliente` | `cliente123` | `/menu` |

> **Recomendación:** Ingresa como `admin` y cambia las contraseñas en **Admin → Usuarios**.

---

## 4. Configuración Inicial (Administrador)

Ingresa con `admin` y ve a **Admin**:

1. **Cargar Carta masivamente desde Excel** (*Admin → Productos*):
   * Haz clic en **Plantilla Excel** para descargar `plantilla_carta_hazuki.xlsx`.
   * Completa tus platos, precios, categorías y estación (`Cocina`, `Barra`, etc.).
   * Haz clic en **Importar Excel** para cargar o actualizar toda la carta en 1 paso.
2. **Impresoras Térmicas, Moneda, Ticket y Ubicación** (*Admin → Impresoras*):
   * Selecciona la estación (**Caja**, **Cocina** o **Barra**), elige **Red LAN/Wi-Fi (IP + puerto 9100)**, **Bluetooth** o **USB/Sistema**, selecciona ancho (**58mm / 80mm**) y pulsa **Probar Impresión**.
   * Elige la **Moneda del Local**: **Chile (`CLP $`)** o **Perú (`PEN S/`)**.
   * Edita el **Diseño del Ticket** (nombre, RUT/subtítulo, dirección, teléfono y pie de página) con vista previa en vivo.
   * Guarda la **Ubicación del Local** (punto de partida para calcular distancias y tarifas de Delivery).
3. **Límite diario de reservas** (*Admin → Reservas*):
   * Define cuántas reservas máximas por día se aceptan para clientes (por defecto: **3**).
4. **Modo Claro / Oscuro**:
   * Usa el botón **Sol / Luna** en la barra superior para alternar según la iluminación del local.

---

## 5. Operación Diaria del Restaurante

### A. Apertura de Caja (Inicio de Turno)
1. Entra a **Caja → Control de Caja**.
2. Verifica el **Fondo Inicial** (efectivo sobrante del cierre anterior) y pulsa **Abrir Caja**.

### B. Venta Rápida en Mostrador / Para Llevar / Retiro / Delivery
1. Entra a **Caja** (abre directamente en **Nuevo Pedido** con todos los productos).
2. Selecciona **Para Llevar**, **Retiro** o **Delivery** (en Delivery, pulsa **Seleccionar Dirección en Mapa** para autocompletar calle, número y tarifa).
3. Toca los productos y pulsa **Cobrar y Enviar a Cocina**.
4. Elige el método de pago (**Efectivo**, **Tarjeta**, **Transferencia** o **Mixto**) y pulsa **Confirmar y Enviar**: se registra el pago, se envía a Cocina/Barra y se imprime automáticamente el ticket.

### C. Atención en Salón (Mesas)
1. Entra a **Salón (Mesas) → Mapa de Mesas**.
2. Toca **Abrir Mesa** (se abre el POS en modal con la mesa seleccionada).
3. Agrega los platos y pulsa **Enviar a Cocina (Pagar al final)** (o **Cobrar Ahora** si pagan por adelantado).
4. Para agregar más rondas a la misma mesa, toca **Ver Pedido → + Agregar**: todos los platos se acumulan en **una sola cuenta unificada**.
5. Al finalizar, toca **Cobrar $Saldo** (incluso si faltan platos por entregar, el sistema avisa pero permite cobrar y mantiene la mesa *En Atención* hasta completar la entrega).

### D. Cocina y Barra (KDS)
1. Los pedidos llegan en tiempo real con número correlativo ascendente (`001 - Mesa 2`, `002 - Juan`, ... hasta `1000`).
2. Toca **Aceptar / Cocinar → Listo → Entregar** para actualizar el estado en Salón y Caja al instante.

### E. Cierre de Caja, Ventas y Propinas
1. **Control de Caja**: Registra **Gastos/Retiros** o **Ingresos Extra**, pulsa **Realizar Cierre de Caja** para cuadrar el efectivo físico, **Imprimir Cierre** (ticket X/Z) o **Exportar Excel**.
2. **Propinas por Garzón**: En **Control de Caja** puedes ver y exportar a Excel las propinas por garzón filtradas por **Hoy / Semana / Mes**.
3. **Ventas del Día e Historial**: En **Admin → Finanzas y Caja** consulta las ventas en vivo, busca cualquier pedido por número/cliente/fecha y exporta a Excel.
