# Open Canvas

**Un lienzo local para diseñar junto al chat de tu agente.**

Pides un diseño, lo ves aparecer al lado de la conversación y señalas
qué quieres cambiar. El mismo flujo sirve para un icono, una animación,
una landing completa o un prototipo interactivo.

> El chat es el editor.  
> El navegador ejecuta el diseño.  
> Open Canvas es el lienzo.  
> Los archivos son la fuente de verdad.

**Native. Minimal. Fast. AI-first.**

Este documento guía el desarrollo del producto. Describe la experiencia
que queremos construir. Queda fuera de la distribución y de las
instrucciones que recibe el agente al diseñar.

La prioridad es que el agente dedique su contexto y razonamiento al diseño
o al desarrollo. **El visor consume cero tokens y el contexto adicional
que exige al agente debe ser prácticamente nulo.** El usuario debe poder
abrir el proyecto, identificar la siguiente acción y ver el resultado
sin aprender a operar el visor.

## Principios para decidir qué entra

- **Simplicity by default.** Basta con abrir una carpeta y guardar un diseño.
- **Native first.** Aprovechar el navegador y Node.js antes de añadir herramientas.
- **Files as the source of truth.** Cada diseño se puede abrir, mover y reutilizar sin el visor.
- **Zero runtime AI dependency.** El visor funciona en local sin modelos, cuentas ni telemetría.
- **Minimal context overhead.** Una mejora del visor no debe alargar las instrucciones para diseñar.
- **Progressive disclosure.** Mantener la selección a mano y mostrar las acciones según el contexto.
- **Performance by design.** Trabajar cuando algo cambia, limitar los documentos activos y liberar lo invisible.
- **Creative freedom.** Conservar la expresividad de los estándares web dentro de cada archivo.
- **Prefer subtraction over addition.** Resolver primero la fricción quitando pasos, estados y controles duplicados.
- **Powerful capabilities, simple interactions.** Copiar al chat debe requerir un clic. Editar el contexto es opcional.
- **Every visible control must earn its place.** Mostrar solo acciones aplicables a la tarea actual.
- **Keep complexity inside the design.** Los requisitos particulares de cada diseño pertenecen a su archivo.
- **Protect the core.** Mantener pequeño el visor y proteger la compatibilidad de los proyectos.

### Política de simplicidad arquitectónica

Antes de ampliar el producto, busca un lugar en la experiencia y la arquitectura
existentes. Justifica el crecimiento del código y cualquier dependencia, panel o
concepto nuevo con estas preguntas.

1. ¿Es necesario el cambio?
2. ¿Se resuelve eliminando algo?
3. ¿Basta una capacidad nativa del navegador?
4. ¿Encaja en una función del producto que ya existe?
5. ¿Necesita una función de código nueva?
6. ¿Necesita un archivo nuevo?
7. ¿Necesita guardar otro estado?
8. ¿Necesita otro botón?
9. ¿Introduce una segunda fuente de verdad?
10. ¿El beneficio justifica el mantenimiento permanente?

Una incorporación debe facilitar visualizar, organizar, explorar, seleccionar,
comparar o comunicar un cambio concreto. Dejar la edición y la conversación
en el chat, el almacenamiento en los archivos y la gestión del proyecto
en las herramientas que el usuario ya eligió.

## La experiencia que buscamos

1. **Abre una carpeta.** Instalas la aplicación una vez, eliges un proyecto
   y obtienes un enlace local. Puedes volver desde Recientes o iniciar
   el mismo visor con `npx` desde una terminal o un agente. Sin cuentas
   ni configuración por proyecto.
2. **Abre el lienzo junto al chat.** Con `Copy link` llevas la URL al
   navegador integrado de Codex. Con `Open in browser` usas tu navegador
   habitual. El enlace abre el proyecto o un diseño concreto.
3. **Pide un diseño.** «Diseña tres propuestas de una landing para mi
   estudio en Open Canvas». El agente escribe archivos en la carpeta de
   diseños. El lienzo se actualiza al guardar.
4. **Señala el cambio.** Elige una propuesta, selecciona su título y pulsa
   `Copy to AI`. Pega la referencia en el chat y añade «Haz que ocupe dos
   líneas en móvil y conserva el tamaño en escritorio».
5. **Comprueba el resultado.** El visor conserva el ancho, el zoom y la
   posición de lectura al actualizar. Puedes seguir iterando, copiar el
   código o usar directamente el archivo.

El enlace se necesita al abrir el proyecto. Durante la sesión, cada
iteración ocurre entre el chat y el lienzo ya abiertos.

## Separación de responsabilidades

