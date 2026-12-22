# ROLLPAD para iPad

Sampler de rolls y efectos para DJs. Web app para Safari: una vez instalada en la pantalla de inicio funciona sin internet.
Salida: minijack del iPad → cable minijack‑RCA → entrada LINE de un canal de la mesa (Xone:96, DJM…).

*ROLLPAD es un nombre provisional.*

## Novedades de la versión 2
- **4 bancos de 16 sonidos** (A DRUMS · B PERC · C FX · D BASS). Los bancos B–D se generan por código, sin samples de terceros. Al cambiar de banco con un roll en marcha, el siguiente golpe ya suena con el sonido nuevo.
- **Tus propios sonidos**: AJUSTES → Sonidos → CARGAR… en cualquier pad (WAV, MP3, M4A, AIFF; hasta 30 s). Se guardan en el iPad.
- **Efectos sincronizados al BPM**: ECHO, REVERB, FLANGER, TRANS, CRUSH y SWEEP, más FILTER (izquierda paso bajo, derecha paso alto).
- **REC**: graba lo que sale de la app y lo guarda o comparte (AirDrop, Archivos, Instagram…).
- **MIDI**: mesas Pioneer DJM y controladores por USB a través del puente del Mac. Pads, rolls, bancos y efectos se pueden mapear con APRENDER. El tempo puede seguir el MIDI clock de la mesa.
- **Teclado** (Mac o iPad con teclado): 1–4 pads · Q W E R T roll · ESPACIO tap · F efecto · B banco.
- Interfaz nueva con panel de efectos y pad XY, y un motor más estable: el reloj de los rolls corre en un hilo aparte y los destellos de los pads no fuerzan repintados.

## Novedades de la 2.1
- **Copia de seguridad** (AJUSTES): guarda tus sonidos, ajustes y mapeo MIDI en un archivo y restáuralos en otro iPad, o pásalos de la app de GitHub a la del puente.
- **Si se corta la wifi** con el puente, la app lo nota en unos 3 segundos: avisa, te devuelve TAP y −/+, y se vuelve a enganchar sola.
- **Tus sonidos no se olvidan** si el iPad falla una vez al leerlos al abrir la app.

## Efectos
- Elige el efecto y el tiempo (1/4 … 4 beats) y **toca el pad XY**: suena mientras lo tocas. Arriba y abajo cambia la cantidad de efecto (WET); izquierda y derecha cambia el parámetro de cada efecto (FEEDBACK, SIZE, DEPTH, GATE, BITS o RESO).
- **HOLD** deja el efecto puesto sin tocar el pad XY.
- ECHO y REVERB dejan sonar la cola al soltar, como en una mesa.
- **FILTER**: gira a la izquierda para quitar agudos y a la derecha para quitar graves. Con doble toque vuelve al centro (OFF).

## Cómo se toca
- **Pad**: un golpe. Al volver a disparar el mismo pad se corta el anterior, como en el hardware.
- **Roll**: mantén un pad y arrastra el dedo hasta la tira ROLL · BEAT. Desliza por la tira para cambiar entre 1/1 y 1/16, vuelve al pad o suelta para parar.
- **Roll con dos dedos**: mantén uno o varios pads y toca la tira con otro dedo. Si tocas solo la tira, hace roll del último pad (el que tiene el LED encendido).
- **Cambiar de pad sin parar el roll**: deja un dedo en la tira (p. ej. 1/4) y toca otro pad con la otra mano. El roll pasa a ese pad en el siguiente golpe, sin perder el ritmo, y sigue en él aunque lo sueltes. Si mantienes dos pads, hacen roll los dos.
- **TAP**: marca 4–8 golpes al ritmo del tema. Fija el BPM y la fase (el primer tiempo).
- **− / +**: ajuste de ±0,1 BPM; si lo mantienes, se repite.
- **NUDGE ◀ ▶**: un toque mueve la fase 5 ms; si lo mantienes, la va desplazando poco a poco (como el pitch bend de un CDJ).
- **AUTO BPM**: la app escucha por el micrófono del iPad, detecta el BPM y dónde cae cada tiempo, y cuadra los rolls sola.
  - LED ámbar parpadeando = escuchando. **LOCK** con LED azul = enganchada al tema. La barrita de abajo muestra lo que entra por el micro.
  - Tarda unos 4–5 s en engancharse y unos 5 s en seguir un cambio de tempo.
  - **Calibración (una vez por sala)**: con AUTO en LOCK, si el roll va un poco por delante o por detrás, corrígelo con NUDGE. La app recuerda ese ajuste para la próxima vez.
  - TAP o −/+ apagan AUTO y vuelves al modo manual.
  - Pon el iPad cerca de un monitor y usa un cable minijack‑RCA estéreo normal (TRS, 3 anillos). Con uno de 4 anillos el iPad dejaría de usar su micrófono.
  - Safari pedirá permiso para el micrófono: acéptalo.
