# Rabbit Air

Controle sus **purificadores Rabbit Air** (MinusA2 de segunda generación, A3, BioGS 2.0) desde Gladys, en su
red local, sin la nube de Rabbit Air: encendido, modo, velocidad, calidad del aire, PM2.5 y PM10 (A3), nivel
de olores (A3), sensor de luz, vida útil del filtro y el mantenimiento que pide el purificador.

> **Developed without the hardware: feedback welcome. Desarrollada sin el equipo: sus comentarios son
> bienvenidos.** Esta integración sigue la biblioteca de código abierto del fabricante (python-rabbitair,
> utilizada por Home Assistant) y se ha probado contra un purificador simulado que habla el mismo protocolo
> cifrado. Si su purificador se comporta de otra forma, abra una incidencia en
> https://github.com/guim31/gladys-rabbit-air/issues.
>
> Sin relación con Rabbit Air. Rabbit Air, MinusA2 y A3 son marcas de su titular.

## Requisitos

- Gladys Assistant 5.1 o posterior.
- Un purificador Rabbit Air con Wi-Fi que hable el protocolo local (UDP, puerto 9009): **MinusA2 de segunda
  generación** (modelos Wi-Fi), **A3**, BioGS 2.0. El MinusA2 de primera generación no es compatible (la
  aplicación indica «your device is not supported» al pedir su token).
- El purificador configurado en la aplicación **Rabbit Air**, en la misma red local que Gladys.
- Su **dirección IP** (su router la muestra; asígnele una dirección fija) y su **token de acceso**.

### Encontrar el token de acceso

1. En la aplicación Rabbit Air, toque el purificador para abrir su página de control.
2. Toque **Editar** (Edit): se abre la página con la ubicación y el nombre del purificador.
3. Toque rápidamente varias veces **Número de serie** (Serial Number): aparecen dos líneas ocultas, el
   identificador del aparato y el **token de acceso** (32 caracteres, 0-9 y A-F).

Si la aplicación muestra «Tap for setup user key» en su lugar, tóquelo y siga las instrucciones para crear el
token.

## Configuración

En Gladys, abra **Integraciones → Rabbit Air → Configuración**:

| Campo                          | Función                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Purificador 1: dirección IP    | Dirección IPv4 del purificador. Hasta tres purificadores (1, 2, 3).                                        |
| Purificador 1: token de acceso | Su token de acceso, desde la aplicación. Los espacios y guiones se ignoran.                                |
| Intervalo de actualización     | Frecuencia de lectura de cada purificador (de 10 s a 2 min, 30 s por defecto).                             |
| Idioma de los nombres          | Idioma de los nombres de los nuevos dispositivos, sus funciones, las listas y los mensajes del disparador. |

Guarde y abra la pestaña **Descubrimiento**: un dispositivo por purificador, por ejemplo `Rabbit Air A3`.
Añádalo a Gladys. El dispositivo se identifica por su dirección MAC: una nueva dirección IP en la
configuración mantiene el mismo dispositivo.

El botón **Comprobar los purificadores** (pantalla de configuración) lee todos los purificadores a la vez e
indica, para cada posición, si responde o por qué no (dirección no válida, token de longitud incorrecta, sin
respuesta, token que no coincide).

## El dispositivo

Cada purificador recibe solo las funciones que su modelo indica:

| Función                        | En Gladys                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Encendido                      | Interruptor.                                                                                              |
| Modo                           | **Automático**, **Manual**, y **Polen** en el MinusA2. Elegir un modo enciende el purificador.            |
| Velocidad del ventilador (0-5) | 0 súper silencioso (solo en modo automático), 1 silencioso a 5 turbo. Elegir una velocidad pasa a manual. |
| Nivel de contaminación (1-4)   | El indicador de calidad del aire del purificador: 1 muy buena (azul), 2 buena, 3 regular, 4 mala (rojo).  |
| PM2.5                          | Partículas finas, en µg/m³ (A3).                                                                          |
| PM10                           | Partículas gruesas, en µg/m³ (A3).                                                                        |
| Nivel de olores (1-4)          | Sensor de olores, de 1 (bajo) a 4 (alto), A3. Sin valor mientras el sensor se calienta tras el encendido. |
| Habitación iluminada           | Sensor de luz del purificador: 1 cuando la habitación está iluminada.                                     |
| Vida útil del filtro           | Lo que queda del filtro, en %.                                                                            |
| Filtro por cambiar             | 1 cuando el purificador pide un filtro nuevo.                                                             |
| Prefiltro por limpiar          | 1 cuando el purificador pide limpiar el prefiltro (A3).                                                   |
| Ionizador                      | Enciende o apaga el generador de iones negativos.                                                         |
| Bloqueo infantil               | Bloquea los botones del purificador (A3).                                                                 |
| Luces indicadoras              | **Apagado**, **Encendido** o **Automático** (atenuadas cuando la habitación está oscura).                 |

