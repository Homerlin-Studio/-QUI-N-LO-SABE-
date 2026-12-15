# ¿Quién lo sabe? (prototipo)

Concurso para jugar en casa: la tele hace de plató y cada móvil es un pulsador.

- Tele: abre la web (o `?tv=1`). Muestra un QR y un código de 4 letras.
- Móvil: escanea el QR (abre `?s=CODIGO`), elige nombre, color y nivel.
- El primero en entrar es el anfitrión: empieza, pausa y salta preguntas.
- Mando de la tele: flechas, OK y Atrás (pausa).
- Rondas: 1 «Todos a una», 2 «¿Quién lo sabe?» (votos), 3 «El duelo» (reto y apuestas), 4 «El panel» (12 casillas, dos sorpresas) y 5 «La final» (escalera).
- Karaoke (entre la ronda 2 y el duelo; se quita en la sala con «Karaoke: no»): cada concursante canta un fragmento de una canción de dominio público (`songs.js`). La tele pone acompañamiento, letra y notas. El móvil detecta el tono (`pitch.js`) y solo envía la nota y la puntuación, sin grabaciones ni servidor.
- El botón rojo (antes de la final): una pregunta por nivel; el pulsador se abre primero para Infantil, 2 s después para Medio y 4 s después para Experto. Quien pulsa responde: acierto +100, fallo = eliminado (rebote para el resto). El último en pie gana 300.
- Pruebas físicas (se quitan en la sala con «Pruebas físicas: no»): karaoke, «Las estatuas» (eliminatoria con el acelerómetro: moverse con la música parada o quedarse quieto con música elimina; margen 1 s que baja a 0,6 s, igual para todos) y «Pulso de cirujano» (bola en el centro inclinando el móvil, con terremotos; hasta 300 puntos).
- Ensayo de canciones: `?tv=1&ensayo=1` reproduce cada canción con la melodía guía y permite activarla o quitarla del juego en esa tele. Las marcadas «por revisar» se transcribieron de memoria.
- Móvil: solo botones A/B/C/D grandes; la pregunta se lee en la tele.
- Banco: 64 huecos × 3 niveles = 192 preguntas (questions.js).
- Conexión tele–móviles: WebRTC con PeerJS (servidor de señalización público).
- Pruebas en un solo ordenador: añade `&local=1` (pestañas del mismo navegador).
- Es una web estática: se puede servir desde GitHub Pages o cualquier hosting.

## Créditos de sonido
- Muestras de instrumentos (carpeta `sounds/`): FluidR3 GM SoundFont, © 2000-2002, 2008, 2013 Frank Wen, licencia MIT, convertidas a MP3 por el paquete npm `soundfont-for-samplers` (MIT).
- Muestras de las canciones originales: reproductor oficial incrustado de Spotify (identificadores en `songs.js`, objeto `SPOTIFY`).