- **QUANTIZE ON**: los rolls caen en la rejilla del BPM. Con OFF arrancan en el momento en que tocas.
- **PITCH / DECAY**: arrastra arriba o abajo. Con doble toque vuelven al valor por defecto.
- **VOLUME**: 0 dB a las 3 en punto, hasta +6 dB. Hay un limitador en la salida para que no sature.

Los ajustes se guardan en el iPad.

## Sincronizar con Traktor (LINK)
La app sigue el reloj de Traktor por **Ableton Link**: BPM, beat y compás. Necesitas SYNC en los decks de Traktor, el iPad y el Mac en la **misma wifi** y Traktor Pro 3 o 4.

**En el Mac de Traktor**
1. Abre Traktor y activa **LINK** en la barra superior. En Preferences, Ableton Link tiene que estar activado.
2. Haz doble clic en `bridge/start.command`. La primera vez instala lo que necesita (hace falta internet) y puede pedirte permiso para aceptar conexiones entrantes: acéptalo.
   Si macOS no deja abrirlo: clic derecho → Abrir → Abrir.
3. La ventana muestra una dirección (`http://…:8770/`) y un QR. Déjala abierta mientras pinchas.

**Arranque automático (instalado en este Mac)**
- El puente arranca solo al encender el Mac y se reinicia si se cierra: no hace falta abrir `start.command`.
- Mientras Traktor o Rekordbox no tengan LINK activado, el puente espera fuera de Link. En cuanto los detecta, se une a su sesión y adopta su tempo, así nunca les cambia el BPM.
- En el iPad, abre `http://192.168.0.193:8770/` (o `http://admins-MacBook-Pro.local:8770/`) y añádelo a la pantalla de inicio. Desde la app de GitHub Pages, el botón LINK también lleva ahí.
- La app se ejecuta desde una copia en `~/Library/Application Support/ROLLPAD`. **Después de cambiar la app, vuelve a abrir `bridge/autostart-on.command`** para actualizar esa copia.
- Registro: `~/Library/Logs/rollpad-bridge.log`. Para quitar el arranque automático: `bridge/autostart-off.command`.
- Si usas una VPN, desactívala o permite las conexiones de red local: si no, el iPad no llega al puente y el puente no ve a Traktor.

**En el iPad**
1. Escanea el QR con la cámara o escribe la dirección en Safari.
2. Toca **ON**. El botón **LINK** se enciende solo y debajo de SYNC pone **TRAKTOR · SYNC**: ya va con Traktor. TAP y −/+ quedan desactivados porque el tempo lo marca Traktor.
3. Si quieres, Compartir → Añadir a pantalla de inicio. Será un segundo icono; el de siempre sigue funcionando sin puente.
4. **Calibración, una vez**: si el roll suena un pelín antes o después del bombo, corrígelo con NUDGE. La app recuerda el ajuste.

**Qué indica debajo de SYNC**
- **TRAKTOR · SYNC**: enganchada a Traktor.
- **SIN TRAKTOR**: el puente está en marcha, pero Traktor no tiene LINK activado. La app mantiene el último BPM y vuelve a dejar usar TAP.
- **SIN PUENTE**: no encuentra el Mac (puente cerrado o wifi distinta). Reintenta sola cada segundo.
- LINK solo funciona abriendo la dirección que muestra el puente. Desde GitHub Pages, al tocar LINK la app te lo recuerda.