## Widget del panel

El widget **Purificador Rabbit Air** muestra, para el purificador elegido en su configuración:

- las PM2.5, en directo (A3);
- el modo y la velocidad, la calidad del aire en la escala Rabbit Air (Muy buena, Buena, Regular, Mala), el
  impulso en curso y su hora de fin, y lo que pide el purificador (o lo que queda del filtro);
- botones: **Automático**, **Silencioso** (modo manual, velocidad 1), **Impulso** de 15, 30 o 60 minutos
  (ajuste del widget), y encendido/apagado. Cada grupo de botones puede ocultarse en la configuración del
  widget.

## Disparador de escena

**Mantenimiento del purificador necesario** se activa una vez cuando un purificador empieza a pedir
mantenimiento, y de nuevo solo después de hacerlo:

- Filtro por cambiar;
- Prefiltro por limpiar;
- Avería indicada por el purificador (sensor de polvo, sensor de olores, ventilador, lector del chip del
  filtro, panel frontal).

Filtros: el purificador y los elementos que le interesen. Variables: `item`, y `message`, un texto listo
como «Rabbit Air A3: Filtro por cambiar» en el idioma de la configuración.

## Acción de escena

**Impulsar el purificador** pone el purificador en turbo (modo manual, velocidad 5) de 5 a 240 minutos y
luego le devuelve su modo y su velocidad, o lo apaga si estaba apagado. Si alguien cambia el purificador
durante el impulso, este termina sin tocarlo. La acción devuelve `until`, el fin del impulso.

## Ejemplos de escenas

- **Después de cocinar**: cuando las PM2.5 de la cocina superan 35 µg/m³, **Impulsar el purificador** durante
  20 minutos.
- **Recordatorio de filtro**: con **Mantenimiento del purificador necesario**, enviar
  `{{triggerEvent.data.message}}` a su teléfono.
- **Noche**: a las 22:30, poner la velocidad del purificador del dormitorio en 1 y sus luces indicadoras en
  Apagado; a las 7:00, volver a **Automático**.
- **Ausencia**: cuando la casa está vacía, poner los purificadores en **Automático**; cuando llega la primera
  persona, **Impulsar el purificador** durante 15 minutos.

## Solución de problemas

- **«Ningún purificador Rabbit Air responde»**: compruebe la dirección IP (puede haber cambiado: asígnele una
  fija), que el purificador está enchufado y en el Wi-Fi, y el token de acceso. Un purificador que recibe un
  token incorrecto suele quedarse callado: la comprobación indica entonces «sin respuesta». Un cortafuegos
  estricto en la máquina de Gladys puede bloquear el UDP entre el contenedor de la integración y su red.
- **«responde, pero el token de acceso no coincide»**: copie de nuevo el token desde la aplicación; cambia
  cuando crea uno nuevo.
- **Más detalles**: los registros de la integración (Gladys → Integraciones → Rabbit Air → Registros) solo
  muestran la vida de los purificadores en el nivel normal; ponga `LOG_LEVEL=debug` en el contenedor para ver
  cada lectura.

## Límites

- Solo control local, tres purificadores como máximo. Sin descubrimiento automático: los purificadores se
  anuncian por mDNS, que el contenedor de Gladys no ve. Introduzca su dirección IP.
- El purificador no envía sus cambios: un ajuste hecho en el purificador o en la aplicación aparece en la
  lectura siguiente (30 s por defecto). Una pequeña petición cifrada por purificador y lectura, nada sale a
  internet.
- No disponibles: sensibilidad, luz ambiental y sus colores, temporizadores y programas, pitido.
- Un impulso en curso sobrevive a un reinicio de la integración, pero termina en la respuesta siguiente si el
  purificador no estaba disponible a la hora prevista.

## Soporte y créditos

Incidencias y comentarios: https://github.com/guim31/gladys-rabbit-air/issues

El protocolo viene de python-rabbitair (Apache-2.0), la biblioteca publicada por Rabbit Air y utilizada por la
integración `rabbitair` de Home Assistant; sus respuestas de ejemplo sirven de fixtures a las pruebas. Sin
relación con Rabbit Air.
