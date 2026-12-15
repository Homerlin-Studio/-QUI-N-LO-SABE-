# ¿Quién lo sabe? (prototipo)

Concurso para jugar en casa: la tele hace de plató y cada móvil es un pulsador.

- Tele: abre la web (o `?tv=1`). Muestra un QR y un código de 4 letras.
- Móvil: escanea el QR (abre `?s=CODIGO`), elige nombre, color y nivel.
- El primero en entrar es el anfitrión: empieza, pausa y salta preguntas.
- Mando de la tele: flechas, OK y Atrás (pausa).
- Rondas: 1 «Todos a una» (8 preguntas) y 2 «¿Quién lo sabe?» (6 preguntas con voto).
- Conexión tele–móviles: WebRTC con PeerJS (servidor de señalización público).
- Pruebas en un solo ordenador: añade `&local=1` (pestañas del mismo navegador).
- Es una web estática: se puede servir desde GitHub Pages o cualquier hosting.
