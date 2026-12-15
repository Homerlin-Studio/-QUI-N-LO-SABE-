// Canciones del karaoke: todas de dominio público (música y letra).
// Cada línea: [letra, notas]. Nota = "Do4:duración en tiempos"; R = silencio.
// rev: true = melodía transcrita de memoria, pendiente de comprobar de oído
// en el modo ensayo (?tv=1&ensayo=1). Solo entran en el juego las que no
// llevan rev, más las que se activen en el ensayo de esa tele.
(function () {
  const RAW = [
    { id: 'martinillo', st: 'pop', t: 'Martinillo', a: 'Tradicional', bpm: 104, bar: 4, k: 'C', lines: [
      ['Martinillo, Martinillo', 'C4:1 D4:1 E4:1 C4:1 C4:1 D4:1 E4:1 C4:1'],
      ['¿dónde estás? ¿Dónde estás?', 'E4:1 F4:1 G4:2 E4:1 F4:1 G4:2'],
      ['Toca la campana, toca la campana', 'G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1 G4:.5 A4:.5 G4:.5 F4:.5 E4:1 C4:1'],
      ['din, don, dan; din, don, dan', 'C4:1 G3:1 C4:2 C4:1 G3:1 C4:2']
    ] },
    { id: 'corro', st: 'marcha', t: 'Al corro de la patata', a: 'Tradicional', bpm: 116, bar: 2, k: 'C', rev: true, lines: [
      ['Al corro de la patata', 'G4:.5 G4:.5 A4:.5 G4:.5 E4:.5 G4:.5 G4:.5 E4:.5'],
      ['comeremos ensalada', 'A4:.5 A4:.5 B4:.5 A4:.5 G4:.5 A4:.5 G4:.5 E4:.5'],
      ['como comen los señores', 'G4:.5 G4:.5 A4:.5 G4:.5 E4:.5 G4:.5 G4:.5 E4:.5'],
      ['naranjitas y limones', 'A4:.5 G4:.5 F4:.5 E4:.5 D4:.5 E4:.5 C4:1'],
      ['¡Achupé, achupé, sentadita me quedé!', 'G4:.5 G4:.5 C5:1 G4:.5 G4:.5 C5:1 G4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:.5 C4:1']
    ] },
    { id: 'patio', st: 'vals', t: 'El patio de mi casa', a: 'Tradicional', bpm: 120, bar: 3, k: 'C', rev: true, lines: [
      ['El patio de mi casa es particular', 'G4:.5 C5:.5 C5:.5 C5:.5 D5:.5 E5:.5 C5:1 D5:.5 E5:.5 D5:.5 C5:.5 B4:1.5'],
      ['cuando llueve se moja como los demás', 'G4:.5 B4:.5 B4:.5 B4:.5 C5:.5 D5:.5 B4:1 C5:.5 D5:.5 C5:.5 B4:.5 C5:1.5'],
      ['Agáchate y vuélvete a agachar', 'E5:.5 E5:.5 C5:.5 G4:1 R:.5 E5:.5 E5:.5 C5:.5 D5:.5 E5:.5 D5:1.5'],
      ['que los agachaditos no saben bailar', 'G4:.5 C5:.5 C5:.5 C5:.5 D5:.5 E5:.5 D5:.5 C5:.5 D5:.5 B4:.5 C5:2']
    ] },
    { id: 'muneca', st: 'marcha', t: 'Tengo una muñeca vestida de azul', a: 'Tradicional', bpm: 112, bar: 2, k: 'C', rev: true, lines: [
      ['Tengo una muñeca vestida de azul', 'C4:.5 E4:.5 G4:.5 G4:.5 G4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:.5 E4:1'],
      ['zapatitos blancos, delantal de tul', 'D4:.5 F4:.5 A4:.5 A4:.5 A4:.5 B4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:1'],
      ['La llevé a paseo, se me constipó', 'C4:.5 E4:.5 G4:.5 G4:.5 G4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:.5 E4:1'],
      ['la tengo en la cama con mucho dolor', 'D4:.5 F4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:.5 E4:.5 D4:.5 B3:.5 C4:1']
    ] },
    { id: 'arroz', st: 'vals', t: 'Arroz con leche', a: 'Tradicional', bpm: 120, bar: 3, k: 'C', rev: true, lines: [
      ['Arroz con leche, me quiero casar', 'G4:1 C5:1 C5:1 B4:.5 C5:.5 D5:1 C5:1 B4:1 A4:1 G4:2'],
      ['con una señorita de San Nicolás', 'G4:.5 A4:.5 B4:1 B4:1 C5:.5 D5:.5 E5:1 D5:1 C5:1 B4:1 C5:2'],
      ['que sepa coser, que sepa bordar', 'E5:1 E5:1 D5:1 C5:1 C5:2 D5:1 D5:1 C5:1 B4:1 B4:2'],
      ['que sepa abrir la puerta para ir a jugar', 'G4:.5 A4:.5 B4:1 B4:1 C5:.5 D5:.5 E5:1 D5:1 C5:1 B4:1 C5:2']
    ] },
    { id: 'boton', st: 'marcha', t: 'Debajo un botón', a: 'Tradicional', bpm: 116, bar: 2, k: 'C', rev: true, lines: [
      ['Debajo un botón, ton, ton', 'E4:.5 E4:.5 E4:.5 F4:.5 G4:1 G4:.5 G4:.5'],
      ['que encontró Martín, tin, tin', 'F4:.5 F4:.5 F4:.5 E4:.5 D4:1 D4:.5 D4:.5'],
      ['había un ratón, ton, ton', 'E4:.5 E4:.5 E4:.5 F4:.5 G4:1 G4:.5 G4:.5'],
      ['¡ay, qué chiquitín, tin, tin!', 'F4:.5 E4:.5 D4:.5 E4:.5 C4:1 C4:.5 C4:.5']
    ] },
    { id: 'peces', st: 'villancico', t: 'Los peces en el río', a: 'Tradicional', bpm: 132, bar: 2, k: 'E', minor: true, rev: true, lines: [
      ['Pero mira cómo beben los peces en el río', 'B4:.5 B4:.5 B4:.5 B4:.5 C5:.5 B4:.5 A4:.5 G4:.5 A4:.5 A4:.5 G4:.5 F#4:.5 E4:1 R:1'],
      ['pero mira cómo beben por ver a Dios nacido', 'B4:.5 B4:.5 B4:.5 B4:.5 C5:.5 B4:.5 A4:.5 G4:.5 A4:.5 A4:.5 G4:.5 F#4:.5 E4:1 R:1'],
      ['Beben y beben y vuelven a beber', 'G4:.5 G4:.5 A4:.5 B4:.5 C5:.5 B4:.5 A4:.5 G4:.5 F#4:1.5 R:.5'],
      ['los peces en el río por ver a Dios nacer', 'A4:.5 A4:.5 G4:.5 F#4:.5 G4:.5 A4:.5 G4:.5 F#4:.5 E4:.5 D#4:.5 E4:1.5']
    ] },
    { id: 'campana', st: 'villancico', t: 'Campana sobre campana', a: 'Tradicional', bpm: 120, bar: 2, k: 'C', rev: true, lines: [
      ['Campana sobre campana', 'G4:.5 C5:.5 C5:.5 C5:.5 D5:.5 E5:.5 C5:1'],
      ['y sobre campana una', 'G4:.5 B4:.5 B4:.5 B4:.5 C5:.5 D5:.5 B4:1'],
      ['asómate a la ventana', 'G4:.5 C5:.5 C5:.5 C5:.5 D5:.5 E5:.5 F5:1'],
      ['verás al Niño en la cuna', 'E5:.5 D5:.5 C5:.5 B4:.5 A4:.5 B4:.5 C5:1'],
      ['Belén, campanas de Belén', 'G4:1 C5:1.5 B4:.5 A4:.5 G4:.5 F4:.5 E4:.5 G4:2'],
      ['que los ángeles tocan, ¿qué nueva me traéis?', 'G4:.5 A4:.5 B4:.5 C5:.5 D5:.5 E5:.5 D5:1 C5:.5 B4:.5 A4:.5 B4:.5 C5:2']
    ] },
    { id: 'marimorena', st: 'villancico', t: 'Ande, ande, ande, la Marimorena', a: 'Tradicional', bpm: 126, bar: 2, k: 'C', rev: true, lines: [
      ['Ande, ande, ande, la Marimorena', 'G4:.5 G4:.5 A4:.5 A4:.5 G4:.5 G4:.5 E4:.5 G4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:1'],
      ['ande, ande, ande, que es la Nochebuena', 'F4:.5 F4:.5 G4:.5 G4:.5 F4:.5 F4:.5 D4:.5 F4:.5 G4:.5 F4:.5 E4:.5 D4:.5 C4:1'],
      ['En el portal de Belén hay estrellas, sol y luna', 'E4:.5 E4:.5 F4:.5 G4:.5 G4:.5 G4:.5 A4:.5 G4:.5 F4:.5 E4:.5 F4:.5 D4:1 R:.5'],
      ['la Virgen y San José y el Niño que está en la cuna', 'D4:.5 D4:.5 E4:.5 F4:.5 F4:.5 F4:.5 G4:.5 F4:.5 E4:.5 D4:.5 E4:.5 C4:1 R:.5']
    ] },
    { id: 'belen', st: 'villancico', t: 'Hacia Belén va una burra', a: 'Tradicional', bpm: 120, bar: 2, k: 'C', rev: true, lines: [
      ['Hacia Belén va una burra, rin, rin', 'C4:.5 E4:.5 G4:.5 G4:.5 G4:.5 A4:.5 G4:.5 E4:.5 G4:1 G4:1'],
      ['yo me remendaba, yo me remendé', 'A4:.5 A4:.5 A4:.5 G4:.5 F4:.5 F4:.5 F4:.5 E4:.5 D4:.5 D4:.5 E4:.5 F4:.5 E4:1'],
      ['yo me eché un remiendo, yo me lo quité', 'A4:.5 A4:.5 A4:.5 G4:.5 F4:.5 F4:.5 F4:.5 E4:.5 D4:.5 D4:.5 E4:.5 D4:.5 C4:1'],
      ['cargada de chocolate', 'G4:.5 G4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:.5 C4:1.5']
    ] },
    { id: 'fum', st: 'villancico', t: 'Fum, fum, fum', a: 'Tradicional catalana', bpm: 120, bar: 2, k: 'D', minor: true, rev: true, lines: [
      ['Vint-i-cinc de desembre', 'D4:.5 D4:.5 A4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:.5'],
      ['fum, fum, fum', 'A4:1 A4:1 A4:2'],
      ['Ha nascut un minyonet ros i blanquet, ros i blanquet', 'D5:.5 C5:.5 Bb4:.5 A4:.5 G4:.5 A4:.5 Bb4:.5 A4:.5 G4:.5 F4:.5 E4:1 G4:.5 F4:.5 E4:.5 D4:1'],
      ['fill de la Verge Maria, n’és nat en una establia', 'D4:.5 E4:.5 F4:.5 G4:.5 A4:.5 A4:.5 A4:1 D4:.5 E4:.5 F4:.5 G4:.5 A4:.5 A4:.5 A4:1'],
      ['fum, fum, fum', 'D5:1 C5:1 D5:2']
    ] },
    { id: 'riu', st: 'villancico', t: 'Riu, riu, chiu', a: 'Anónimo (Cancionero de Upsala, 1556)', bpm: 132, bar: 2, k: 'G', rev: true, lines: [
      ['Riu, riu, chiu, la guarda ribera', 'G4:1 G4:1 G4:1 R:1 G4:.5 F#4:.5 G4:.5 A4:.5 B4:1 G4:1'],
      ['Dios guardó el lobo de nuestra cordera', 'B4:.5 C5:.5 D5:1 C5:.5 B4:.5 A4:1 B4:.5 A4:.5 G4:.5 F#4:.5 G4:2'],
      ['Dios guardó el lobo de nuestra cordera', 'B4:.5 C5:.5 D5:1 C5:.5 B4:.5 A4:1 B4:.5 A4:.5 G4:.5 F#4:.5 G4:2'],
      ['El lobo rabioso la quiso morder', 'D4:.5 G4:.5 G4:.5 A4:.5 B4:.5 B4:.5 A4:.5 G4:.5 A4:.5 B4:.5 A4:1'],
      ['mas Dios poderoso la supo defender', 'D4:.5 G4:.5 G4:.5 A4:.5 B4:.5 B4:.5 A4:.5 G4:.5 A4:.5 F#4:.5 G4:2']
    ] },
    { id: 'nochepaz', st: 'balada', t: 'Noche de paz', a: 'F. X. Gruber, letra de F. Fliedner', bpm: 96, bar: 3, k: 'C', lines: [
      ['Noche de paz, noche de amor', 'G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3'],
      ['todo duerme en derredor', 'D5:2 D5:1 B4:3 C5:2 C5:1 G4:3'],
      ['brilla la estrella de paz', 'D5:2 D5:1 F5:1.5 D5:.5 B4:1 C5:3 E5:3'],
      ['brilla la estrella de paz', 'C5:1.5 G4:.5 E4:1 G4:1.5 F4:.5 D4:1 C4:6']
    ] },
    { id: 'manton', st: 'habanera', t: '¿Dónde vas con mantón de Manila?', a: 'T. Bretón, letra de R. de la Vega (La verbena de la Paloma)', bpm: 112, bar: 2, k: 'C', rev: true, lines: [
      ['¿Dónde vas con mantón de Manila?', 'G4:.5 G4:.5 G4:.5 C5:.5 C5:.5 B4:.5 C5:.5 D5:.5 C5:1 R:1'],
      ['¿Dónde vas con vestido chiné?', 'G4:.5 G4:.5 G4:.5 B4:.5 B4:.5 A4:.5 B4:.5 C5:.5 B4:1 R:1'],
      ['A lucirme y a ver la verbena', 'G4:.5 G4:.5 A4:.5 B4:.5 C5:.5 D5:.5 E5:.5 D5:.5 C5:1 R:1'],
      ['y a meterme en la cama después', 'E5:.5 D5:.5 C5:.5 B4:.5 A4:.5 G4:.5 A4:.5 B4:.5 C5:2']
    ] },
    { id: 'revoltosa', st: 'vals', t: 'Dúo de La revoltosa', a: 'R. Chapí, letra de J. López Silva y C. Fernández Shaw', bpm: 100, bar: 3, k: 'G', rev: true, lines: [
      ['¿Por qué de mis ojos los tuyos retiras?', 'D4:1 G4:1 G4:1 A4:1 B4:1 B4:1 C5:1 B4:1 A4:1 G4:3'],
      ['¿Por qué no me miras como antes me mirabas?', 'D4:1 A4:1 A4:1 B4:1 C5:1 C5:1 D5:1 C5:1 B4:1 A4:3'],
      ['¿Por qué de mis ojos los tuyos retiras?', 'D4:1 G4:1 G4:1 A4:1 B4:1 B4:1 C5:1 B4:1 A4:1 G4:3']
    ] },
    { id: 'paloma', st: 'habanera', t: 'La paloma', a: 'Sebastián Iradier', bpm: 84, bar: 2, k: 'G', rev: true, lines: [
      ['Cuando salí de La Habana, ¡válgame Dios!', 'D4:.5 G4:.5 G4:.5 G4:.5 F#4:.5 G4:.5 A4:.5 G4:.5 B4:1 A4:.5 G4:.5 F#4:1 R:1'],
      ['nadie me ha visto salir si no fui yo', 'D4:.5 F#4:.5 F#4:.5 F#4:.5 E4:.5 F#4:.5 G4:.5 F#4:.5 A4:1 G4:.5 F#4:.5 G4:1 R:1'],
      ['Si a tu ventana llega una paloma', 'B4:.75 B4:.25 B4:.5 C5:.5 D5:1 B4:.5 G4:.5 A4:1 R:1'],
      ['trátala con cariño, que es mi persona', 'A4:.75 A4:.25 A4:.5 B4:.5 C5:1 A4:.5 F#4:.5 G4:2']
    ] },
    { id: 'carmen', st: 'habanera', t: 'Habanera de Carmen', a: 'G. Bizet, letra de H. Meilhac y L. Halévy', bpm: 72, bar: 2, k: 'D', minor: true, rev: true, lines: [
      ['L’amour est un oiseau rebelle', 'D5:.75 C#5:.25 C5:.5 C5:.5 B4:.25 Bb4:.25 A4:.5 A4:1'],
      ['que nul ne peut apprivoiser', 'Bb4:.75 A4:.25 Ab4:.5 G4:.5 F4:.25 G4:.25 F4:.5 E4:1'],
      ['et c’est bien en vain qu’on l’appelle', 'D5:.75 C#5:.25 C5:.5 C5:.5 B4:.25 Bb4:.25 A4:.5 A4:1'],
      ['s’il lui convient de refuser', 'Bb4:.75 A4:.25 G4:.5 F4:.5 G4:.5 E4:.5 D4:1']
    ] },
    { id: 'donna', st: 'vals', t: 'La donna è mobile', a: 'G. Verdi, letra de F. M. Piave (Rigoletto)', bpm: 132, bar: 3, k: 'C', rev: true, lines: [
      ['La donna è mobile', 'G4:.5 G4:.5 G4:.5 Bb4:.5 A4:.5 F4:1.5 R:1.5'],
      ['qual piuma al vento', 'F4:.5 F4:.5 F4:.5 A4:.5 G4:.5 E4:1.5 R:1.5'],
      ['muta d’accento', 'G4:.5 G4:.5 G4:.5 C5:.5 B4:.5 A4:1.5 R:1.5'],
      ['e di pensiero', 'A4:.5 B4:.5 C5:.5 D5:.5 B4:.5 G4:1.5 R:1.5']
    ] },
    { id: 'sole', st: 'napolitana', t: '’O sole mio', a: 'E. di Capua, letra de G. Capurro', bpm: 76, bar: 4, k: 'C', rev: true, lines: [
      ['Ma n’atu sole, cchiù bello, oje ne’', 'G4:1 E4:.5 F4:.5 G4:1.5 G4:.5 A4:.5 G4:.5 F4:.5 E4:.5 D4:2'],
      ['’o sole mio sta ’nfronte a te!', 'F4:1 D4:.5 E4:.5 F4:1.5 F4:.5 G4:.5 F4:.5 E4:.5 D4:.5 C4:2'],
      ['’O sole, ’o sole mio', 'C5:1.5 B4:.5 A4:1 G4:1 C5:1.5 B4:.5 A4:2'],
      ['sta ’nfronte a te, sta ’nfronte a te!', 'G4:.5 A4:.5 G4:.5 F4:.5 E4:1 D4:1 G4:.5 F4:.5 E4:.5 D4:.5 C4:2']
    ] },
    { id: 'funiculi', st: 'napolitana', t: 'Funiculì, funiculà', a: 'L. Denza, letra de P. Turco', bpm: 126, bar: 2, k: 'C', rev: true, lines: [
      ['Jammo, jammo, ’ncoppa jammo jà', 'C4:1 C4:1 E4:1 E4:1 G4:.5 G4:.5 E4:.5 C4:.5 G4:2'],
      ['jammo, jammo, ’ncoppa jammo jà', 'D4:1 D4:1 F4:1 F4:1 A4:.5 A4:.5 F4:.5 D4:.5 G4:2'],
      ['Funiculì, funiculà', 'G4:.5 G4:.5 G4:.5 C5:1.5 G4:.5 G4:.5 G4:.5 C5:1.5'],
      ['funiculì, funiculà!', 'C5:.5 B4:.5 A4:.5 G4:1.5 F4:.5 E4:.5 D4:.5 C4:1.5']
    ] },
    { id: 'cucaracha', st: 'marcha', t: 'La cucaracha', a: 'Tradicional', bpm: 152, bar: 2, k: 'F', lines: [
      ['La cucaracha, la cucaracha', 'C4:.5 C4:.5 C4:.5 F4:1.5 A4:1 R:.5 C4:.5 C4:.5 C4:.5 F4:1.5 A4:1.5 R:.5'],
      ['ya no puede caminar', 'F4:1 F4:.5 E4:.5 E4:1 D4:.5 D4:.5 C4:2 R:1'],
      ['porque no tiene, porque le falta', 'C4:.5 C4:.5 C4:.5 E4:1.5 G4:1 R:.5 C4:.5 C4:.5 C4:.5 E4:1.5 G4:1.5 R:.5'],
      ['las dos patitas de atrás', 'C5:1 D5:.5 C5:.5 Bb4:.5 A4:.5 G4:.5 F4:2 R:1']
    ] },
    { id: 'colores', st: 'vals', t: 'De colores', a: 'Tradicional', bpm: 108, bar: 3, k: 'C', rev: true, lines: [
      ['De colores, de colores se visten los campos en la primavera', 'G4:1 C5:1 C5:1 C5:2 G4:1 C5:1 C5:1 B4:1 C5:.5 D5:.5 E5:.5 D5:.5 C5:.5 B4:.5 A4:1 B4:.5 C5:.5 D5:3'],
      ['De colores, de colores son los pajaritos que vienen de afuera', 'G4:1 D5:1 D5:1 D5:2 G4:1 D5:1 D5:1 C5:1 D5:.5 E5:.5 F5:.5 E5:.5 D5:.5 C5:.5 B4:1 C5:.5 D5:.5 E5:3'],
      ['Y por eso los grandes amores de muchos colores me gustan a mí', 'G4:.5 A4:.5 B4:.5 C5:.5 D5:.5 E5:.5 F5:1 E5:.5 D5:.5 C5:1 B4:.5 A4:.5 G4:.5 A4:.5 B4:1 D5:1 C5:3']
    ] },
    { id: 'susanna', st: 'pop', t: 'Oh! Susanna', a: 'Stephen Foster', bpm: 120, bar: 4, k: 'C', lines: [
      ['I come from Alabama with a banjo on my knee', 'C4:.5 D4:.5 E4:1 G4:1 G4:1.5 A4:.5 G4:1 E4:1 C4:1.5 D4:.5 E4:1 E4:1 D4:1 C4:1 D4:3'],
      ['I’m going to Louisiana, my true love for to see', 'C4:.5 D4:.5 E4:1 G4:1 G4:1.5 A4:.5 G4:1 E4:1 C4:1.5 D4:.5 E4:1 E4:1 D4:1 D4:1 C4:3'],
      ['Oh! Susanna, oh don’t you cry for me', 'F4:2 F4:1 A4:1 A4:2 A4:1 G4:1 G4:1 E4:1 C4:1 D4:1 R:2'],
      ['for I come from Alabama with a banjo on my knee', 'C4:.5 D4:.5 E4:1 G4:1 G4:1.5 A4:.5 G4:1 E4:1 C4:1.5 D4:.5 E4:1 E4:1 D4:1 D4:1 C4:3']
    ] },
    { id: 'jingle', st: 'pop', t: 'Jingle Bells', a: 'James Lord Pierpont', bpm: 132, bar: 4, k: 'C', lines: [
      ['Jingle bells, jingle bells, jingle all the way', 'E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1.5 D4:.5 E4:4'],
      ['Oh what fun it is to ride in a one-horse open sleigh, hey!', 'F4:1 F4:1 F4:1.5 F4:.5 F4:1 E4:1 E4:1 E4:.5 E4:.5 E4:1 D4:1 D4:1 E4:1 D4:2 G4:2'],
      ['Jingle bells, jingle bells, jingle all the way', 'E4:1 E4:1 E4:2 E4:1 E4:1 E4:2 E4:1 G4:1 C4:1.5 D4:.5 E4:4'],
      ['Oh what fun it is to ride in a one-horse open sleigh', 'F4:1 F4:1 F4:1.5 F4:.5 F4:1 E4:1 E4:1 E4:.5 E4:.5 G4:1 G4:1 F4:1 D4:1 C4:4']
    ] },
    { id: 'amazing', st: 'balada', t: 'Amazing Grace', a: 'John Newton (letra), melodía tradicional', bpm: 92, bar: 3, k: 'C', lines: [
      ['Amazing grace, how sweet the sound', 'G3:1 C4:2 E4:.5 C4:.5 E4:2 D4:1 C4:2 A3:1 G3:3'],
      ['that saved a wretch like me', 'G3:1 C4:2 E4:.5 C4:.5 E4:2 D4:1 G4:5'],
      ['I once was lost, but now am found', 'E4:1 G4:2 E4:.5 G4:.5 E4:2 D4:1 C4:2 A3:1 G3:3'],
      ['was blind, but now I see', 'G3:1 C4:2 E4:.5 C4:.5 E4:2 D4:1 C4:5']
    ] },
    { id: 'auld', st: 'balada', t: 'Auld Lang Syne', a: 'Robert Burns, melodía tradicional', bpm: 92, bar: 4, k: 'C', lines: [
      ['Should auld acquaintance be forgot', 'G3:1 C4:1.5 C4:.5 C4:1 E4:1 D4:1.5 C4:.5 D4:1 E4:1'],
      ['and never brought to mind?', 'C4:1.5 C4:.5 E4:1 G4:1 A4:3'],
      ['Should auld acquaintance be forgot', 'A4:1 G4:1.5 E4:.5 E4:1 C4:1 D4:1.5 C4:.5 D4:1 E4:1'],
      ['and days of auld lang syne?', 'C4:1.5 A3:.5 A3:1 G3:1 C4:3']
    ] },
    { id: 'saints', st: 'pop', t: 'When the Saints Go Marching In', a: 'Tradicional', bpm: 132, bar: 4, k: 'C', lines: [
      ['Oh when the saints go marching in', 'C4:1 E4:1 F4:1 G4:4 R:1 C4:1 E4:1 F4:1 G4:4 R:1'],
      ['oh when the saints go marching in', 'C4:1 E4:1 F4:1 G4:2 E4:2 C4:2 E4:2 D4:4 R:1'],
      ['Oh Lord, I want to be in that number', 'E4:1 E4:1 D4:1 C4:3 C4:1 E4:2 G4:1 G4:1 G4:1 F4:3 R:1'],
      ['when the saints go marching in', 'E4:1 F4:1 G4:2 E4:2 C4:2 D4:2 C4:4']
    ] }
  ];

  // Muestra de la canción original en Spotify (identificador de pista), una por canción.
  // Se reproduce con el reproductor oficial incrustado antes de cantar. Vacío = sin muestra.
  const SPOTIFY = {};
  RAW.forEach((s) => { if (SPOTIFY[s.id]) s.sp = SPOTIFY[s.id]; });

  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function midi(name) {
    const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
    if (!m) return null;
    return 12 * (Number(m[3]) + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }

  // Compila una canción: notas en segundos, líneas con su tramo y acordes por compás.
  const cache = {};
  function compile(s) {
    if (cache[s.id]) return cache[s.id];
    const spb = 60 / s.bpm;
    const notes = [], lines = [];
    let beat = 0;
    const total = s.lines.reduce((a, l) => a + l[1].trim().split(/\s+/).reduce((x, tok) => x + Number(tok.split(':')[1]), 0), 0);
    const src = total * spb < 14 ? s.lines.concat(s.lines) : s.lines; // los fragmentos muy cortos se cantan dos veces
    src.forEach(([text, seq]) => {
      const start = beat;
      seq.trim().split(/\s+/).forEach((tok) => {
        const [n, d] = tok.split(':');
        const dur = Number(d);
        if (n !== 'R') notes.push({ m: midi(n), b: beat, db: dur, t: beat * spb, d: dur * spb });
        beat += dur;
      });
      lines.push({ text, b0: start, b1: beat, t0: start * spb, t1: beat * spb });
    });
    const beats = Math.ceil(beat / s.bar) * s.bar;
    const ms = notes.map((n) => n.m);
    const out = Object.assign({}, s, { spb, notes, lines, beats, countIn: s.bar * Math.ceil(4 / s.bar), dur: beats * spb, lo: Math.min(...ms), hi: Math.max(...ms), chords: harmonize(s, notes, beats) });
    cache[s.id] = out;
    return out;
  }

  // Acompañamiento automático: elige para cada compás el acorde de la tonalidad que mejor encaja con la melodía.
  function harmonize(s, notes, beats) {
    const key = PC[s.k[0]] + (s.k[1] === '#' ? 1 : s.k[1] === 'b' ? -1 : 0);
    const cands = s.minor
      ? [[0, [0, 3, 7], 0], [5, [0, 3, 7], 0.15], [7, [0, 4, 7, 10], 0.1], [3, [0, 4, 7], 0.25], [8, [0, 4, 7], 0.3]]
      : [[0, [0, 4, 7], 0], [5, [0, 4, 7], 0.15], [7, [0, 4, 7, 10], 0.1], [9, [0, 3, 7], 0.3], [2, [0, 3, 7], 0.35]];
    const chords = [];
    let prev = 0;
    for (let b = 0; b < beats; b += s.bar) {
      const w = new Array(12).fill(0);
      notes.forEach((n) => {
        const a = Math.max(b, n.b), z = Math.min(b + s.bar, n.b + n.db);
        if (z > a) w[((n.m % 12) + 12) % 12] += (z - a) * (Math.abs(n.b - b) < 0.01 ? 1.5 : 1);
      });
      let best = null, bestS = -1e9;
      cands.forEach(([deg, iv, pen]) => {
        const root = (key + deg) % 12;
        let sc = 0;
        for (let pc = 0; pc < 12; pc++) if (w[pc]) sc += iv.includes((pc - root + 12) % 12) ? w[pc] : -0.6 * w[pc];
        sc -= pen + (root === prev ? -0.1 : 0);
        if (sc > bestS) { bestS = sc; best = { root, iv }; }
      });
      chords.push(best); prev = best.root;
    }
    return chords;
  }

  window.QLS_SONGS = {
    list: RAW,
    get(id) { const s = RAW.find((x) => x.id === id); return s ? compile(s) : null; },
    midi
  };
})();
