"use strict";
/* Mascota KraveAI como Zapatería La Económica: perfil arriba para
   elegirla (especie, color de ropa, accesorio) y mascota VIVA en el
   cuadro del hero, con el mismo movimiento ZLE: cuerpo fijo que solo
   respira, cabeza <=3deg, ojos que miran y parpadean, boca al hablar.
   Elección guardada en este teléfono. */
(function () {
  const KEY = "krave_mascota_v1";
  /* Defecto para todos: robotito. La migración corre una sola vez por
     teléfono (pone robotito aunque hubiera otra especie guardada);
     después cada quien puede cambiarla y su elección se respeta. */
  const DEFAULT_KEY = "krave_mascota_robotito_defecto_v156";
  const porId = (lista, id, defecto) =>
    lista.find((x) => x.id === id) || lista.find((x) => x.id === defecto) || lista[0];
  const ESPECIES = [
    { id: "robotito", nombre: "Robotito", piel: "#e7e8e2", acento: "#0284c7", detalle: "robot" },
    { id: "diablito", nombre: "Diablito", piel: "#f4d8c5", acento: "#e63946", detalle: "diablo" },
    { id: "gatito", nombre: "Gatito", piel: "#e7ceae", acento: "#ff8fab", detalle: "gato" },
    { id: "conejito", nombre: "Conejito", piel: "#f3e4c1", acento: "#ffb3c7", detalle: "conejo" },
    { id: "osito", nombre: "Osito", piel: "#cfa069", acento: "#8a5a33", detalle: "oso" },
    { id: "panda", nombre: "Panda", piel: "#e8e2d8", acento: "#2f3e46", detalle: "panda" },
    { id: "zorrito", nombre: "Zorrito", piel: "#da740f", acento: "#fff3e6", detalle: "zorro" },
    { id: "ajolotito", nombre: "Ajolotito", piel: "#e9b9bc", acento: "#ff5d8f", detalle: "ajolote" },
    { id: "tiernita", nombre: "Tiernita 🎀", piel: "#eccabc", acento: "#ff5d8f", detalle: "tierna" },
    { id: "enojon", nombre: "Enojón 😤", piel: "#7d8b8d", acento: "#5b7a8c", detalle: "enojon" },
    { id: "angelita", nombre: "Angelita 😇", piel: "#ddc4aa", acento: "#f2c94c", detalle: "angel" },
    { id: "osita", nombre: "Osita 🎀", piel: "#cb9c6c", acento: "#ff8fab", detalle: "osita" },
    { id: "unicornia", nombre: "Unicornia 🦄", piel: "#eee8e1", acento: "#c084fc", detalle: "unicornia" },
  ];
  const ROPAS = [
    { id: "verde", nombre: "Verde", color: "#2f7d5b" },
    { id: "dorado", nombre: "Dorado", color: "#d9a441" },
    { id: "rosa", nombre: "Rosa", color: "#ff8fab" },
    { id: "azul", nombre: "Azul", color: "#5b8def" },
    { id: "morado", nombre: "Morado", color: "#9b6dd6" },
    { id: "rojo", nombre: "Rojo", color: "#e63946" },
    { id: "menta", nombre: "Menta", color: "#63c7a5" },
    { id: "negro", nombre: "Negro", color: "#334155" },
  ];
  const ACCESORIOS = [
    { id: "ninguno", nombre: "Sin accesorio", ventas: 0, icono: "—" },
    { id: "mono", nombre: "Moño", ventas: 3, icono: "🎀" },
    { id: "gorra", nombre: "Gorra ZLE", ventas: 5, icono: "🧢" },
    { id: "tenisdorados", nombre: "Tenis dorados", ventas: 8, icono: "👟" },
    { id: "audifonos", nombre: "Audífonos", ventas: 10, icono: "🎧" },
    { id: "lentes", nombre: "Lentes", ventas: 15, icono: "🕶️" },
    { id: "collarcorazon", nombre: "Collar corazón", ventas: 18, icono: "💖" },
    { id: "cadena", nombre: "Cadena dorada", ventas: 20, icono: "⛓️" },
    { id: "lentescorazon", nombre: "Lentes corazón", ventas: 22, icono: "💗" },
    { id: "mochila", nombre: "Mochila", ventas: 25, icono: "🎒" },
    { id: "bufanda", nombre: "Bufanda", ventas: 30, icono: "🧣" },
    { id: "diadema", nombre: "Diadema de flores", ventas: 28, icono: "🌸" },
    { id: "sombrero", nombre: "Sombrero vaquero", ventas: 35, icono: "🤠" },
    { id: "gorradora", nombre: "Gorra ZLE dorada", ventas: 38, icono: "👑" },
    { id: "alas", nombre: "Alas", ventas: 40, icono: "🪽" },
    { id: "capa", nombre: "Capa de héroe", ventas: 45, icono: "🦸" },
    { id: "corona", nombre: "Corona", ventas: 50, icono: "👑" },
    { id: "aureola", nombre: "Aureola", ventas: 65, icono: "😇" },
    { id: "cetro", nombre: "Cetro real", ventas: 80, icono: "🪄" },
    { id: "trofeo", nombre: "Trofeo Leyenda", ventas: 100, icono: "🏆" },
  ];
  const ETAPAS = [
    { nombre: "Bebé", ventas: 0 },
    { nombre: "Estrella", ventas: 20 },
    { nombre: "Leyenda", ventas: 50 },
  ];
  const CARAS = {
    diablito:[39.5,60.5,27.8], gatito:[39.9,60.1,28.9], conejito:[40.4,59.6,34.9],
    osito:[39.8,60.2,27.7], panda:[39.3,60.7,27], zorrito:[40.3,59.7,33.8],
    ajolotito:[37.9,62.1,26.9], robotito:[38.8,61.2,33.8],
    tiernita:[39.7,60.3,34.6], enojon:[39.5,60.5,28.5], angelita:[40,60,34.3],
    osita:[39.7,60.3,33.5], unicornia:[35.8,54.4,37.4,33.2],
  };
  function caraSvg(e, estado) {
    // Sin dibujos sobre la cara: nada de cejas, párpados, boca ni vena
    // (se veían como manchas). La expresión va en cabeza/rostro/ojos/
    // boca por capas; solo flotan fuera de la cabeza las Zzz y una
    // galletita si tiene hambre. Triste sin lágrima: solo cabeza,
    // párpados y boca suaves.
    if (estado === "hambre") return `<svg class="masc-cara masc-expresion-svg" viewBox="0 0 100 118" aria-hidden="true">
      <g class="masc-galletita">
        <circle cx="80" cy="28" r="8.5"/>
        <circle cx="76.5" cy="25" r="1.5"/><circle cx="82.5" cy="24.5" r="1.3"/>
        <circle cx="79" cy="30.5" r="1.45"/><circle cx="84" cy="31" r="1.15"/>
      </g>
      <path class="masc-hambre-aroma" d="M72 16 q2.5-3 0-6 M80 15 q2.5-3 0-6"/>
    </svg>`;
    if (estado !== "dormida") return "";
    return `<svg class="masc-cara" viewBox="0 0 100 118" aria-hidden="true">
      <text class="masc-zzz masc-zzz-a" x="76" y="26">z</text>
      <text class="masc-zzz masc-zzz-b" x="83" y="18">Z</text>
      <text class="masc-zzz masc-zzz-c" x="90" y="9">Z</text>
    </svg>`;
  }
  // Posición tipo Muse: el cuerpo se queda quieto (solo respira) y
  // la CABEZA es una capa de la misma foto (máscara difuminada) que
  // voltea a ver a los lados y asiente. Los OJOS son recortes de la
  // misma foto: miran a izquierda/derecha y el párpado (color real
  // de su piel, solo un instante) los cierra al parpadear. Sin
  // dibujos encima: nada de manchas.
  function ojoHtml(e, src, x, oy) {
    // Recorte alineado EXACTO con la foto (parche 9.5% de ancho):
    // el centro del parche cae sobre el centro del ojo, sin media
    // luna ni mancha. Al moverse unos píxeles se lee como mirada.
    const W = 9.5, Hp = W / 0.92;
    const izq = (-(x - W / 2) / W * 100).toFixed(1);
    const arr = (-(oy * 1.1818 - Hp / 2) / Hp * 100).toFixed(1);
    return `<span class="masc-ojo" style="left:${x}%;top:${oy}%;--piel:${e.piel}">` +
      `<img class="masc-ojo-img" src="${src}" alt="" draggable="false" ` +
      `style="left:${izq}%;top:${arr}%">` +
      `<span class="masc-parpado-cierra"></span></span>`;
  }
  // Boca de cada especie (% del alto; x solo unicornia, que mira de
  // tres cuartos). Medida sobre las imágenes paradas 440x520.
  const BOCAS = {
    diablito:[50,33], gatito:[50,35], conejito:[50,39.5], osito:[50,34],
    panda:[50,34], zorrito:[50,39], ajolotito:[50,33.5], robotito:[50,39.5],
    tiernita:[50,40.5], enojon:[50,37.5], angelita:[50,40], osita:[50,39.5],
    unicornia:[45,42.5],
  };
  // Capas separadas, sin deformar la cara: cuerpo (foto base) +
  // cabeza/pelaje (orejas/branquias/pelo, con hueco donde va el
  // rostro) + rostro (mancha de la cara con mejillas) + ojos + boca.
  // La cabeza solo se inclina <=3deg; rostro y ojos se desplazan con
  // translateX y quedan frontales. Nada de skew/rotateY/scaleX.
  function rigCabeza(e, src) {
    const [x1, x2, oy, oy2] = CARAS[e.id] || CARAS.gatito;
    const [bx, by] = BOCAS[e.id] || BOCAS.gatito;
    const caraY = ((oy + by) / 2).toFixed(1);
    const img = (cls) => `<img class="${cls}" src="${src}" alt="" draggable="false" loading="lazy" decoding="async">`;
    return `<span class="masc-cabeza" style="--cara-y:${caraY}%">${img("masc-cabeza-img")}</span>` +
      `<span class="masc-rostro" style="--cara-y:${caraY}%;--boca-x:${bx}%;--boca-y:${by}%">` +
      img("masc-rostro-img") +
      ojoHtml(e, src, x1, oy) + ojoHtml(e, src, x2, oy2 || oy) +
      `<span class="masc-boca-capa">${img("masc-boca-img")}</span></span>` +
      // Pelitos difuminados de la misma foto sobre el borde del
      // rostro: tapan el círculo de la máscara sin dibujar nada.
      `<span class="masc-pelitos" style="--cara-y:${caraY}%">${img("masc-pelitos-img")}</span>`;
  }
  // Gestos tipo Jolly: patitas como capas de la misma foto (máscara
  // difuminada, sin dibujos ni manchas). La pata principal ya viene
  // levantada junto a la cara en la pose; la izquierda es la otra.
  function rigPatas(src) {
    const img = `<img class="masc-pata-img" src="${src}" alt="" draggable="false" loading="lazy" decoding="async">`;
    return `<span class="masc-pata masc-pata-principal">${img}</span>` +
      `<span class="masc-pata masc-pata-izquierda">${img}</span>`;
  }
  let accSeq = 0;
  // Accesorios 3D acomodados al personaje parado (440x520 -> viewBox
  // 100x118): cada uno se ancla a la cabeza/ojos/cuello/pies reales de
  // la especie, con volumen (gradientes, brillo, sombra de contacto y
  // perspectiva), no como calcomanía plana flotando.
  function accesorioSvg(id, ropa, e) {
    const p = "acc" + (++accSeq) + "-";
    const ANCLAS = { ajolotito: [46, 15], enojon: [45, 16], diablito: [39, 14],
      angelita: [37, 16], tiernita: [37, 16], osita: [36, 15],
      unicornia: [36, 17], robotito: [36, 15] };
    const ancla = ANCLAS[e && e.id] || [34, 14];
    const mitad = ancla[0], techo = ancla[1];
    const cara = CARAS[e && e.id] || CARAS.gatito;
    const x1 = cara[0], x2 = cara[1], ojoY = cara[2] * 1.18;
    const bocaY = (BOCAS[e && e.id] || BOCAS.gatito)[1] * 1.18;
    const cuello = Math.min(62, bocaY + 11);
    const defs = `<defs>
      <linearGradient id="${p}oro" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#fff0b3"/><stop offset=".45" stop-color="#f2c94c"/>
        <stop offset="1" stop-color="#b97e1e"/></linearGradient>
      <linearGradient id="${p}ropa" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${ropa}"/><stop offset="1" stop-color="${ropa}"/></linearGradient>
      <linearGradient id="${p}rosa" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffc2d9"/><stop offset=".55" stop-color="#ff5d8f"/>
        <stop offset="1" stop-color="#d6336c"/></linearGradient>
      <linearGradient id="${p}cristal" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#3b4a5a"/><stop offset=".5" stop-color="#101820"/>
        <stop offset="1" stop-color="#2b3a4a"/></linearGradient>
      <radialGradient id="${p}perla" cx=".35" cy=".3" r=".9">
        <stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#f3e8ff"/>
        <stop offset="1" stop-color="#c9b8e8"/></radialGradient>
    </defs>`;
    const sombra = (cx, cy, rx, ry, o) =>
      `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#14231c" opacity="${o || .18}"/>`;
    const brillo = (d, w, o) =>
      `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="${w || 2}" stroke-linecap="round" opacity="${o || .5}"/>`;
    const gorra = (fill, texto) => {
      const izq = 50 - Math.min(25, mitad - 8), der = 50 + Math.min(25, mitad - 8);
      return sombra(50, techo + 19, 24, 4, .16) +
        `<path d="M${izq} ${techo + 15} C${izq + 1} ${techo + 2} ${50 - 12} ${techo - 5} 50 ${techo - 5} C${50 + 12} ${techo - 5} ${der - 1} ${techo + 2} ${der} ${techo + 15} Q50 ${techo + 9} ${izq} ${techo + 15} Z" fill="${fill}"/>
        <path d="M50 ${techo - 5} C44 ${techo} 41 ${techo + 6} 40 ${techo + 12} M50 ${techo - 5} C56 ${techo} 59 ${techo + 6} 60 ${techo + 12}" fill="none" stroke="#000000" stroke-width="1.1" opacity=".18"/>
        <ellipse cx="50" cy="${techo - 5}" rx="3.4" ry="2.2" fill="${fill}" stroke="#00000022"/>
        <path d="M${izq - 3} ${techo + 15} Q50 ${techo + 22} ${der + 3} ${techo + 15} Q${der + 4} ${techo + 21} ${der - 6} ${techo + 23} Q50 ${techo + 27} ${izq + 6} ${techo + 23} Q${izq - 4} ${techo + 21} ${izq - 3} ${techo + 15} Z" fill="${fill}"/>
        <path d="M${izq - 3} ${techo + 15} Q50 ${techo + 22} ${der + 3} ${techo + 15} Q50 ${techo + 19} ${izq - 3} ${techo + 15} Z" fill="#000000" opacity=".16"/>
        ${brillo(`M${izq + 6} ${techo + 9} Q${izq + 10} ${techo} 44 ${techo - 2}`, 2.4, .45)}
        <text x="50" y="${techo + 9}" text-anchor="middle" font-size="8" font-weight="900" fill="${texto}">ZLE</text>`;
    };
    const zapato = (cx) => sombra(cx, 114.8, 11.5, 2.6, .28) +
      `<path d="M${cx - 10.5} 108.5 Q${cx} 111 ${cx + 10.5} 108.5 L${cx + 10.8} 112.5 Q${cx + 10.8} 116 ${cx + 6} 116 L${cx - 6} 116 Q${cx - 10.8} 116 ${cx - 10.8} 112.5 Z" fill="#fff7e0"/>
      <path d="M${cx - 10.8} 112.5 Q${cx} 115 ${cx + 10.8} 112.5 L${cx + 10.8} 113.6 Q${cx} 116.2 ${cx - 10.8} 113.6 Z" fill="#d9a441"/>
      <path d="M${cx - 9.8} 109 C${cx - 10.2} 101.5 ${cx - 7} 97.8 ${cx - 3.2} 96.8 L${cx + 3.4} 96.8 C${cx + 7.4} 97.8 ${cx + 10} 101.8 ${cx + 9.8} 109 Q${cx} 111.4 ${cx - 9.8} 109 Z" fill="url(#${p}oro)"/>
      <path d="M${cx - 9.8} 109 C${cx - 9.6} 104 ${cx - 6} 101.5 ${cx} 101.2 C${cx + 6} 101.5 ${cx + 9.6} 104 ${cx + 9.8} 109 Q${cx} 111.4 ${cx - 9.8} 109 Z" fill="#ffffff" opacity=".28"/>
      <rect x="${cx - 4.2}" y="94.6" width="8.4" height="7.5" rx="3.4" fill="url(#${p}oro)" stroke="#a86e14" stroke-width=".8"/>
      <path d="M${cx - 5.4} 100.4 L${cx + 5.4} 100.4 M${cx - 5.8} 103.4 L${cx + 5.8} 103.4 M${cx - 6} 106.4 L${cx + 6} 106.4" stroke="#fff8dc" stroke-width="1.9" stroke-linecap="round"/>
      <path d="M${cx - 8.8} 108.6 Q${cx - 4} 103 ${cx - 1} 102.4 L${cx - 2.6} 109.4 Z" fill="#8a5a10" opacity=".35"/>
      ${brillo(`M${cx - 7.5} 99.5 Q${cx - 8.6} 104 ${cx - 8.2} 107.5`, 1.8, .65)}`;
    const flor = (cx, cy, r, color) => {
      let petalos = "";
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
        petalos += `<circle cx="${(cx + Math.cos(a) * r * .72).toFixed(1)}" cy="${(cy + Math.sin(a) * r * .72).toFixed(1)}" r="${(r * .62).toFixed(1)}" fill="${color}"/>`;
      }
      return petalos + `<circle cx="${cx}" cy="${cy}" r="${(r * .48).toFixed(1)}" fill="url(#${p}oro)"/>` +
        `<circle cx="${cx - r * .16}" cy="${cy - r * .18}" r="${(r * .16).toFixed(1)}" fill="#ffffff" opacity=".8"/>`;
    };
    let cuerpo = "";
    switch (id) {
      case "gorra": cuerpo = gorra(ropa, "#f2c94c"); break;
      case "gorradora": cuerpo = gorra(`url(#${p}oro)`, "#173d2c") +
        `<path d="M50 ${techo - 13} l1.7 3.6 3.9.5 -2.9 2.7 .8 3.9 -3.5-1.9 -3.5 1.9 .8-3.9 -2.9-2.7 3.9-.5 Z" fill="#fff3c4" stroke="#c9922e" stroke-width=".7"/>`; break;
      case "mono": cuerpo = sombra(66, techo + 8, 15, 3.4, .15) +
        `<path d="M66 ${techo + 2} C54 ${techo - 8} 44 ${techo - 2} 47 ${techo + 6} C49 ${techo + 12} 58 ${techo + 9} 66 ${techo + 2} Z" fill="url(#${p}rosa)"/>
        <path d="M66 ${techo + 2} C78 ${techo - 8} 88 ${techo - 2} 85 ${techo + 6} C83 ${techo + 12} 74 ${techo + 9} 66 ${techo + 2} Z" fill="url(#${p}rosa)"/>
        <path d="M62 ${techo + 5} L56 ${techo + 16} L62 ${techo + 15} L64 ${techo + 19} L67 ${techo + 7} Z" fill="#e75480"/>
        <path d="M70 ${techo + 5} L76 ${techo + 16} L70 ${techo + 15} L68 ${techo + 19} L65 ${techo + 7} Z" fill="#ff8fab"/>
        <circle cx="66" cy="${techo + 2}" r="5.4" fill="url(#${p}rosa)" stroke="#d6336c" stroke-width="1"/>
        ${brillo(`M52 ${techo - 1} Q58 ${techo - 4} 63 ${techo}`, 1.8, .6)}
        <circle cx="64.2" cy="${techo}" r="1.5" fill="#ffffff" opacity=".85"/>`; break;
      case "audifonos": {
        const izq = 50 - mitad - 2, der = 50 + mitad + 2;
        cuerpo = sombra(50, techo + 4, mitad, 4, .13) +
          `<path d="M${izq + 4} ${ojoY + 2} C${izq + 2} ${techo - 6} 38 ${techo - 11} 50 ${techo - 11} C62 ${techo - 11} ${der - 2} ${techo - 6} ${der - 4} ${ojoY + 2}" fill="none" stroke="#26313d" stroke-width="6.5" stroke-linecap="round"/>
          <path d="M${izq + 4} ${ojoY} C${izq + 3} ${techo - 4} 39 ${techo - 9} 50 ${techo - 9} C61 ${techo - 9} ${der - 3} ${techo - 4} ${der - 4} ${ojoY}" fill="none" stroke="#ffffff" stroke-width="1.7" opacity=".35" stroke-linecap="round"/>
          <rect x="${izq - 5}" y="${ojoY - 4}" width="15" height="25" rx="7.5" fill="${ropa}"/>
          <rect x="${der - 10}" y="${ojoY - 4}" width="15" height="25" rx="7.5" fill="${ropa}"/>
          <rect x="${izq - 1.5}" y="${ojoY}" width="8" height="17" rx="4" fill="#1f2937"/>
          <rect x="${der - 6.5}" y="${ojoY}" width="8" height="17" rx="4" fill="#1f2937"/>
          <circle cx="${izq + 2.5}" cy="${ojoY + 8.5}" r="3.2" fill="url(#${p}oro)"/>
          <circle cx="${der - 2.5}" cy="${ojoY + 8.5}" r="3.2" fill="url(#${p}oro)"/>
          ${brillo(`M${izq - 2} ${ojoY} Q${izq - 3} ${ojoY + 8} ${izq - 1} ${ojoY + 15}`, 1.8, .55)}
          ${brillo(`M${der + 2} ${ojoY} Q${der + 3} ${ojoY + 8} ${der + 1} ${ojoY + 15}`, 1.8, .55)}`;
        break;
      }
      case "lentes": case "lentescorazon": {
        const corazon = id === "lentescorazon";
        const lente = (cx) => corazon
          ? `<path d="M${cx} ${ojoY + 9} C${cx - 12} ${ojoY - 1} ${cx - 8} ${ojoY - 11} ${cx} ${ojoY - 5} C${cx + 8} ${ojoY - 11} ${cx + 12} ${ojoY - 1} ${cx} ${ojoY + 9} Z" fill="url(#${p}rosa)" stroke="#c2185b" stroke-width="1.4"/>` +
            brillo(`M${cx - 6} ${ojoY - 5} Q${cx - 3} ${ojoY - 8} ${cx} ${ojoY - 6}`, 1.8, .75)
          : `<rect x="${cx - 10}" y="${ojoY - 7.5}" width="20" height="15" rx="7.5" fill="url(#${p}cristal)" stroke="#0b1118" stroke-width="1.6"/>` +
            `<path d="M${cx - 6} ${ojoY + 5} L${cx + 2} ${ojoY - 6} L${cx + 6} ${ojoY - 6} L${cx - 2} ${ojoY + 5} Z" fill="#ffffff" opacity=".28"/>`;
        cuerpo = sombra(50, ojoY + 10, 25, 3.2, .14) +
          `<path d="M${x1 - 10} ${ojoY - 3} L${50 - mitad - 2} ${ojoY - 6} M${x2 + 10} ${ojoY - 3} L${50 + mitad + 2} ${ojoY - 6}" stroke="${corazon ? "#c2185b" : "#101820"}" stroke-width="3" stroke-linecap="round"/>
          ${lente(x1)}${lente(x2)}
          <path d="M${x1 + 10} ${ojoY - 3} Q50 ${ojoY - 7} ${x2 - 10} ${ojoY - 3}" fill="none" stroke="${corazon ? "#c2185b" : "#101820"}" stroke-width="3.2" stroke-linecap="round"/>`;
        break;
      }
      case "bufanda": cuerpo = sombra(50, cuello + 8, 24, 4, .16) +
        `<path d="M27 ${cuello} Q50 ${cuello + 10} 73 ${cuello} L71 ${cuello + 11} Q50 ${cuello + 20} 29 ${cuello + 11} Z" fill="${ropa}"/>
        <path d="M29 ${cuello + 3} Q50 ${cuello + 12} 71 ${cuello + 3}" fill="none" stroke="#000000" stroke-width="1.4" opacity=".18"/>
        <path d="M58 ${cuello + 10} L70 ${cuello + 10} L68 ${cuello + 34} Q62 ${cuello + 37} 57 ${cuello + 33} Z" fill="${ropa}"/>
        <path d="M58 ${cuello + 27} L68.5 ${cuello + 27} M57.6 ${cuello + 31} L68.2 ${cuello + 31}" stroke="#f2c94c" stroke-width="2.2"/>
        ${brillo(`M34 ${cuello + 2} Q44 ${cuello + 7} 54 ${cuello + 7}`, 2.2, .4)}`; break;
      case "collarcorazon": case "cadena": {
        const oro = id === "cadena";
        cuerpo = sombra(50, cuello + 16, 17, 3.4, .14) +
          `<path d="M33 ${cuello} Q50 ${cuello + 19} 67 ${cuello}" fill="none" stroke="${oro ? `url(#${p}oro)` : "#e75480"}" stroke-width="${oro ? 4.6 : 3.2}" stroke-linecap="round" ${oro ? `stroke-dasharray="5.5 2.6"` : ""}/>` +
          (oro
            ? `<circle cx="50" cy="${cuello + 19}" r="7.4" fill="url(#${p}oro)" stroke="#a86e14" stroke-width="1.4"/>
               <text x="50" y="${cuello + 23}" text-anchor="middle" font-size="8.5" font-weight="900" fill="#7c5510">Z</text>
               <circle cx="47.4" cy="${cuello + 16}" r="1.7" fill="#ffffff" opacity=".8"/>`
            : `<path d="M50 ${cuello + 27} C37 ${cuello + 15} 42 ${cuello + 5} 50 ${cuello + 12} C58 ${cuello + 5} 63 ${cuello + 15} 50 ${cuello + 27} Z" fill="url(#${p}rosa)" stroke="#c2185b" stroke-width="1.3"/>` +
              brillo(`M44 ${cuello + 12} Q47 ${cuello + 9} 50 ${cuello + 11}`, 1.8, .75));
        break;
      }
      case "mochila": cuerpo = sombra(80, 96, 15, 3.6, .2) +
        `<path d="M62 58 Q78 48 88 58 L90 88 Q90 96 82 96 L70 96 Q62 96 62 88 Z" fill="${ropa}"/>
        <path d="M62 58 Q78 48 88 58 L88.6 68 Q75 60 62.4 68 Z" fill="#000000" opacity=".18"/>
        <rect x="69" y="72" width="15" height="17" rx="5" fill="url(#${p}oro)"/>
        <path d="M69 78 h15" stroke="#a86e14" stroke-width="1.6"/>
        <path d="M64 60 Q50 72 38 66" fill="none" stroke="${ropa}" stroke-width="6" stroke-linecap="round"/>
        <path d="M64 60 Q50 72 38 66" fill="none" stroke="#ffffff" stroke-width="1.6" opacity=".3" stroke-linecap="round"/>
        ${brillo("M67 62 Q66 76 67 90", 2.2, .4)}`; break;
      case "diadema": cuerpo = sombra(50, techo + 8, 27, 3.6, .13) +
        `<path d="M${50 - mitad + 5} ${techo + 13} Q50 ${techo - 13} ${50 + mitad - 5} ${techo + 13}" fill="none" stroke="#2f9e6e" stroke-width="4.4" stroke-linecap="round"/>` +
        flor(50 - mitad + 9, techo + 8, 6.4, "#ff8fab") +
        flor(38, techo - 3, 7, "#ffd6e0") + flor(50, techo - 7, 7.6, "#ff8fab") +
        flor(62, techo - 3, 7, "#c084fc") +
        flor(50 + mitad - 9, techo + 8, 6.4, "#ffb3c7"); break;
      case "sombrero": cuerpo = sombra(50, techo + 17, 36, 4.6, .18) +
        `<ellipse cx="50" cy="${techo + 14}" rx="39" ry="9.5" fill="#9a6535"/>
        <ellipse cx="50" cy="${techo + 12.4}" rx="39" ry="9.5" fill="#c98d54"/>
        <path d="M31 ${techo + 13} C32 ${techo - 3} 40 ${techo - 8} 50 ${techo - 8} C60 ${techo - 8} 68 ${techo - 3} 69 ${techo + 13} Q50 ${techo + 6} 31 ${techo + 13} Z" fill="#c98d54"/>
        <path d="M40 ${techo - 7} Q50 ${techo - 2} 60 ${techo - 7} Q50 ${techo - 11} 40 ${techo - 7} Z" fill="#a9743f"/>
        <path d="M31.5 ${techo + 8} Q50 ${techo + 2} 68.5 ${techo + 8} L69 ${techo + 13} Q50 ${techo + 6} 31 ${techo + 13} Z" fill="#6d3f1c"/>
        <rect x="45" y="${techo + 4}" width="10" height="6.5" rx="2" fill="url(#${p}oro)"/>
        ${brillo(`M36 ${techo + 2} Q40 ${techo - 5} 47 ${techo - 6}`, 2.4, .45)}`; break;
      case "alas": {
        const ala = (dir) => {
          const x = dir < 0 ? 28 : 72;
          return `<path d="M${x} 56 C${x + dir * 22} 34 ${x + dir * 27} 22 ${x + dir * 24} 14 C${x + dir * 15} 24 ${x + dir * 10} 30 ${x + dir * 6} 36 C${x + dir * 15} 36 ${x + dir * 20} 34 ${x + dir * 23} 30 C${x + dir * 19} 44 ${x + dir * 12} 52 ${x} 60 Z" fill="url(#${p}perla)" stroke="#cbd8ea" stroke-width="1.3"/>
            <path d="M${x} 62 C${x + dir * 18} 50 ${x + dir * 24} 42 ${x + dir * 25} 34 C${x + dir * 16} 42 ${x + dir * 10} 46 ${x + dir * 5} 48 C${x + dir * 13} 50 ${x + dir * 17} 48 ${x + dir * 20} 45 C${x + dir * 17} 56 ${x + dir * 10} 63 ${x} 68 Z" fill="#eef4ff" stroke="#cbd8ea" stroke-width="1.2"/>`;
        };
        cuerpo = sombra(50, 72, 38, 5, .12) + ala(-1) + ala(1); break;
      }
      case "capa": cuerpo = sombra(50, 112, 34, 4.4, .2) +
        `<path d="M30 50 C16 66 12 92 18 113 L38 105 C31 86 31 66 36 54 Z" fill="#c92a3a"/>
        <path d="M70 50 C84 66 88 92 82 113 L62 105 C69 86 69 66 64 54 Z" fill="#a61e2e"/>
        <path d="M30 50 Q50 60 70 50 L66 58 Q50 66 34 58 Z" fill="#e63946"/>
        <circle cx="50" cy="57" r="6" fill="url(#${p}oro)" stroke="#a86e14" stroke-width="1.2"/>
        <path d="M47.5 57 l1.7 1.7 3.3-3.6" fill="none" stroke="#7c5510" stroke-width="1.6" stroke-linecap="round"/>
        ${brillo("M24 66 Q19 88 22 106", 2.2, .35)}`; break;
      case "corona": {
        const izq = 50 - Math.min(21, mitad - 9), der = 50 + Math.min(21, mitad - 9);
        cuerpo = sombra(50, techo + 10, 22, 3.6, .16) +
          `<path d="M${izq} ${techo + 9} L${izq + 3} ${techo - 10} L${50 - 8} ${techo + 1} L50 ${techo - 14} L${50 + 8} ${techo + 1} L${der - 3} ${techo - 10} L${der} ${techo + 9} Q50 ${techo + 14} ${izq} ${techo + 9} Z" fill="url(#${p}oro)" stroke="#a86e14" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M${izq} ${techo + 9} Q50 ${techo + 14} ${der} ${techo + 9} L${der - 1} ${techo + 14} Q50 ${techo + 19} ${izq + 1} ${techo + 14} Z" fill="#d9a441" stroke="#a86e14" stroke-width="1.1"/>
          <circle cx="${izq + 3}" cy="${techo - 11}" r="2.7" fill="url(#${p}oro)"/>
          <circle cx="50" cy="${techo - 15}" r="3.1" fill="url(#${p}oro)"/>
          <circle cx="${der - 3}" cy="${techo - 11}" r="2.7" fill="url(#${p}oro)"/>
          <circle cx="50" cy="${techo + 7}" r="3.6" fill="#1d8a68"/>
          <circle cx="${50 - 12}" cy="${techo + 8}" r="2.7" fill="#e63946"/>
          <circle cx="${50 + 12}" cy="${techo + 8}" r="2.7" fill="#4361ee"/>
          ${brillo(`M${izq + 5} ${techo + 5} L${izq + 7} ${techo - 6}`, 1.8, .7)}`;
        break;
      }
      case "aureola": cuerpo =
        `<ellipse cx="50" cy="${techo - 9}" rx="21" ry="6.5" fill="none" stroke="#f2c94c" stroke-width="7" opacity=".28"/>
        <ellipse cx="50" cy="${techo - 9}" rx="21" ry="6.5" fill="none" stroke="url(#${p}oro)" stroke-width="4.6"/>
        <path d="M32 ${techo - 11} Q42 ${techo - 16} 54 ${techo - 15}" fill="none" stroke="#ffffff" stroke-width="1.8" opacity=".85" stroke-linecap="round"/>`; break;
      case "cetro": cuerpo = sombra(82, 112, 10, 3, .18) +
        `<line x1="73" y1="84" x2="84" y2="46" stroke="#a86e14" stroke-width="5.4" stroke-linecap="round"/>
        <line x1="73" y1="84" x2="84" y2="46" stroke="url(#${p}oro)" stroke-width="3.4" stroke-linecap="round"/>
        <circle cx="73" cy="84" r="4.6" fill="url(#${p}oro)" stroke="#a86e14"/>
        <path d="M85 22 l4.8 9.8 10.4 1.5 -7.6 7.2 1.9 10.3 -9.5-5 -9.5 5 1.9-10.3 -7.6-7.2 10.4-1.5 Z" fill="url(#${p}oro)" stroke="#a86e14" stroke-width="1.5" stroke-linejoin="round"/>
        <circle cx="85" cy="37" r="3.4" fill="#e63946"/>
        ${brillo("M80 29 Q83 25 87 25", 1.8, .8)}`; break;
      case "trofeo": cuerpo = `<g transform="translate(-4 0)">` + sombra(84, 108, 14, 3.4, .22) +
        `<path d="M73 68 h22 v11 q0 13 -11 13 q-11 0 -11 -13 Z" fill="url(#${p}oro)" stroke="#a86e14" stroke-width="1.5"/>
        <path d="M73 71 q-10 -1 -8.5 7 q1.2 6.5 9.5 6.5 M95 71 q10 -1 8.5 7 q-1.2 6.5 -9.5 6.5" fill="none" stroke="#c9922e" stroke-width="3.4"/>
        <rect x="80.5" y="91" width="7" height="8" fill="#c9922e"/>
        <rect x="74" y="99" width="20" height="7" rx="2.4" fill="#6d3f1c"/>
        <rect x="76.5" y="100.6" width="15" height="3.8" rx="1.6" fill="url(#${p}oro)"/>
        <path d="M84 71 l2.1 4.3 4.7.7 -3.4 3.3 .8 4.7 -4.2-2.2 -4.2 2.2 .8-4.7 -3.4-3.3 4.7-.7 Z" fill="#fff3c4"/>
        ${brillo("M77 70 Q76 80 79 87", 2.2, .7)}</g>`; break;
      case "tenisdorados": cuerpo = zapato(38.5) + zapato(61.5); break;
      default: cuerpo = "";
    }
    return defs + cuerpo;
  }
  function normalizar(v) {
    const o = (v && typeof v === "object") ? v : {};
    return { especie: porId(ESPECIES, o.especie, "robotito").id,
             ropa: porId(ROPAS, o.ropa, "azul").id,
             accesorio: porId(ACCESORIOS, o.accesorio, "ninguno").id };
  }
  function cfg() {
    try {
      let c = normalizar(JSON.parse(localStorage.getItem(KEY) || "null") ||
        { especie: "robotito", ropa: "azul", accesorio: "ninguno" });
      if (!localStorage.getItem(DEFAULT_KEY)) {
        c = { especie: "robotito", ropa: c.ropa, accesorio: c.accesorio };
        localStorage.setItem(KEY, JSON.stringify(c));
        localStorage.setItem(DEFAULT_KEY, "1");
      }
      return c;
    } catch (e) { return normalizar({ especie: "robotito", ropa: "azul" }); }
  }
  function guardar(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} }

  /* Figura viva: misma estructura que ZLE (cuerpo + rig de cabeza). */
  function figura(c, estado) {
    const e = porId(ESPECIES, c.especie), ropa = porId(ROPAS, c.ropa);
    const src = "https://zapateria-la-economica.karmeang99.workers.dev/mascotas/" + e.id + "-" + ropa.id + ".webp?v=parada2";
    const acc = c.accesorio;
    return `<span class="masc-fig masc-estado-${estado || "normal"}" role="img" aria-label="Mascota ${e.nombre}">
      <span class="masc-cuerpo3d"><img class="masc-img" src="${src}" alt="" draggable="false" decoding="async">${rigCabeza(e, src)}${caraSvg(e, estado || "normal")}</span>
      ${acc !== "ninguno" ? `<svg class="masc-acc-svg masc-acc-${["mono","gorra","gorradora","audifonos","lentes","lentescorazon","diadema","sombrero","corona","aureola"].includes(acc) ? "cabeza" : acc === "tenisdorados" ? "pies" : "cuerpo"}" viewBox="0 0 100 118" aria-hidden="true">${accesorioSvg(acc, ropa.color, e)}</svg>` : ""}
      <span class="masc-sombra"></span></span>`;
  }

  /* La mascota sabe quién entró: Admin por su sesión y cada cliente por
     el perfil guardado de su cuenta (nombre, o usuario si no hay nombre). */
  function nombreUsuario() {
    const mode=sessionStorage.getItem("krave_identity_mode");
    if (sessionStorage.getItem("krave_admin") && mode!=="user") return "Admin";
    if (mode==="admin" || !localStorage.getItem("krave_user_session")) return "";
    try {
      const u = JSON.parse(localStorage.getItem("krave_user_profile") || "null") || {};
      const bruto = String(u.name || u.username || "").trim().replace(/^@+/, "");
      if (!bruto) return "";
      const nombre = bruto.split(/\s+/)[0];
      return nombre.charAt(0).toUpperCase() + nombre.slice(1);
    } catch (e) { return ""; }
  }
  function saludo() {
    const nombre = nombreUsuario();
    return nombre ? `¡Hola, ${nombre}! 👋 ¿Listo para crecer? 🚀` : "¡Hola! 👋 ¿Listo para crecer? 🚀";
  }
  const FRASES = ["Yo cuido tus redes 🐾",
    "Elige una red y a vender 💪", "¡Hoy crecemos! 🔥", "Tócame para cambiarme ✨"];
  /* El crédito ya no va fijo en el header: lo dice la mascota al entrar,
     se queda varios segundos, desaparece y se repite cada rato todo el día. */
  const CREDITO = "Created by Karmean Gomez";
  const SALUDO_VISIBLE_MS = 4500;
  const CREDITO_VISIBLE_MS = 5500;   /* varios segundos en pantalla */
  const CREDITO_CADA_MS = 45000;     /* se repite cada 45 s tras desaparecer */
  let fraseIdx = 0, hablandoTimer = null, creditoTimer = null, creditoActivo = false;
  let identidadSaludada = "", saludoPendiente = false;

  let estadoMascota = "esfera", estadoTimer = null;
  /* Kravion VIP v173: dentro de VIP la mascota ES Kravion,
     el Supremo, resplandeciente (ojos abiertos, como ya es);
     fuera de VIP, la mascota normal elegida (robotito por defecto). */
  function enVIP() { return sessionStorage.getItem("krave_vip") === "1"; }
  function enigmaHTML() {
    return `<span class="krave-enigma-masc" aria-hidden="true"><span class="enigma-personaje"><img class="enigma-halo" src="/enigma-mascota.webp" alt=""><img class="enigma-figura" src="/enigma-mascota.webp" alt=""><span class="enigma-ojo ojo-izq"><i class="enigma-ojo-brillo"></i><i class="enigma-parpado"></i></span><span class="enigma-ojo ojo-der"><i class="enigma-ojo-brillo"></i><i class="enigma-parpado"></i></span><i class="enigma-medalla-onda"></i><i class="enigma-medalla-brillo"></i></span></span>`;
  }
  function contenidoMascota(c, estadoFigura) {
    if (enVIP()) return enigmaHTML();
    /* Todas las especies tienen su pose esfera/laptop como el gatito,
       con la misma clase krave-pose = mismo movimiento (respira y
       gira suave). Si una pose fallara, cae a la del robotito. */
    if (estadoMascota === "esfera") return `<img class="krave-pose" src="/mascotas-animadas/pose-${c.especie}-esfera.webp" onerror="this.onerror=null;this.src='/mascotas-animadas/pose-robotito-esfera.webp'" alt="" aria-hidden="true"><span class="krave-aura" aria-hidden="true"></span>`;
    if (estadoMascota === "laptop") return `<img class="krave-pose" src="/mascotas-animadas/pose-${c.especie}-laptop.webp" onerror="this.onerror=null;this.src='/mascotas-animadas/pose-robotito-laptop.webp'" alt="" aria-hidden="true">`;
    return figura(c, estadoFigura);
  }
  function pintarEstadoMascota() {
    const cuadro = document.getElementById("kraveMascotaCuadro");
    if (cuadro) cuadro.innerHTML = contenidoMascota(cfg(), "normal");
    const flotante = document.getElementById("kraveMascotaFlotante");
    if (flotante) flotante.innerHTML = contenidoMascota(cfg(), "normal");
    document.body.dataset.mascotaEstado = estadoMascota; if(flotante)flotante.style.display=document.getElementById("view-home")?.classList.contains("active")?"none":"";
  }
  function setEstadoMascota(estado, duracionMs) {
    if (!["idle", "esfera", "laptop"].includes(estado)) return;
    clearTimeout(estadoTimer);
    if (estado === "idle" && duracionMs) { estadoTimer = setTimeout(() => setEstadoMascota("idle"), duracionMs); return; }
    estadoMascota = estado;
    pintarEstadoMascota();
    if (estado !== "idle" && duracionMs) estadoTimer = setTimeout(() => setEstadoMascota("idle"), duracionMs);
  }
  /* Ciclo visible: habla, esfera, laptop */
  
  setInterval(()=>{const f=document.getElementById("kraveMascotaFlotante");if(f)f.style.display=document.getElementById("view-home")?.classList.contains("active")?"none":"";},500);
  setInterval(()=>{const e=["esfera","laptop","idle"];estadoMascota=e[(e.indexOf(estadoMascota)+1)%3];pintarEstadoMascota();if(estadoMascota==="idle")hablar();},45000);
  /* Estados según tarea: esfera analiza/piensa/procesa pedido;
     laptop escribe/trabaja/carga; idle flota y respira. */
  
  
  
  function pintar() {
    const c = cfg();
    /* Perfil arriba: la mascota elegida como avatar, toca para elegir. */
    const perfil = document.getElementById("kraveMascotaPerfil");
    if (perfil) perfil.innerHTML = enVIP() ? enigmaHTML() : figura(c, "normal");
    /* Cuadro del hero: mascota viva donde iba el robot / signo. */
    const cuadro = document.getElementById("kraveMascotaCuadro");
    if (cuadro) cuadro.innerHTML = contenidoMascota(c, "saludando");
    /* Al cambiar de especie, la flotante también cambia de pose al instante. */
    const flotante = document.getElementById("kraveMascotaFlotante");
    if (flotante) flotante.innerHTML = contenidoMascota(c, "normal");
    const nombre = document.getElementById("kraveMascotaNombre");
    if (nombre) nombre.textContent = enVIP() ? "✦ Kravion, el Supremo" : "✦ " + porId(ESPECIES, c.especie).nombre;
    if (cuadro) cuadro.setAttribute("aria-label", enVIP()
      ? "Kravion, el Supremo: toca para que hable, mantén para cambiar tu mascota"
      : "Tu mascota: toca para que hable, mantén para cambiarla");
    if (flotante) flotante.setAttribute("aria-label", enVIP()
      ? "Kravion, el Supremo: toca para que hable"
      : "Tu mascota animada: toca para que hable");
    const perfilTxt = document.querySelector(".krave-masc-perfil-txt");
    if (perfilTxt) perfilTxt.textContent = nombreUsuario() || "Mi cuenta";
    const perfilBtn = document.getElementById("kraveMascotaPerfilBtn");
    if (perfilBtn) {
      perfilBtn.title = enVIP() ? "Kravion, el Supremo" : "Tu mascota";
      perfilBtn.setAttribute("aria-label", enVIP() ? "Kravion, el Supremo: elegir tu mascota" : "Elegir tu mascota");
    }
  }

  function hablar(texto, duracionMs) {
    const cuadro = document.getElementById("kraveMascotaCuadro");
    const globo = document.getElementById("kraveMascotaGlobo");
    if (!cuadro || !globo) return false;
    globo.textContent = texto || (fraseIdx++ % (FRASES.length + 1) === 0
      ? saludo() : FRASES[(fraseIdx - 1) % FRASES.length]);
    globo.classList.add("show");
    pintarEstadoMascota();
    clearTimeout(hablandoTimer);
    hablandoTimer = setTimeout(() => {
      globo.classList.remove("show");
      pintarEstadoMascota();
    }, duracionMs || 3400);
    return true;
  }

  function mascotaVisible() {
    const cuadro = document.getElementById("kraveMascotaCuadro");
    return !!(cuadro && !document.hidden && !document.body.classList.contains("locked") &&
      cuadro.getClientRects().length);
  }
  function programarCredito(delayMs) {
    clearTimeout(creditoTimer);
    creditoTimer = setTimeout(decirCredito, delayMs);
  }
  function decirCredito() {
    if (!creditoActivo) return;
    /* Si está en otra vista, con la app en segundo plano o aún sin entrar,
       espera un poco y lo dice en cuanto la mascota se vea. */
    if (!mascotaVisible()) { programarCredito(8000); return; }
    hablar(CREDITO, CREDITO_VISIBLE_MS);
    programarCredito(CREDITO_VISIBLE_MS + CREDITO_CADA_MS);
  }
  /* Al entrar saluda primero por nombre y después dice el crédito. Si la
     mascota aún no se ve (otra vista / segundo plano), espera y saluda
     en cuanto aparezca, sin perder el nombre de quien entró. */
  function saludarAlEntrar() {
    if (!creditoActivo || !saludoPendiente) return;
    if (!mascotaVisible()) { clearTimeout(creditoTimer); creditoTimer = setTimeout(saludarAlEntrar, 2000); return; }
    saludoPendiente = false;
    identidadSaludada = nombreUsuario();
    hablar(saludo(), SALUDO_VISIBLE_MS);
    programarCredito(SALUDO_VISIBLE_MS + 700);
  }
  let vipPintado = null;
  function vigilarEntrada() {
    const vip = enVIP();
    if (vip !== vipPintado) { vipPintado = vip; pintar(); }
    const dentro = !document.body.classList.contains("locked");
    if (dentro && !creditoActivo) {
      creditoActivo = true;
      saludoPendiente = true;
      clearTimeout(creditoTimer);
      creditoTimer = setTimeout(saludarAlEntrar, 700);
    } else if (dentro && creditoActivo) {
      /* Cambio de cuenta sin salir de la app: saluda al nuevo usuario. */
      const nombre = nombreUsuario();
      if (nombre && nombre !== identidadSaludada && !saludoPendiente) {
        saludoPendiente = true;
        clearTimeout(creditoTimer);
        creditoTimer = setTimeout(saludarAlEntrar, 700);
      }
    } else if (!dentro && creditoActivo) {
      creditoActivo = false;
      saludoPendiente = false;
      identidadSaludada = "";
      clearTimeout(creditoTimer);
      const globo = document.getElementById("kraveMascotaGlobo");
      if (globo) globo.classList.remove("show");
    }
  }

  /* Selector como Zapatería: especie, color de ropa y accesorio. */
  function abrirSelector() {
    cerrarSelector();
    const c = cfg();
    const wrap = document.createElement("div");
    wrap.className = "sheet-backdrop open"; wrap.id = "kraveMascotaSheet";
    wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-modal", "true");
    wrap.innerHTML = `<section class="krave-sheet krave-masc-sheet">
      <div class="sheet-head"><div><h2>Tu mascota</h2>
      <p>Como en Zapatería: elige especie, color y accesorio.</p></div>
      <button class="sheet-close" type="button" aria-label="Cerrar">×</button></div>
      <div class="krave-masc-preview" id="kraveMascPreview">${figura(c, "saludando")}</div>
      <h3 class="krave-masc-h">Especie</h3>
      <div class="krave-masc-grid">${ESPECIES.map(e =>
        `<button type="button" class="krave-masc-op${e.id === c.especie ? " sel" : ""}" data-esp="${e.id}">
           ${figura({ especie: e.id, ropa: c.ropa, accesorio: "ninguno" }, "normal")}
           <span>${e.nombre}</span></button>`).join("")}</div>
      <h3 class="krave-masc-h">Color de ropa</h3>
      <div class="krave-masc-colores">${ROPAS.map(r =>
        `<button type="button" class="krave-masc-color${r.id === c.ropa ? " sel" : ""}" data-ropa="${r.id}"
           style="background:${r.color}" aria-label="${r.nombre}" title="${r.nombre}"></button>`).join("")}</div>
      <h3 class="krave-masc-h">Accesorio</h3>
      <div class="krave-masc-accs">${ACCESORIOS.map(a =>
        `<button type="button" class="krave-masc-acc${a.id === c.accesorio ? " sel" : ""}" data-acc="${a.id}">${a.icono} ${a.nombre}</button>`).join("")}</div>
      <button type="button" class="krave-primary" id="kraveMascListo">Listo ✓</button>
    </section>`;
    document.body.appendChild(wrap);
    document.body.style.overflow = "hidden";
    const refrescar = () => {
      const n = cfg();
      document.getElementById("kraveMascPreview").innerHTML = figura(n, "saludando");
      wrap.querySelectorAll("[data-esp]").forEach(b => b.classList.toggle("sel", b.dataset.esp === n.especie));
      wrap.querySelectorAll("[data-ropa]").forEach(b => b.classList.toggle("sel", b.dataset.ropa === n.ropa));
      wrap.querySelectorAll("[data-acc]").forEach(b => b.classList.toggle("sel", b.dataset.acc === n.accesorio));
      pintar();
    };
    wrap.addEventListener("click", (ev) => {
      if (ev.target === wrap || ev.target.closest(".sheet-close") || ev.target.id === "kraveMascListo") { cerrarSelector(); hablar(); return; }
      const esp = ev.target.closest("[data-esp]"), ropa = ev.target.closest("[data-ropa]"), acc = ev.target.closest("[data-acc]");
      const n = cfg();
      if (esp) n.especie = esp.dataset.esp;
      else if (ropa) n.ropa = ropa.dataset.ropa;
      else if (acc) n.accesorio = acc.dataset.acc;
      else return;
      guardar(n); refrescar();
    });
  }
  function cerrarSelector() {
    const s = document.getElementById("kraveMascotaSheet");
    if (s) s.remove();
    document.body.style.overflow = "";
  }

  function montar() {
    /* Perfil arriba a la derecha, junto a Aa: avatar mascota + Admin. */
    const right = document.querySelector(".right-head");
    if (right && !document.getElementById("kraveMascotaPerfilBtn")) {
      right.insertAdjacentHTML("beforeend",
        `<button type="button" id="kraveMascotaPerfilBtn" class="krave-masc-perfil" aria-label="Elegir tu mascota" title="Tu mascota">
           <span id="kraveMascotaPerfil"></span><span class="krave-masc-perfil-txt">Admin</span></button>`);
      document.getElementById("kraveMascotaPerfilBtn").addEventListener("click", abrirSelector);
    }
    /* Cuadro del hero: reemplaza el robot por la mascota viva. */
    const robot = document.querySelector(".krave-approved-robot");
    if (robot && !document.getElementById("kraveMascotaCuadro")) {
      const cuadro = document.createElement("button");
      cuadro.type = "button"; cuadro.id = "kraveMascotaCuadro";
      cuadro.className = "krave-masc-cuadro";
      cuadro.setAttribute("aria-label", "Tu mascota: toca para que hable, mantén para cambiarla");
      robot.replaceWith(cuadro);
      const tag = document.querySelector(".krave-robot-tag");
      if (tag) tag.id = "kraveMascotaNombre";
      cuadro.insertAdjacentHTML("afterend", `<span class="krave-masc-globo" id="kraveMascotaGlobo"></span>`);
      let pressTimer = null, largo = false;
      cuadro.addEventListener("pointerdown", () => { largo = false;
        pressTimer = setTimeout(() => { largo = true; abrirSelector(); }, 550); });
      cuadro.addEventListener("pointerup", () => clearTimeout(pressTimer));
      cuadro.addEventListener("pointerleave", () => clearTimeout(pressTimer));
      cuadro.addEventListener("click", () => { if (!largo) hablar(); });
    }
    if (!document.getElementById("kraveMascotaFlotante")) {
      const flotante = document.createElement("button");
      flotante.type = "button"; flotante.id = "kraveMascotaFlotante";
      flotante.className = "krave-masc-flotante-video";
      flotante.setAttribute("aria-label", "Tu mascota animada: toca para que hable");
      flotante.innerHTML = figura(cfg(), "normal");
      flotante.addEventListener("click", () => hablar());
      document.body.appendChild(flotante);
    }
    pintar();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", montar);
  else montar();
  /* El hero se monta desde krave-dashboard.js: reintenta un momento. */
  let intentos = 0;
  const iv = setInterval(() => {
    montar();
    if (document.getElementById("kraveMascotaCuadro") || ++intentos > 20) clearInterval(iv);
  }, 300);
  /* Al entrar (se quita "locked" al desbloquear Admin/cliente o con sesión
     directa) la mascota dice el crédito; al cerrar sesión se detiene. */
  new MutationObserver(vigilarEntrada).observe(document.body,
    { attributes: true, attributeFilter: ["class"] });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) vigilarEntrada();
  });
  /* Detecta también el cambio de cuenta (Admin ↔ cliente) sin recargar. */
  setInterval(vigilarEntrada, 1500);
  vigilarEntrada();
  window.kraveMascota = { figura, cfg, abrirSelector, hablar, decirCredito, saludo, nombreUsuario, setEstado: setEstadoMascota, estado: () => estadoMascota, enVIP, enigmaHTML, pintar };
})();
