# TeachDeck

Presentaciones en vivo para grupos grandes: diapositivas con actividades intercaladas que cada persona responde desde su dispositivo.

- **Quien presenta** entra con correo y contraseña, sube la presentación en PDF, intercala actividades y controla lo que ve el grupo. Varios administradores pueden editar y presentar la misma sesión a la vez.
- **Quien participa** entra con un código de seis dígitos y su nombre completo, sin crear cuenta.

## Actividades

| Tipo | Qué hace el grupo |
|---|---|
| Opción múltiple | Elige la respuesta correcta; suma puntos por acierto y rapidez |
| Encuesta | Vota sin respuesta correcta; las barras crecen en vivo |
| Respuesta abierta | Escribe palabras o ideas que forman una nube o un muro |
| Asocie | Arrastra cada elemento hasta dejarlo frente a su pareja |
| Completar la oración | Llena los espacios con un banco de palabras |
| Formar la oración | Ordena las palabras revueltas |
| Parejas | Juega memoria con tarjetas |
| Rana saltarina | Responde una serie de preguntas; la rana salta con cada acierto y tiene tres vidas |
| Sopa de letras | Encuentra las palabras escondidas en la cuadrícula |
| Palabra secreta | Ordena las letras revueltas a partir de una pista |

## Proyectos

Las presentaciones se agrupan en proyectos, por ejemplo «Bienvenida enero 2027». Todo administrador ve los mismos proyectos y puede editar o presentar cualquiera de sus presentaciones. Tanto una presentación como un proyecto completo se duplican con un clic, lo que sirve para reutilizar un evento anterior.

En el editor, cada diapositiva tiene el botón **Reemplazar diapositiva**: se elige una imagen o un PDF y la diapositiva conserva su lugar.

## Presentaciones HTML

Además del PDF exportado desde PowerPoint, se puede subir una presentación HTML de un solo archivo (hasta 45 MB) y se presenta con todas sus animaciones. TeachDeck la abre en un marco aislado y la controla con las mismas flechas y el mismo botón «Siguiente».

Para intercalar actividades dentro de la presentación, en el editor se navega la vista previa hasta la diapositiva deseada y se usa **Dividir después de esta diapositiva**; cada bloque puede ajustarse con los campos «Desde» y «Hasta». Mientras se muestra, cada celular ve la misma presentación sincronizada paso a paso con la pantalla principal, y en horizontal ocupa toda la pantalla. Como cada celular descarga el archivo completo, conviene que pese pocos megas.

Funciona con decks que tienen un objeto global `deck` con pasos internos (como los generados con diapositivas `.slide`), con Reveal.js y, en general, con cualquier deck que avance con las flechas del teclado.

## Presentación previa y panel de avance

Antes de cada actividad aparece una presentación animada con el tipo de actividad, lo que hay que hacer y una cuenta regresiva (5 segundos por defecto; se ajusta o se quita en cada actividad). Mientras el grupo responde, la pantalla principal muestra un panel de avance en lugar de la actividad: cuántas personas terminaron, el avance del grupo y quiénes terminaron primero, sin revelar respuestas. Las encuestas y las respuestas abiertas siguen mostrando sus resultados en vivo.

## Puntos, clasificación y registro

Cada actividad vale hasta 1000 puntos: la mitad depende del acierto y la otra mitad de la rapidez dentro del tiempo asignado. Al mostrar los resultados, cada participante ve su lugar en la tabla.

Quien participa puede repasar lo ya visto con las flechas inferiores y regresar con **Volver al en vivo**; una actividad nueva lo trae de vuelta sola.

El botón **Excel** de la sala, o **Descargar resultados** en la biblioteca, genera un archivo con una fila por participante: lugar, nombre, correo institucional, puntos, nota de 0 a 100, actividades respondidas y porcentaje de avance en la presentación. Una segunda hoja detalla los puntos por actividad.

Los datos de participación de cada sala (nombres, correos, respuestas y puntos) se borran solos 3 días después de terminarla; una sala que nunca se terminó se borra a los 7 días de abierta. Las presentaciones y los proyectos se conservan. Los plazos se cambian en `js/store.js` y en la tarea programada de `supabase/schema.sql`.

Al terminar la sesión, cada participante puede descargar la presentación en PDF desde su dispositivo. Las diapositivas en PDF se arman en el celular. Cada presentación HTML se convierte a PDF una sola vez en el editor, apenas se sube (cada diapositiva en su estado final), y ese archivo queda guardado; si hace falta, el botón «Volver a generar» lo rehace. Si una presentación todavía no tiene su PDF, el celular del participante lo arma en el momento y lo descarga igual, sin pasar por imprimir. Además, se ofrece descargar la versión animada en HTML.

En el celular hay una vista horizontal opcional (botón discreto arriba, o «Ver todo en horizontal» en la sala de espera). Al activarla, toda la página se acomoda de lado: diapositivas a pantalla completa y actividades en formato apaisado. Si el celular está en vertical, la página se gira sola, así que no hace falta activar la rotación automática. La preferencia queda guardada en el celular.

El dominio de correo aceptado se cambia en `js/config.js` (`EMAIL_DOMAIN`).

## Probarla sin configurar nada

Con `js/config.js` vacío, TeachDeck corre en **modo demostración**: todo se guarda en el navegador y las salas funcionan entre pestañas del mismo equipo. La contraseña de administrador es `demo`.

```bash
python3 -m http.server 8000   # y abrir http://localhost:8000
```

## Conexión con Supabase

El proyecto de Supabase ya está creado y sus datos están en `js/config.js`. Para montarlo en otro proyecto:

1. Ejecutar [`supabase/schema.sql`](supabase/schema.sql) en **SQL Editor**. Crea las tablas, los permisos y el almacenamiento de diapositivas.
2. En **Authentication → Users**, crear un usuario con correo y contraseña por cada administrador, y desactivar el registro de usuarios nuevos en la configuración de inicio de sesión.
3. Copiar la URL del proyecto y la clave publicable en `js/config.js`.
4. En GitHub, activar **Settings → Pages** con la rama `main` y la carpeta raíz.

Para volver al modo demostración basta con dejar vacíos los dos valores de `js/config.js`.

### Capacidad

El plan gratuito de Supabase admite 200 conexiones en vivo simultáneas. TeachDeck usa esa vía para sincronizar al instante y, si alguien queda fuera del cupo, su dispositivo consulta el estado de la sala cada dos o tres segundos, así que nadie se queda sin seguir la presentación. Para un evento de 200 personas o más conviene el plan Pro durante ese mes (500 conexiones), que además amplía la transferencia de imágenes.

## Subir la presentación

En PowerPoint: **Archivo → Guardar como → PDF**. Cada página se convierte en una diapositiva idéntica al original. También se aceptan imágenes sueltas.

## Estructura

```
index.html          página única
css/app.css         sistema visual
js/config.js        datos de conexión
js/store.js         datos: modo demostración y Supabase
js/activities.js    tipos de actividad
js/editor.js        editor de presentaciones
js/host.js          vista de quien presenta
js/play.js          vista de quien participa
js/report.js        exportación de resultados a Excel
js/web.js           presentaciones HTML en marco aislado
supabase/schema.sql base de datos
vendor/             bibliotecas y tipografías incluidas
```