| Parte | Responsabilidad |
| --- | --- |
| Aplicación local | Elegir carpeta, recordar proyectos, iniciar y detener el servidor local y ofrecer el enlace. |
| Navegador | Ejecutar HTML, CSS, JavaScript, SVG, Canvas, WebGL y shaders de forma nativa. |
| Visor | Presentar, comparar, seleccionar, referenciar y exportar diseños. |
| Agente | Interpretar el pedido y crear o modificar los archivos con sus propias herramientas. |
| Proyecto | Conservar los diseños y las instrucciones mínimas para trabajar en esa carpeta. |

El agente y el visor comparten archivos. Cualquier agente con acceso a la
carpeta puede participar. El usuario elige cuándo llevar una referencia al
chat. La aplicación funciona en local, sin llamadas a modelos ni telemetría.

El visor y el servidor viven en la instalación. Las preferencias quedan
en el dispositivo. Al abrir un proyecto existente se respetan sus archivos
e instrucciones. El visor observa únicamente la carpeta de diseños.

## Una interfaz que deja espacio al diseño

El lienzo debe funcionar bien en el espacio estrecho que deja el chat.
Priorizar el diseño visible, permitir ocultar la barra lateral y mostrar
las herramientas según la tarea.

- **Canvas** permite organizar carpetas, explorar el lienzo y comparar
  variantes. Aquí el cursor selecciona diseños completos.
- **Grouped** es la vista inicial. Ordena el lienzo por carpeta siguiendo la barra lateral, con
  encabezados plegables, recuentos y filas que se ajustan al espacio. **Free** conserva
  la carpeta en la etiqueta de cada diseño de la vista general. Se puede
  volver a agrupar sin borrar la distribución libre. Soltar una selección en
  otra carpeta del lienzo o de la barra lateral mueve los archivos y conserva el modo.
  Colocar un diseño libremente o pegar activa Free. Cada carpeta conserva su
  modo, su cámara y sus tamaños. El explorador sincroniza archivo y selección en ambas direcciones.
- **Ctrl/Cmd+C y Ctrl/Cmd+V** permiten reutilizar una selección en la misma
  pestaña o entre pestañas del mismo proyecto cuando el navegador conserva la referencia local. Cada copia es un archivo independiente. Se mantienen el tamaño
  y la distancia entre componentes. All assets conserva las carpetas de
  origen y una carpeta abierta actúa como destino.
- **Notas** (N) vincula comentarios a carpetas, componentes, selecciones,
  elementos o regiones. Una nota libre se crea sobre el fondo. Cada archivo
  `*.note.md` conserva el comentario y referencias legibles. Al mover o
  renombrar desde el visor se actualizan las referencias estructuradas.
  El administrador reúne comentarios por carpeta o archivo para revisarlos,
  resolverlos, reasignarlos y copiarlos al chat.
- **Compare** (C) presenta variantes en cuadrícula, en paralelo o por turnos.
  Permite revisar a un ancho común y sincronizar el desplazamiento de página.
- **Focus** se abre con F y muestra un diseño a la vez. Permite recorrer una página larga,
  ajustar el ancho y probar vistas de escritorio, tableta y móvil.
- **Select** (S) resalta elementos en Canvas, Focus y Compare. Un clic lo
  selecciona sin activar enlaces, enviar formularios ni editar el archivo.
  La copia intenta conservar HTML o SVG editable. Una región o una captura
  de Canvas produce un PNG estático. Ctrl/Cmd+D duplica y Ctrl/Cmd+Z deshace.
- **Cursor** (V) permite hacer clic, escribir y desplazarse dentro del diseño
  en Canvas, Focus y Compare. Focus se abre con Cursor activo.
- **Hand** (H) desplaza el lienzo.

Aprovechar las anotaciones del navegador cuando estén disponibles.
Seleccionar y copiar referencias debe ser posible también en un
navegador convencional. En Canvas 2D o WebGL se puede señalar una región
cuando el dibujo carece de elementos individuales seleccionables.

### Copy to AI

Mantener **Copy to AI** separado y a la izquierda de **Copy**. El primero
prepara una petición para el chat. El segundo copia el archivo o la selección.
**Copy as reference** indica qué rasgos reutilizar y **Create variation** pide
archivos independientes que preserven los originales.

| Selección | Contenido del portapapeles |
| --- | --- |
| Diseños o notas | Rutas relativas entre comillas, en el orden seleccionado. |
| Elemento HTML o SVG | Ruta, selector existente si es fiable y un fragmento breve de texto cuando ayude a distinguirlo. |
| Región gráfica | Ruta, límites de la región y dimensiones de la vista como referencia. |
| Sin selección | Mantener la ruta actual y deshabilitar las acciones que requieran selección. En un lienzo vacío, ofrecer el prompt inicial y la importación. |

Al seleccionar el título de una landing, el usuario podría pegar esta
referencia en el chat.

```text
In "assets/Landing.html"
Target: .hero h1

Task:
```

