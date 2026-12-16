# Tablero

Aplicación para diseñar muebles con Next.js, TypeScript, React Three Fiber y PostgreSQL.

## Desarrollo local

Requiere Volta, Node.js 24.18.0, npm 12.2.1 y Docker Desktop con Compose. Las versiones de Node y npm están fijadas en `package.json`.

1. Inicia Docker Desktop.
2. Copia `.env.example` a `.env.local`.
3. Genera un secreto local para `BETTER_AUTH_SECRET`:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
   ```

4. Instala dependencias e inicia PostgreSQL:

   ```powershell
   npm install
   .\scripts\docker.cmd compose up -d
   ```

5. Crea y aplica la migración inicial:

   ```powershell
   npm run db:migrate -- --name init
   ```

6. Inicia Next.js:

   ```powershell
   npm run dev
   ```

   Abre <http://localhost:3000> y crea una cuenta.

Ejecuta `npm test` y `npm run lint` para validar cambios. `npm run build` también regenera Prisma Client antes de compilar.

## Estructura

- `src/app`: páginas, estilos globales y endpoints HTTP.
- `src/features/auth`: inicio y registro de sesión.
- `src/features/workspace`: inventario, cortes, optimización de material, herrajes, escena 3D y cliente de proyectos.
- `src/lib`: configuración de Better Auth y Prisma compartida por el servidor.
- `prisma`: modelos y migraciones de PostgreSQL.

Los endpoints de proyectos validan los datos y siempre filtran por el usuario autenticado. La escena está separada de la persistencia; los documentos del proyecto se guardan como JSON versionado en PostgreSQL.

## Banco de corte y ensamblaje

Un proyecto puede incluir varios muebles. Cada mueble tiene sus propios cortes y ensamblaje 3D, mientras que todos comparten el inventario de materiales; el banco de corte muestra las piezas de todos los muebles para evitar asignar dos cortes al mismo espacio de una lámina. Selecciona, agrega, renombra o elimina muebles desde el espacio de trabajo.

Pulsa **Exportar** para abrir un informe imprimible con el inventario compartido, los cortes y dimensiones agrupados por mueble y los dibujos de distribución por cada lámina utilizada. En el informe puedes imprimir o elegir **Guardar como PDF** desde el navegador.

En **Materiales**, registra las láminas, tablas o barras con sus dimensiones y cantidad disponibles. En la lista de inventario de **Corte + ensamblaje**, puedes eliminar un material solo si todavía no tiene cortes asociados. El banco aparece sobre el área 3D y se puede plegar para ampliar el espacio de ensamblaje. Selecciona una unidad del material en la lista de la izquierda y arrastra sobre su dibujo para trazar el rectángulo de la pieza. Los bordes cercanos se alinean automáticamente con los de la lámina o los cortes anteriores (hasta 2 cm), manteniendo el tamaño del trazo; al ajustar desde un borde, el borde opuesto queda fijo. La línea punteada muestra la franja eliminada por la sierra. Ajusta ancho y largo en centímetros o arrastra cualquiera de los cuatro bordes; el dibujo muestra los cortes anteriores numerados. **Hacer corte y agregar al 3D** registra la pieza y el área ocupada en esa unidad, y coloca automáticamente la pieza en el ensamblaje del mueble activo.

El banco valida que el corte quede dentro de la unidad y respete la separación de sierra configurada. El área restante es aproximada y no descuenta la merma de sierra; el acomodo no optimiza ni simula una secuencia real de máquina. Las piezas cortadas no se pueden borrar desde la lista de cortes; al devolver una pieza cortada desde el ensamblaje 3D, su registro se elimina y el espacio vuelve a estar disponible en su lámina original para trazar un corte nuevo. En el ensamblaje 3D, al arrastrar una pieza cerca de otra, sus caras se ajustan para crear uniones a ras; la detección usa las huellas rectangulares proyectadas, admite ajustes hasta 60 mm y evita que las piezas se atraviesen, incluso al arrastrar a través de otra pieza. En giros no ortogonales, las huellas pueden ser conservadoras y detener una pieza antes de que su geometría real toque otra. Al alinearse, aparece una etiqueta verde; una etiqueta naranja indica que otra pieza detuvo el movimiento. Para hacer coincidir puntos específicos, selecciona una pieza, haz clic izquierdo en una esquina y luego en la esquina destino; la primera pieza se traslada sin girar, los grupos se mueven juntos y la unión se rechaza si produce una colisión. Las piezas de herraje pueden montarse sobre paneles. La biblioteca incluye una bisagra oculta de cazoleta de 35 mm con placa, cazoleta frontal y brazo articulado, además de rieles telescópicos con balines en longitudes de 30, 35, 40, 45 y 50 cm, cada uno como pieza individual; agrega uno a cada lado del cajón. Cada opción muestra sus dimensiones. Con `Ctrl + hover` sobre otra pieza, la medición prioriza la distancia entre caras opuestas y paralelas que se enfrentan, útil para medir el claro interior entre paneles. Para desplazar la cámara, `Alt + arrastrar` mueve la vista sobre el plano horizontal; `Ctrl + rueda` mueve en X, `Shift + rueda` en Y y `Alt + rueda` en Z. Mantén `Shift` y haz clic en piezas del plano o de la lista para seleccionarlas en grupo; pulsa **Agrupar** y luego **Duplicar conjunto**. Al duplicar, elige un material de inventario por cada material original utilizado; deben coincidir los espesores y el optimizador valida que el inventario alcance. Los cortes duplicados quedan asignados a unidades concretas y se muestran en el plano de corte y en la lista de cortes. Los herrajes se copian sin consumir material. El conjunto duplicado conserva posiciones relativas y orientación, se coloca al lado del original y queda agrupado. También puedes usar los controles deslizantes X, Y y Z para girar o inclinar cada pieza. **Deshacer** o `Ctrl+Z` revierte los últimos 50 cambios del documento actual; al cambiar de proyecto o recargar, el historial se reinicia. Los campos de texto conservan su propio deshacer con `Ctrl+Z`.

**Deshacer** y **Rehacer** restauran cambios del documento; también puedes usar `Ctrl+Z` para deshacer y `Ctrl+Y` o `Ctrl+Shift+Z` para rehacer. El historial conserva hasta 50 cambios y se reinicia al cambiar de proyecto o recargar.

Para medir la distancia recta entre esquinas, mantén **Ctrl** y haz clic en la primera y luego en la segunda esquina; la línea y el valor en milímetros aparecen sin mover las piezas. Un clic normal en dos esquinas sigue uniéndolas y moviendo la primera pieza.

El botón **mm** del plano muestra u oculta cotas automáticas en huecos rectangulares cerrados por piezas alineadas a los ejes. Cada hueco muestra una cota por lado, con línea, marcas terminales y valor centrado; las medidas se actualizan al mover las piezas.

En el plano 3D, selecciona una pieza y pulsa **Delete** para retirarla. Si es un corte, se devuelve su material a la lámina original; no se intercepta la tecla cuando el foco está en un campo de texto.

En el plano de corte, arrastra un corte existente para reubicarlo. El movimiento se rechaza si el corte queda fuera de la lámina o se solapa con otro, respetando la separación configurada para la sierra.

## Antes de publicar

Configura un secreto nuevo, una URL HTTPS, copias de seguridad de PostgreSQL y un proveedor de correo. La verificación de correo y la recuperación de contraseñas no están configuradas en esta versión local; no expongas el registro públicamente hasta completar esos flujos.
