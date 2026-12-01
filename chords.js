// ==================== MOTOR DE ACORDES ====================
const NOTES_SHARP = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const NOTES_FLAT  = ["C","Db","D","Eb","E","F","Gb","G","Ab","A","Bb","B"];

function noteToIndex(letter, accidental) {
  const name = letter + (accidental || "");
  let idx = NOTES_SHARP.indexOf(name);
  if (idx === -1) idx = NOTES_FLAT.indexOf(name);
  return idx;
}
function transposeNoteName(letter, accidental, semitons, useFlats) {
  const idx = noteToIndex(letter, accidental);
  if (idx === -1) return letter + (accidental || "");
  let newIdx = (idx + semitons) % 12;
  if (newIdx < 0) newIdx += 12;
  return (useFlats ? NOTES_FLAT : NOTES_SHARP)[newIdx];
}
const CHORD_REGEX = /^([A-G])(#|b)?((?:maj|min|sus|dim|aug|add)?\d{0,2}(?:m(?!aj))?[\d\w#\+\-]*)(\/([A-G])(#|b)?)?$/;
function parseChord(token) {
  const m = String(token).match(CHORD_REGEX);
  if (!m) return null;
  return { root: m[1], accidental: m[2] || "", suffix: m[3] || "", bassRoot: m[5] || null, bassAccidental: m[6] || "" };
}
function transposeChord(token, semitons, useFlats) {
  const c = parseChord(token);
  if (!c) return token;
  const newRoot = transposeNoteName(c.root, c.accidental, semitons, useFlats);
  let result = newRoot + c.suffix;
  if (c.bassRoot) result += "/" + transposeNoteName(c.bassRoot, c.bassAccidental, semitons, useFlats);
  return result;
}

// ==================== NOTAS REAIS DO ACORDE (para o som) ====================
function intervalosDoSufixo(s) {
  let terca = 4, quinta = 7;
  const ext = [];
  if (/^m(?!aj)/.test(s) || /^min/.test(s)) terca = 3;
  if (/sus2/.test(s)) terca = 2;
  else if (/sus/.test(s)) terca = 5;
  if (/dim/.test(s)) { terca = 3; quinta = 6; }
  if (/aug|\+|#5/.test(s)) quinta = 8;
  if (/b5/.test(s)) quinta = 6;
  if (/maj7|7M|maj9/.test(s)) ext.push(11);
  else if (/dim7/.test(s)) ext.push(9);
  else if (/7|9|11|13/.test(s) && !/add/.test(s)) ext.push(10);
  if (/6/.test(s)) ext.push(9);
  if (/9/.test(s)) ext.push(14);
  return [0, terca, quinta].concat(ext);
}
function chordMidiNotes(token) {
  const c = parseChord(token);
  if (!c) return null;
  const rootIdx = noteToIndex(c.root, c.accidental);
  if (rootIdx === -1) return null;
  const bassIdx = c.bassRoot ? noteToIndex(c.bassRoot, c.bassAccidental) : rootIdx;
  const baixo = 40 + (((bassIdx === -1 ? rootIdx : bassIdx) - 4 + 12) % 12); // E2..D#3
  const base = 48 + rootIdx; // C3..B3
  const ivs = intervalosDoSufixo(c.suffix);
  const notas = [baixo];
  ivs.forEach(function (i) {
    let n = base + i;
    while (n <= baixo) n += 12;
    if (notas.indexOf(n) === -1) notas.push(n);
  });
  if (ivs.length < 4 && notas.indexOf(base + 12) === -1) notas.push(base + 12);
  return notas.sort(function (a, b) { return a - b; });
}

// ==================== FORMAS (diagramas) ====================
const OPEN_SHAPES = {
  "C": { frets: [-1,3,2,0,1,0] }, "Cm": { frets: [-1,3,5,5,4,3], base: 3, barre: true },
  "C#": { frets: [-1,4,6,6,6,4], base: 4, barre: true }, "Db": { frets: [-1,4,6,6,6,4], base: 4, barre: true },
  "C#m": { frets: [-1,4,6,6,5,4], base: 4, barre: true }, "Dbm": { frets: [-1,4,6,6,5,4], base: 4, barre: true },
  "D": { frets: [-1,-1,0,2,3,2] }, "Dm": { frets: [-1,-1,0,2,3,1] },
  "D#": { frets: [-1,6,8,8,8,6], base: 6, barre: true }, "Eb": { frets: [-1,6,8,8,8,6], base: 6, barre: true },
  "D#m": { frets: [-1,6,8,8,7,6], base: 6, barre: true }, "Ebm": { frets: [-1,6,8,8,7,6], base: 6, barre: true },
  "E": { frets: [0,2,2,1,0,0] }, "Em": { frets: [0,2,2,0,0,0] },
  "F": { frets: [1,3,3,2,1,1], barre: true }, "Fm": { frets: [1,3,3,1,1,1], barre: true },
  "F#": { frets: [2,4,4,3,2,2], base: 2, barre: true }, "Gb": { frets: [2,4,4,3,2,2], base: 2, barre: true },
  "F#m": { frets: [2,4,4,2,2,2], base: 2, barre: true }, "Gbm": { frets: [2,4,4,2,2,2], base: 2, barre: true },
  "G": { frets: [3,2,0,0,0,3] }, "Gm": { frets: [3,5,5,3,3,3], base: 3, barre: true },
  "G#": { frets: [4,6,6,5,4,4], base: 4, barre: true }, "Ab": { frets: [4,6,6,5,4,4], base: 4, barre: true },
  "G#m": { frets: [4,6,6,4,4,4], base: 4, barre: true }, "Abm": { frets: [4,6,6,4,4,4], base: 4, barre: true },
  "A": { frets: [-1,0,2,2,2,0] }, "Am": { frets: [-1,0,2,2,1,0] },
  "A#": { frets: [-1,1,3,3,3,1], barre: true }, "Bb": { frets: [-1,1,3,3,3,1], barre: true },
  "A#m": { frets: [-1,1,3,3,2,1], barre: true }, "Bbm": { frets: [-1,1,3,3,2,1], barre: true },
  "B": { frets: [-1,2,4,4,4,2], base: 2, barre: true }, "Bm": { frets: [-1,2,4,4,3,2], base: 2, barre: true },
};
function baseChordKey(token) {
  const c = parseChord(token);
  if (!c) return null;
  const isMinor = /^m(?!aj)/.test(c.suffix);
  return c.root + c.accidental + (isMinor ? "m" : "");
}
function getShape(token) {
  const key = baseChordKey(token);
  return key ? OPEN_SHAPES[key] : null;
}

// Diagrama clicável: toca o acorde e faz as cordas vibrarem.
// `acordeSom` é o acorde na altura real (útil quando há capotraste).
function chordDiagramSVG(chord, acordeSom) {
  const shape = getShape(chord);
  const stringsX = [0,1,2,3,4,5].map(function (i) { return 14 + i * 16; });
  let inner = "";
  [0,1,2,3,4].forEach(function (i) {
    inner += '<line class="dg-traste' + (i === 0 && !(shape && shape.base) ? ' dg-pestana-nut' : '') + '" x1="14" y1="' + (22 + i * 18) + '" x2="94" y2="' + (22 + i * 18) + '" />';
  });
  stringsX.forEach(function (x, i) {
    inner += '<line class="dg-corda" style="--i:' + i + '" x1="' + x + '" y1="22" x2="' + x + '" y2="94" />';
  });
  if (shape) {
    const minFret = shape.base || 1;
    if (shape.barre) inner += '<rect class="dg-pestana" x="10" y="' + (22 + 0.5 * 18 - 5) + '" width="88" height="10" rx="5" />';
    shape.frets.forEach(function (f, i) {
      const x = stringsX[i];
      if (f === -1) { inner += '<text class="dg-x" x="' + x + '" y="15" text-anchor="middle">×</text>'; return; }
      if (f === 0) { inner += '<circle class="dg-solta" cx="' + x + '" cy="12" r="3.6" />'; return; }
      const rel = f - minFret + 1;
      inner += '<circle class="dg-dedo" style="--i:' + i + '" cx="' + x + '" cy="' + (22 + (rel - 0.5) * 18) + '" r="5.6" />';
    });
    if (shape.base) inner += '<text class="dg-casa" x="2" y="35">' + shape.base + '</text>';
  } else {
    inner += '<text class="dg-vazio" x="54" y="60" text-anchor="middle">sem forma</text>';
  }
  return '<button class="diagrama" data-action="ouvir" data-som="' + escapeHtml(acordeSom || chord) + '" title="Ouvir ' + escapeHtml(chord) + '">' +
    '<span class="diagrama-nome">' + formatarAcordeHtml(chord) + '</span>' +
    '<svg width="108" height="104" viewBox="0 0 108 104" aria-hidden="true">' + inner + '</svg>' +
    '<span class="diagrama-dica">▶ ouvir</span>' +
  '</button>';
}

// "Gm7/F" → G + m7 (menor) + /F
function formatarAcordeHtml(token) {
  const c = parseChord(token);
  if (!c) return escapeHtml(token);
  return '<span class="ac-raiz">' + escapeHtml(c.root + c.accidental) + '</span>' +
    (c.suffix ? '<span class="ac-suf">' + escapeHtml(c.suffix) + '</span>' : '') +
    (c.bassRoot ? '<span class="ac-baixo">/' + escapeHtml(c.bassRoot + c.bassAccidental) + '</span>' : '');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function sharpToFlatLabel(nota) {
  const idx = NOTES_SHARP.indexOf(nota);
  return idx === -1 ? nota : NOTES_FLAT[idx];
}

// ==================== SÍMBOLOS (% repetição de acorde, xN repetição de trecho) ====================
function isSimboloToken(token) {
  if (token === "%") return true;
  return /\d/.test(token) && /^[()xX\d\s]+$/.test(token);
}

function percentIconSVG(sizePx) {
  const s = sizePx || 20;
  return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" style="vertical-align:middle" xmlns="http://www.w3.org/2000/svg">' +
    '<circle cx="6.5" cy="6.5" r="3.2" fill="currentColor" />' +
    '<circle cx="17.5" cy="17.5" r="3.2" fill="currentColor" />' +
    '<line x1="19" y1="5" x2="5" y2="19" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />' +
  '</svg>';
}
function simboloTokenHtml(token, sizePx) {
  if (token === "%") return percentIconSVG(sizePx);
  return escapeHtml(token);
}