La acción solo copia. El usuario decide qué añadir y cuándo enviarlo.
Evitar volcar el HTML completo, el árbol DOM, los estilos o el historial.
Si la selección es ambigua, conservar el contexto visible útil y omitir
cualquier selector que pueda apuntar al elemento equivocado.

La copia compacta es inmediata. **Edit prompt** permite revisar el texto,
elegir respuestas de las notas y añadir geometría. Conservar la instrucción al
cambiar el detalle. Cada acción y selección tiene su propio borrador.
Copy visual reference ofrece una imagen solo cuando el usuario la solicita.
El usuario decide qué comparte. La organización se puede trasladar en un
JSON opcional con rutas relativas, con combinación, reemplazo y deshacer.

El historial de contenido se activa por archivo y vive fuera del proyecto.
Antes de restaurar, verificar la revisión y conservar una copia recuperable.
Ofrecer una variante independiente y distinguir estas versiones del historial
de operaciones. Favoritos, aprobaciones y bloqueos pertenecen al visor.

## Contexto mínimo para el agente

El agente debe poder diseñar en segundos y dedicar su razonamiento a la
petición creativa. Las instrucciones de diseño caben en un `AGENTS.md`
breve y local a la carpeta. Indican dónde guardar, qué formatos usar y
qué devolver. El lienzo vacío ofrece un ejemplo listo para enviar que
incluye un encargo concreto y la ruta de destino, incluso si el agente
no lee las instrucciones del proyecto.

Cada variante es un archivo autónomo. El agente puede usar libremente
las tecnologías del navegador sin aprender la arquitectura del visor,
instalar paquetes, importar un SDK, añadir identificadores especiales
ni generar archivos auxiliares.

La complejidad de cada diseño permanece dentro del diseño. Las ayudas de
selección pertenecen a la previsualización y nunca se guardan en el
original ni se exportan. Añadir herramientas al visor debe costar cero
instrucciones adicionales al agente.

## Rendimiento y simplicidad

- Mantener el núcleo pequeño, con código limpio, tecnologías nativas del
  navegador y Node.js, sin dependencias obligatorias ni compilación para
  desarrollar el visor. El empaquetado pertenece a la distribución.
- Reutilizar el navegador que el usuario ya tiene abierto. Mantener el
  proyecto disponible mientras la aplicación local esté minimizada.
- Reaccionar a cambios de archivos y actualizar solo los diseños afectados.
  Evitar trabajo continuo en reposo.
- Priorizar el diseño activo y limitar los documentos interactivos por tamaño
  visible y complejidad. Reutilizar miniaturas y aplazar trabajo al navegar.
  Si el diseño ocupa apenas unos píxeles, reutilizar una captura o mostrar su silueta.
  Cuando haga falta JavaScript, capturar el resultado ejecutado en un
  entorno aislado y liberar el documento. Validar dimensiones y transparencia
  respetando los diseños monocromáticos. En Focus, suspender las demás previsualizaciones.
  Activar el selector al usarlo y cargar los exportadores bajo demanda.
- Medir arranque, tiempo desde el guardado hasta la actualización, memoria,
  CPU y GPU con galerías reales, páginas largas y diseños animados.
- Mantener el consumo del visor en **cero tokens**. El agente utiliza su
  propio contexto cuando el usuario le pide trabajo.

Preferir operaciones dirigidas por eventos, módulos con responsabilidades
concretas y pruebas proporcionales al riesgo. Medir los cambios que afectan
al renderizado. Dar prioridad a la integridad de archivos ante conflictos.

## Identidad visual del visor

Interfaz profesional, minimalista e intuitiva. Tipografía del sistema,
superficies neutras, controles compactos, iconos lineales, sombras discretas
y transiciones breves. Reservar el azul para indicar acción, foco y selección.
La paleta guía la interfaz de Open Canvas. Cada diseño tiene libertad cromática.

| Uso | Color |
| --- | --- |
| Lienzo claro | `#F9FAFB` |
| Paneles flotantes | `#FFFFFF` |
| Texto principal | `#181A21` |
| Texto secundario | `#676D79` |
| Etiquetas | `#5E6674` |
| Selección y foco | `#1166EF` |
| Énfasis | `#075EDE` |
| Fondo al pasar el cursor | `#F1F3F6` |
| Separadores | `#E5E7EC` |
| Lienzo oscuro | `#1B1D22` |
| Etiquetas sobre oscuro | `#B6BFCD` |
| Énfasis sobre oscuro | `#75B3FF` |
| Cuadrícula de transparencia | `#FFFFFF` y `#E9EBEF` |

## Criterio de producto

¿Puede alguien abrir una carpeta, pedir una landing, señalar un botón y
verlo cambiar sin abandonar el chat y el lienzo ni explicar al agente
cómo funciona el visor?

> Maximum creative freedom.  
> Minimum computational overhead.  
> Minimum cognitive overhead.  
> Minimum AI context overhead.