**Cosas a saber**
- Abierta desde el puente, la app no tiene modo sin conexión ni AUTO BPM por micro (Safari solo los permite en webs HTTPS). Tampoco puede impedir que se apague la pantalla: pon Ajustes → Pantalla y brillo → Bloqueo automático → **Nunca**.
- Los sonidos cargados con CARGAR… se guardan por dirección: los de la app de GitHub Pages no aparecen en la del puente, y al revés. Para pasarlos: AJUSTES → Copia de seguridad.
- La wifi del local puede bloquear la conexión entre aparatos. Si sale SIN PUENTE estando todo encendido, usa un router de viaje propio o el punto de acceso de un móvil para los dos.

## Mesas Pioneer y MIDI por USB
Safari en el iPad no puede leer MIDI. Por eso la mesa o el controlador se conectan por USB **al Mac del puente**, y el puente lo manda al iPad por wifi. En Chrome o Edge, en un ordenador, también funciona conectándolos directamente.

1. Conecta la mesa (DJM) o el controlador al Mac por USB. Las DJM necesitan el driver de Pioneer DJ instalado en el Mac.
2. Abre `bridge/start.command`. La primera vez instala el soporte MIDI (hace falta internet). La ventana muestra `MIDI: conectado …` con el nombre de cada aparato.
3. Abre la app en el iPad desde la dirección del puente. En AJUSTES → MIDI verás los aparatos conectados.

**Seguir el tempo de la mesa (MIDI clock)**
- En la DJM, activa la salida MIDI y pulsa **START**: la mesa envía MIDI clock con el BPM de su contador.
- En la app, toca **MIDI** en SYNC. Debajo pondrá **CLOCK · SYNC** (tempo y fase) o **CLOCK · SOLO BPM** si la mesa no ha mandado START.
- Si el roll va un pelín antes o después, corrígelo con NUDGE. Se guarda.

**Mapear controles**
- Por defecto, las notas 36–39 tocan los pads 1–4 y las notas 40–44 los rolls 1/1…1/16 (lo habitual en controladores de pads).
- AJUSTES → MIDI → **APRENDER** junto a la función y mueve el control: botón, pad, knob o fader. FILTER, FX X, FX WET y VOLUME aceptan knobs y faders.

**Sacar el audio por USB a la mesa**: si iPadOS reconoce la mesa como tarjeta de sonido (class compliant), la app suena por ahí sin más; Safari no permite elegir canal. Si no la reconoce, usa el cable minijack‑RCA.

## Publicarla (una sola vez)
Safari solo permite el modo offline si la app se sirve por HTTPS.

**GitHub Pages**
1. Crea un repositorio en github.com (puede ser privado si tienes GitHub Pro; si no, público).
2. Sube el contenido de esta carpeta (Add file → Upload files).
3. Settings → Pages → Branch: `main`, carpeta `/ (root)` → Save.
4. Al cabo de un minuto estará en `https://TU-USUARIO.github.io/NOMBRE-REPO/`.

**Netlify (alternativa)**: entra en app.netlify.com/drop con tu cuenta y arrastra esta carpeta.

## Instalarla en el iPad
1. Abre la URL en Safari.
2. Compartir → **Añadir a pantalla de inicio**.
3. Ábrela desde el icono una vez con internet, para que guarde los sonidos. A partir de ahí funciona sin conexión.

## Antes de pinchar
- Volumen del iPad al máximo y ganancia del canal de la Xone a 0; ajusta el nivel con el knob VOLUME de la app.
- Activa el modo avión para que no entren notificaciones por la salida.
- Si iPadOS pausa el audio (llamada, Siri…), la app muestra ON otra vez: tócalo.

## Cambiar algo
- Sonidos: desde la app (AJUSTES → Sonidos), o sustituyendo los WAV de `samples/` (mismos nombres). Los bancos B–D están en `sounds.js`.
- Después de cambiar cualquier archivo, sube el número de `CACHE` en `sw.js` (`rollpad-v2`, …) para que el iPad descargue la versión nueva.

Probar en el Mac: `python3 -m http.server 8765` dentro de esta carpeta y abre http://localhost:8765.
