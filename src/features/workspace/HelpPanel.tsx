export function HelpPanel() {
  return (
    <div className="panel-content help-panel">
      <p className="help-intro">Guía de las herramientas y gestos disponibles en el taller.</p>

      <section className="help-section">
        <h3>Inventario y materiales</h3>
        <ul>
          <li>En <strong>Materiales</strong>, registra tableros, madera, metal u otros materiales, con cantidad y dimensiones en milímetros.</li>
          <li>Un proyecto puede contener varios muebles: selecciona, agrega, renombra o elimina muebles desde el espacio de trabajo. Cada mueble conserva sus propios cortes y ensamblaje.</li>
          <li>El inventario es compartido entre los muebles; el banco de corte muestra los cortes de todos para respetar el uso real de cada lámina.</li>
          <li>Un material solo se puede eliminar si no tiene cortes asociados a ningún mueble.</li>
          <li>Pulsa <strong>Exportar</strong> para abrir un informe imprimible con materiales compartidos, cortes agrupados por mueble y diagramas de las láminas usadas. Desde el informe puedes imprimirlo o guardarlo como PDF.</li>
          <li>Usa las pestañas <strong>Cortes</strong> y <strong>Herrajes</strong> para consultar piezas y agregar accesorios al plano.</li>
        </ul>
      </section>

      <section className="help-section">
        <h3>Corte de material</h3>
        <ul>
          <li>En <strong>Corte + ensamblaje</strong>, selecciona el material y la unidad de inventario que quieres cortar.</li>
          <li>Arrastra sobre el dibujo de la lámina para trazar una pieza. Ajusta sus bordes o escribe ancho y largo; los bordes cercanos se alinean con cortes existentes.</li>
          <li>Arrastra un corte ya realizado para cambiarlo de lugar. El corte se guarda solo si sigue dentro de la lámina y deja la separación configurada; una vista roja indica una posición inválida.</li>
          <li>Pulsa <strong>Rotar 90°</strong> junto a un corte, arrastra la vista previa girada a un espacio libre y confirma cuando la posición sea válida.</li>
          <li>Pulsa <strong>Mover</strong> junto a un corte para transferirlo a otra unidad del mismo material. Ubícalo en el plano, usa <strong>Rotar 90°</strong> si hace falta y confirma el traslado.</li>
          <li>La línea punteada representa el espacio de sierra. Configura su ancho antes de cortar y confirma con <strong>Hacer corte y agregar al 3D</strong>.</li>
          <li>Pulsa <strong>Optimizar cortes</strong> para reacomodar todos los cortes e intentar reducir las láminas usadas, sin cambiar dimensiones ni cantidades. Usa una heurística, así que un acomodo manual aún podría mejorar el resultado. El cambio se puede deshacer con <strong>Ctrl+Z</strong>.</li>
          <li>El área restante es aproximada: no descuenta la merma de sierra ni simula el orden de corte. Puedes plegar el banco desde su encabezado para ampliar el área de ensamblaje.</li>
        </ul>
      </section>

      <section className="help-section">
        <h3>Ensamblaje y esquinas</h3>
        <ul>
          <li>Arrastra una pieza para moverla. Las caras pueden ajustarse cuando se acercan y el sistema impide colisiones; con orientaciones inclinadas, el ajuste puede ser conservador.</li>
          <li>Haz clic normal en una esquina y luego en otra para alinear esos puntos. La primera pieza se traslada sin girar; si pertenece a un grupo, el grupo se mueve junto. La unión se cancela si provoca una colisión.</li>
          <li>Mantén <strong>Ctrl</strong> y haz clic en dos esquinas, una después de la otra, para medir la distancia recta en 3D sin mover las piezas. La línea y el resultado aparecen en milímetros.</li>
          <li>Selecciona una pieza y pulsa <strong>Delete</strong> para retirarla del plano. Si era un corte, se devuelve el material a su lámina.</li>
          <li>Pulsa <strong>Descolocar</strong> en las propiedades de un corte para retirarlo del ensamblaje sin borrarlo; vuelve a colocarlo arrastrándolo desde la lista de cortes al plano 3D.</li>
          <li>Mantén <strong>Mayús</strong> y haz clic en varias piezas para seleccionarlas. Pulsa <strong>Agrupar</strong> para moverlas como conjunto.</li>
        </ul>
      </section>

      <section className="help-section">
        <h3>Duplicar conjuntos</h3>
        <ul>
          <li>Selecciona un grupo y pulsa <strong>Duplicar conjunto</strong> en sus propiedades.</li>
          <li>Asigna material disponible a cada material original utilizado. El espesor debe coincidir y el sistema comprueba que alcance para los cortes.</li>
          <li>Las copias de piezas cortadas se asignan a unidades de inventario y aparecen en la lista de cortes. Los herrajes se copian sin consumir material.</li>
        </ul>
      </section>

      <section className="help-section">
        <h3>Herrajes y medidas</h3>
        <ul>
          <li>Agrega un herraje desde la pestaña <strong>Herrajes</strong> y colócalo o ajústalo desde sus propiedades. Las medidas del catálogo están expresadas en milímetros, excepto los largos de riel que se indican en centímetros.</li>
          <li>El botón <strong>mm</strong> muestra u oculta cotas en huecos rectangulares cerrados por piezas alineadas a los ejes. Aparece una línea con medida en cada uno de los cuatro lados y se actualiza al mover las piezas.</li>
          <li>Con una pieza seleccionada, mantén <strong>Ctrl</strong> y pasa el cursor sobre otra para medir la separación entre superficies enfrentadas.</li>
          <li>Los rieles telescópicos están disponibles en 30, 35, 40, 45 y 50 cm. Agrega un riel por cada lado del cajón.</li>
        </ul>
      </section>

      <section className="help-section">
        <h3>Cámara, giro e historial</h3>
        <ul>
          <li>Usa los botones del plano para acercar, alejar o volver al origen. Mantén <strong>Alt</strong> y arrastra para desplazar la vista horizontalmente.</li>
          <li>La rueda desplaza la cámara en X con <strong>Ctrl</strong>, en Y con <strong>Mayús</strong> y en Z con <strong>Alt</strong>.</li>
          <li>Los controles de propiedades permiten cambiar posición y giro en los ejes X, Y y Z.</li>
          <li>Usa los botones <strong>Deshacer</strong> y <strong>Rehacer</strong>; los atajos son <strong>Ctrl+Z</strong> y <strong>Ctrl+Y</strong> (también <strong>Ctrl+Shift+Z</strong> para rehacer). Se conservan hasta 50 cambios; al cambiar de proyecto o recargar, el historial se reinicia.</li>
          <li>El indicador del encabezado muestra si los cambios están guardados.</li>
        </ul>
      </section>
    </div>
  );
}
