# X-PAD (estilo RMX-1000) para iPad

Web app para Safari. Una vez instalada en la pantalla de inicio funciona sin internet.
Salida: minijack del iPad → cable minijack‑RCA → entrada LINE de un canal de la Xone:96.

## Cómo se toca
- **Pad**: un golpe. Al volver a disparar el mismo pad se corta el anterior, como en el hardware.
- **Roll**: mantén un pad y arrastra el dedo hasta la tira ROLL · BEAT. Desliza por la tira para cambiar entre 1/1 y 1/16, vuelve al pad o suelta para parar.
- **Roll con dos dedos**: mantén uno o varios pads y toca la tira con otro dedo. Si tocas solo la tira, hace roll del último pad (el que tiene el LED azul).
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

**En el iPad**
1. Escanea el QR con la cámara o escribe la dirección en Safari.
2. Toca **ON**. El botón **LINK** se enciende solo y abajo pone **SYNC**: ya va con Traktor. TAP y −/+ quedan desactivados porque el tempo lo marca Traktor.
3. Si quieres, Compartir → Añadir a pantalla de inicio. Será un segundo icono; el de siempre sigue funcionando sin puente.
4. **Calibración, una vez**: si el roll suena un pelín antes o después del bombo, corrígelo con NUDGE. La app recuerda el ajuste.

**Qué indica debajo de LINK**
- **SYNC**: enganchada a Traktor.
- **SIN TRAKTOR**: el puente está en marcha, pero Traktor no tiene LINK activado. La app mantiene el último BPM y vuelve a dejar usar TAP.
- **SIN PUENTE**: no encuentra el Mac (puente cerrado o wifi distinta). Reintenta sola cada segundo.
- **ABRE EL PUENTE**: has abierto la app de GitHub Pages. LINK solo funciona abriendo la dirección que muestra el puente.

**Cosas a saber**
- Abierta desde el puente, la app no tiene modo sin conexión ni AUTO BPM por micro (Safari solo los permite en webs HTTPS). Tampoco puede impedir que se apague la pantalla: pon Ajustes → Pantalla y brillo → Bloqueo automático → **Nunca**.
- La wifi del local puede bloquear la conexión entre aparatos. Si sale SIN PUENTE estando todo encendido, usa un router de viaje propio o el punto de acceso de un móvil para los dos.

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
- Sonidos: sustituye los WAV de `samples/` (mismos nombres).
- Después de cambiar cualquier archivo, sube el número de `CACHE` en `sw.js` (`xpad-v2`, …) para que el iPad descargue la versión nueva.

Probar en el Mac: `python3 -m http.server 8765` dentro de esta carpeta y abre http://localhost:8765.
