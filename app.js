// ==================== CONSTANTES ====================
const NOTAS_TECLADO = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"];
const QUALIDADES = [
  { label: "maior", suffix: "" }, { label: "m", suffix: "m" }, { label: "7", suffix: "7" },
  { label: "m7", suffix: "m7" }, { label: "maj7", suffix: "maj7" }, { label: "6", suffix: "6" },
  { label: "9", suffix: "9" }, { label: "add9", suffix: "add9" }, { label: "sus2", suffix: "sus2" },
  { label: "sus4", suffix: "sus4" }, { label: "dim", suffix: "dim" }, { label: "aug", suffix: "aug" },
  { label: "m7b5", suffix: "m7b5" },
];
const SECOES_PADRAO = ["Introdução","Verso","Pré-Refrão","Refrão","Ponte","Solo","Final"];
const CHAVE_RASCUNHO = "mapaCifrasRascunho";

// ==================== ESTADO ====================
const state = {
  page: "inicio",
  musicaId: null,
  oficiais: [],
  comunidade: [],
  carregando: true,
  tema: lerStorage("mapaCifrasTema") || "escuro",
  usuario: null,
  loginErro: "",
  loginCarregando: false,
  busca: "",
  animarEntrada: true,
  pendenteEditar: null,
  viewer: novoViewer(null),
  editor: null,
};

function lerStorage(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function gravarStorage(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function apagarStorage(k) { try { localStorage.removeItem(k); } catch (e) {} }

function novoViewer(id) {
  const bpm = parseInt(lerStorage("mapaCifrasBpm:" + id), 10);
  return { id: id, semitons: 0, useFlats: false, capo: 0, escala: parseFloat(lerStorage("mapaCifrasEscala")) || 1,
    bpm: bpm > 0 ? bpm : 90, metronomo: true, som: true, tocando: false, anim: "" };
}

function editorVazio() {
  return {
    titulo: "", autor: "", categoria: "comunidade", pin: "",
    secoes: [], qualidade: "", baixo: "", raiz: "C", juntar: false, secaoAtivaIdx: 0,
    sel: null, ultimo: null, renomeando: null, modoTexto: false, som: true,
    historico: [], refazer: [],
    erro: "", publicando: false, useFlats: false, editandoId: null,
  };
}

function resetEditor() {
  state.editor = editorVazio();
  const salvo = lerStorage(CHAVE_RASCUNHO);
  if (salvo) {
    try {
      const r = JSON.parse(salvo);
      state.editor.titulo = r.titulo || "";
      state.editor.autor = r.autor || "";
      state.editor.categoria = r.categoria || "comunidade";
      state.editor.secoes = Array.isArray(r.secoes) ? r.secoes : [];
      state.editor.secaoAtivaIdx = Math.max(0, state.editor.secoes.length - 1);
    } catch (e) {}
  }
  if (!state.editor.autor && state.usuario) state.editor.autor = nomeUsuario();
}

function salvarRascunho() {
  const ed = state.editor;
  if (ed.editandoId) return;
  if (!ed.titulo && !ed.secoes.length) { apagarStorage(CHAVE_RASCUNHO); return; }
  gravarStorage(CHAVE_RASCUNHO, JSON.stringify({ titulo: ed.titulo, autor: ed.autor, categoria: ed.categoria, secoes: ed.secoes }));
}

function carregarMusicaNoEditor(musica) {
  resetEditorLimpo();
  const ed = state.editor;
  ed.titulo = musica.title; ed.autor = musica.author; ed.categoria = musica.category;
  ed.secoes = JSON.parse(JSON.stringify(musica.secoes || []));
  ed.editandoId = musica.id;
}
function resetEditorLimpo() { state.editor = editorVazio(); }

function nomeUsuario() {
  const u = state.usuario;
  if (!u) return "";
  return u.user_metadata && u.user_metadata.full_name ? u.user_metadata.full_name : u.email;
}

// ==================== DADOS ====================
function carregarMusicas() {
  state.carregando = true;
  render();
  supabaseClient.from("songs").select("*").order("created_at", { ascending: false }).then(function (res) {
    if (!res.error && res.data) {
      state.oficiais = res.data.filter(function (m) { return m.category === "oficial"; });
      state.comunidade = res.data.filter(function (m) { return m.category === "comunidade"; });
    }
    state.carregando = false;
    if (state.pendenteEditar) {
      const m = encontrarMusicaPorId(state.pendenteEditar);
      state.pendenteEditar = null;
      if (m) carregarMusicaNoEditor(m);
    }
    render();
  });
}

function encontrarMusicaPorId(id) {
  const todas = state.oficiais.concat(state.comunidade);
  for (let i = 0; i < todas.length; i++) if (String(todas[i].id) === String(id)) return todas[i];
  return null;
}

function infoMusica(m) {
  const acordes = [];
  let compassos = 0, tom = "";
  (m.secoes || []).forEach(function (s) {
    compassos += s.compassos.length;
    s.compassos.forEach(function (c) {
      c.forEach(function (t) {
        if (isSimboloToken(t) || !parseChord(t)) return;
        if (!tom) tom = t;
        if (acordes.indexOf(t) === -1) acordes.push(t);
      });
    });
  });
  return { tom: tom, acordes: acordes, compassos: compassos, secoes: (m.secoes || []).length };
}

function classeSecao(titulo) {
  const t = String(titulo || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  if (/intro/.test(t)) return "sec-intro";
  if (/pre/.test(t)) return "sec-pre";
  if (/refr|coro/.test(t)) return "sec-refrao";
  if (/verso|estrofe/.test(t)) return "sec-verso";
  if (/ponte/.test(t)) return "sec-ponte";
  if (/solo|riff/.test(t)) return "sec-solo";
  if (/final|outro|fim/.test(t)) return "sec-final";
  return "sec-outra";
}

// ==================== ROTAS (#/...) ====================
function ir(rota) {
  if (location.hash === rota) aplicarRota(); else location.hash = rota;
}
function aplicarRota() {
  pararTocar();
  const h = location.hash.replace(/^#\/?/, "");
  const partes = h.split("/");
  const nome = partes[0] || "";
  const id = partes[1] ? decodeURIComponent(partes[1]) : null;
  state.loginErro = "";

  if (nome === "oficial" || nome === "comunidade") state.page = nome;
  else if (nome === "entrar") state.page = "login";
  else if (nome === "criar") {
    if (!state.editor || state.editor.editandoId) resetEditor();
    state.page = "criar";
  } else if (nome === "editar" && id) {
    state.page = "criar";
    if (!state.editor || String(state.editor.editandoId) !== String(id)) {
      const m = encontrarMusicaPorId(id);
      if (m) carregarMusicaNoEditor(m);
      else { resetEditorLimpo(); state.pendenteEditar = id; }
    }
  } else if (nome === "musica" && id) {
    state.page = "musica";
    if (String(state.musicaId) !== String(id)) state.viewer = novoViewer(id);
    state.musicaId = id;
  } else state.page = "inicio";

  state.animarEntrada = true;
  render();
  window.scrollTo(0, 0);
}

// ==================== RENDER ====================
function root() { return document.getElementById("root"); }

function render() {
  document.body.className = (state.tema === "claro" ? "tema-claro " : "") + "pagina-" + state.page;
  root().innerHTML = cabecalhoHtml() +
    '<main id="conteudo" class="conteudo' + (state.animarEntrada ? " entrada" : "") + '">' + conteudoHtml() + '</main>' +
    rodapeHtml();
  state.animarEntrada = false;
  if (state.editor) { state.editor.ultimo = null; }
  state.viewer.anim = "";
  if (player.ativo) destacarPasso();
  const ren = document.getElementById("campo-renomear");
  if (ren) { ren.focus(); ren.select(); }
}

function cabecalhoHtml() {
  const itens = [["inicio", "#/", "Início"], ["oficial", "#/oficial", "Oficial"], ["comunidade", "#/comunidade", "Comunidade"]];
  let links = "";
  itens.forEach(function (it) {
    links += '<a class="menu-link' + (state.page === it[0] ? " ativo" : "") + '" href="' + it[1] + '">' + it[2] + '</a>';
  });
  links += '<a class="menu-link menu-criar' + (state.page === "criar" ? " ativo" : "") + '" href="#/criar"><span>＋</span> Criar</a>';

  let usuarioHtml;
  if (state.usuario) {
    const nome = nomeUsuario();
    usuarioHtml = '<div class="usuario"><span class="usuario-avatar">' + escapeHtml(nome.charAt(0).toUpperCase()) + '</span>' +
      '<span class="usuario-nome">' + escapeHtml(nome) + '</span>' +
      '<button class="btn-icone" data-action="sair" title="Sair">⏻</button></div>';
  } else {
    usuarioHtml = '<a class="btn btn-fantasma btn-p" href="#/entrar">Entrar</a>';
  }

  return '<header class="topo"><div class="topo-in">' +
    '<a class="marca" href="#/">' + eqMini() + '<span class="marca-nome">Mapa de Cifras</span></a>' +
    '<nav class="menu">' + links + '</nav>' +
    '<div class="topo-dir">' +
      '<button class="btn-icone" data-action="tema" title="Alternar tema">' + (state.tema === "claro" ? "☾" : "☀") + '</button>' +
      usuarioHtml +
    '</div>' +
  '</div></header>';
}

function eqMini() {
  return '<span class="eq-mini' + (player.ativo ? " ligado" : "") + '"><i></i><i></i><i></i><i></i></span>';
}

function rodapeHtml() {
  return '<footer class="rodape">Feito pra quem toca de ouvido · <span>Mapa de Cifras</span></footer>';
}

function conteudoHtml() {
  if (state.page === "login") return loginHtml();
  if (state.page === "inicio") return inicioHtml();
  if (state.page === "oficial") return paginaListaHtml("Repertório Oficial", "As versões revisadas da banda.", state.oficiais);
  if (state.page === "comunidade") return paginaListaHtml("Comunidade", "Mapas enviados por quem toca junto.", state.comunidade);
  if (state.page === "criar") return editorHtml();
  if (state.page === "musica") {
    if (state.carregando) return carregandoHtml();
    const m = encontrarMusicaPorId(state.musicaId);
    if (!m) return vazioHtml("Música não encontrada", "Talvez ela tenha sido removida.", '<a class="btn" href="#/">Voltar ao início</a>');
    return visualizarMusicaHtml(m);
  }
  return "";
}

function carregandoHtml() {
  let barras = "";
  for (let i = 0; i < 5; i++) barras += '<i style="--d:' + (i * 0.12) + 's"></i>';
  return '<div class="carregando"><div class="eq-grande">' + barras + '</div><p>Afinando os instrumentos…</p></div>';
}
function vazioHtml(titulo, texto, acoes) {
  return '<div class="vazio-bloco revela"><div class="vazio-icone">♪</div><h3>' + titulo + '</h3><p>' + texto + '</p>' + (acoes || "") + '</div>';
}

// ---------- vinil ----------
function discoSVG(classe) {
  let sulcos = "";
  [44, 40, 36, 32, 28].forEach(function (r) { sulcos += '<circle cx="50" cy="50" r="' + r + '" class="disco-sulco" />'; });
  return '<svg class="' + classe + '" viewBox="0 0 100 100" aria-hidden="true">' +
    '<circle cx="50" cy="50" r="48" class="disco-base" />' + sulcos +
    '<path d="M50 4 A46 46 0 0 1 92 32" class="disco-brilho" />' +
    '<circle cx="50" cy="50" r="17" class="disco-rotulo" />' +
    '<circle cx="50" cy="50" r="2.4" class="disco-furo" />' +
  '</svg>';
}

// ---------- INÍCIO ----------
function inicioHtml() {
  let barras = "";
  for (let i = 0; i < 36; i++) {
    const h = 25 + ((i * 37) % 70);
    barras += '<i style="--d:-' + ((i * 0.173) % 1.2).toFixed(2) + 's;--h:' + h + '%"></i>';
  }
  const total = state.oficiais.length + state.comunidade.length;

  return '<section class="hero">' +
      '<div class="hero-texto revela" style="--d:0">' +
        '<p class="hero-kicker">Gustavo Music Show · Nariga</p>' +
        '<h1 class="logo">Mapa de Cifras</h1>' +
        '<p class="hero-sub">Mapeie os acordes enquanto a música toca. Transponha, ouça cada acorde e toque junto com o metrônomo.</p>' +
        '<div class="hero-acoes">' +
          '<a class="btn btn-grande" href="#/criar">＋ Criar um mapa</a>' +
          '<button class="btn btn-fantasma btn-grande" data-action="aleatoria"' + (total ? "" : " disabled") + '>🎲 Música aleatória</button>' +
        '</div>' +
        '<div class="hero-stats">' +
          '<div><b>' + (state.carregando ? "–" : state.oficiais.length) + '</b><span>oficiais</span></div>' +
          '<div><b>' + (state.carregando ? "–" : state.comunidade.length) + '</b><span>da comunidade</span></div>' +
          '<div><b>12</b><span>tons possíveis</span></div>' +
        '</div>' +
      '</div>' +
      '<div class="hero-toca revela" style="--d:2">' +
        '<div class="toca-prato">' + discoSVG("disco-hero") + '</div>' +
        '<div class="toca-braco"></div>' +
        '<div class="toca-notas"><span>♪</span><span>♫</span><span>♩</span><span>♬</span></div>' +
      '</div>' +
      '<div class="equalizador" aria-hidden="true">' + barras + '</div>' +
    '</section>' +
    buscaHtml() +
    '<div id="resultados">' + resultadosInicioHtml() + '</div>';
}

function buscaHtml() {
  return '<div class="busca revela" style="--d:3">' +
    '<span class="busca-icone">⌕</span>' +
    '<input id="campo-busca" class="busca-input" type="search" placeholder="Buscar por música ou autor…" value="' + escapeHtml(state.busca) + '" autocomplete="off" />' +
  '</div>';
}

function filtrar(lista) {
  const q = state.busca.trim().toLowerCase();
  if (!q) return lista;
  return lista.filter(function (m) {
    return (m.title || "").toLowerCase().indexOf(q) !== -1 || (m.author || "").toLowerCase().indexOf(q) !== -1;
  });
}

function resultadosInicioHtml() {
  if (state.carregando) return carregandoHtml();
  if (state.busca.trim()) {
    const r = filtrar(state.oficiais.concat(state.comunidade));
    return prateleiraHtml("Resultados", r.length + " encontrada(s)", r, null);
  }
  return prateleiraHtml("Repertório Oficial", "Revisado pela banda", state.oficiais.slice(0, 6), state.oficiais.length > 6 ? "#/oficial" : null) +
    prateleiraHtml("Comunidade", "Enviado pela galera", state.comunidade.slice(0, 6), state.comunidade.length > 6 ? "#/comunidade" : null);
}

function prateleiraHtml(titulo, sub, musicas, verTudo) {
  return '<section class="prateleira revela" style="--d:4">' +
    '<div class="prateleira-topo"><h2 class="titulo-secao">' + titulo + '</h2><span class="prateleira-sub">' + sub + '</span>' +
      (verTudo ? '<a class="ver-tudo" href="' + verTudo + '">ver tudo →</a>' : '') + '</div>' +
    gradeCardsHtml(musicas) +
  '</section>';
}

function gradeCardsHtml(musicas) {
  if (!musicas.length) return '<p class="vazio">Nenhuma música por aqui ainda.</p>';
  let html = "";
  musicas.forEach(function (m, i) {
    const info = infoMusica(m);
    let chips = "";
    info.acordes.slice(0, 5).forEach(function (a) { chips += '<span class="mini-acorde">' + escapeHtml(a) + '</span>'; });
    html += '<a class="card" href="#/musica/' + encodeURIComponent(m.id) + '" style="--i:' + i + '">' +
      '<div class="card-capa ' + (m.category === "oficial" ? "capa-oficial" : "capa-com") + '">' +
        discoSVG("card-disco") +
        '<div class="card-luva"><span class="card-tom">' + escapeHtml(info.tom || "—") + '</span></div>' +
      '</div>' +
      '<div class="card-corpo">' +
        '<div class="card-titulo">' + escapeHtml(m.title) + '</div>' +
        '<div class="card-autor">' + escapeHtml(m.author) + '</div>' +
        '<div class="card-acordes">' + chips + '</div>' +
        '<div class="card-meta">' + info.secoes + ' seções · ' + info.compassos + ' compassos</div>' +
      '</div>' +
    '</a>';
  });
  return '<div class="grade-cards">' + html + '</div>';
}

function paginaListaHtml(titulo, sub, musicas) {
  return '<div class="pagina-topo revela"><h1 class="titulo-pagina">' + titulo + '</h1><p>' + sub + '</p></div>' +
    buscaHtml() +
    '<div id="resultados">' + (state.carregando ? carregandoHtml() : '<div class="revela" style="--d:4">' + gradeCardsHtml(filtrar(musicas)) + '</div>') + '</div>';
}

// ---------- LOGIN ----------
function loginHtml() {
  return '<div class="login revela">' +
    '<div class="login-disco">' + discoSVG("disco-login") + '</div>' +
    '<h1 class="titulo-pagina">Backstage</h1>' +
    '<p class="login-sub">Entre pra ser dono das suas músicas — só quem criou pode editar.</p>' +
    '<form class="login-form" data-form="login" onsubmit="return false">' +
      '<label class="campo"><span>E-mail</span><input id="login-email" class="input" type="email" placeholder="seu@email.com" autocomplete="email" /></label>' +
      '<label class="campo"><span>Senha</span><input id="login-senha" class="input" type="password" placeholder="mínimo 6 caracteres" autocomplete="current-password" /></label>' +
      (state.loginErro ? '<p class="erro-msg">' + escapeHtml(state.loginErro) + '</p>' : "") +
      '<div class="login-acoes">' +
        '<button class="btn btn-grande" data-action="entrar" ' + (state.loginCarregando ? "disabled" : "") + '>' + (state.loginCarregando ? "Aguarde…" : "Entrar") + '</button>' +
        '<button class="btn btn-fantasma" data-action="cadastrar" ' + (state.loginCarregando ? "disabled" : "") + '>Criar conta nova</button>' +
      '</div>' +
    '</form>' +
  '</div>';
}

// ---------- VISUALIZAR MÚSICA ----------
function visualizarMusicaHtml(musica) {
  const v = state.viewer;
  const deslocVisual = v.semitons - v.capo;
  const info = infoMusica(musica);
  const tomOriginal = info.tom;
  const tomAtual = tomOriginal ? transposeChord(tomOriginal, v.semitons, v.useFlats) : "—";

  const acordesUnicos = [];
  let numCompasso = 0;
  let secoesHtml = "";
  (musica.secoes || []).forEach(function (secao, s) {
    let compassosHtml = "";
    secao.compassos.forEach(function (compasso, c) {
      numCompasso++;
      let toks = "";
      compasso.forEach(function (tok, k) {
        if (isSimboloToken(tok)) {
          toks += '<span class="tk tk-simbolo" data-pos="' + s + '-' + c + '-' + k + '">' + simboloTokenHtml(tok, 22) + '</span>';
          return;
        }
        const mostrado = transposeChord(tok, deslocVisual, v.useFlats);
        const real = transposeChord(tok, v.semitons, v.useFlats);
        if (parseChord(mostrado) && acordesUnicos.indexOf(mostrado) === -1) acordesUnicos.push(mostrado);
        toks += '<button class="tk" data-action="ouvir" data-som="' + escapeHtml(real) + '" data-pos="' + s + '-' + c + '-' + k + '">' + formatarAcordeHtml(mostrado) + '</button>';
      });
      compassosHtml += '<div class="compasso" data-compasso="' + s + '-' + c + '"><span class="compasso-num">' + numCompasso + '</span>' + toks + '</div>';
    });
    secoesHtml += '<section class="bloco-secao ' + classeSecao(secao.titulo) + ' revela" style="--d:' + Math.min(s + 3, 10) + '">' +
      (secao.titulo ? '<div class="secao-tag"><span>' + escapeHtml(secao.titulo) + '</span><small>' + secao.compassos.length + ' comp.</small></div>' : "") +
      '<div class="grade-compassos">' + compassosHtml + '</div>' +
    '</section>';
  });

  let diagramasHtml = "";
  acordesUnicos.forEach(function (c) { diagramasHtml += chordDiagramSVG(c, transposeChord(c, v.capo, v.useFlats)); });

  let opcoesCapo = "";
  for (let i = 0; i <= 9; i++) opcoesCapo += '<option value="' + i + '"' + (v.capo === i ? " selected" : "") + '>' + (i === 0 ? "Sem capo" : "Capo " + i + "ª casa") + '</option>';

  const podeEditar = !musica.user_id || (state.usuario && musica.user_id === state.usuario.id);
  const tomLabel = v.semitons === 0 ? "original" : (v.semitons > 0 ? "+" : "") + v.semitons + " st";

  return '<div class="palco revela">' +
      '<div class="palco-disco">' + discoSVG("disco-palco" + (v.tocando ? " girando" : "")) + '</div>' +
      '<div class="palco-info">' +
        '<a class="voltar" href="#/' + (musica.category === "oficial" ? "oficial" : "comunidade") + '">← ' + (musica.category === "oficial" ? "Repertório Oficial" : "Comunidade") + '</a>' +
        '<h1 class="musica-titulo">' + escapeHtml(musica.title) + '</h1>' +
        '<p class="musica-autor">por ' + escapeHtml(musica.author) + '</p>' +
        '<div class="palco-chips">' +
          '<span class="chip-info ' + (musica.category === "oficial" ? "chip-oficial" : "") + '">' + (musica.category === "oficial" ? "★ Oficial" : "Comunidade") + '</span>' +
          '<span class="chip-info">' + info.secoes + ' seções</span>' +
          '<span class="chip-info">' + info.compassos + ' compassos</span>' +
          '<span class="chip-info">' + acordesUnicos.length + ' acordes</span>' +
        '</div>' +
        '<div class="palco-acoes">' +
          (podeEditar ? '<a class="btn" href="#/editar/' + encodeURIComponent(musica.id) + '">✎ Editar</a>' : '') +
          '<button class="btn btn-fantasma" data-action="compartilhar">🔗 Compartilhar</button>' +
        '</div>' +
      '</div>' +
    '</div>' +

    '<div class="console revela" style="--d:1">' +
      '<div class="console-grupo grupo-play">' +
        '<button class="btn-play' + (v.tocando ? " tocando" : "") + '" data-action="tocar" title="Tocar junto (espaço)">' +
          '<span class="play-icone">' + (v.tocando ? "■" : "▶") + '</span>' +
        '</button>' +
        '<div class="bpm">' +
          '<label for="campo-bpm">BPM <b id="bpm-valor">' + v.bpm + '</b></label>' +
          '<input id="campo-bpm" type="range" min="40" max="220" value="' + v.bpm + '" data-input="bpm" />' +
        '</div>' +
        '<button class="toggle' + (v.metronomo ? " on" : "") + '" data-action="metronomo" title="Metrônomo">𝅘𝅥 Clique</button>' +
        '<button class="toggle' + (v.som ? " on" : "") + '" data-action="som" title="Tocar os acordes">♪ Violão</button>' +
      '</div>' +
      '<div class="console-grupo grupo-tom">' +
        '<span class="console-rotulo">Tom</span>' +
        '<button class="btn-redondo" data-action="transpor" data-delta="-1" title="Descer meio tom (↓)">−</button>' +
        '<div class="tom-visor ' + (v.anim ? "anim-" + v.anim : "") + '"><b>' + escapeHtml(tomAtual) + '</b><small>' + tomLabel + '</small></div>' +
        '<button class="btn-redondo" data-action="transpor" data-delta="1" title="Subir meio tom (↑)">＋</button>' +
        (v.semitons !== 0 ? '<button class="link-btn" data-action="tom-reset">voltar ao original</button>' : '') +
      '</div>' +
      '<div class="console-grupo">' +
        '<select class="select" data-change="capo" title="Capotraste">' + opcoesCapo + '</select>' +
        '<button class="toggle' + (v.useFlats ? " on" : "") + '" data-action="bemois" title="Mostrar com bemóis">♭ Bemóis</button>' +
        '<div class="zoom"><button class="btn-redondo pequeno" data-action="escala" data-delta="-1" title="Diminuir">A−</button>' +
        '<button class="btn-redondo pequeno" data-action="escala" data-delta="1" title="Aumentar">A+</button></div>' +
      '</div>' +
    '</div>' +
    (v.capo ? '<p class="aviso-capo revela">Com capotraste na ' + v.capo + 'ª casa: as formas abaixo soam no tom ' + escapeHtml(tomAtual) + '.</p>' : '') +

    '<button class="fab-play' + (v.tocando ? " tocando" : "") + '" data-action="tocar" aria-label="Tocar / parar">' + (v.tocando ? "■" : "▶") + '</button>' +
    '<div id="contagem" class="contagem"></div>' +
    '<div class="partitura" style="--escala:' + v.escala + '">' + secoesHtml + '</div>' +

    '<section class="mapa-musical revela" style="--d:6">' +
      '<h2 class="titulo-secao">Mapa Musical</h2><p class="prateleira-sub">Toque em um acorde pra ouvir. Atalhos: espaço toca/para · ↑↓ mudam o tom.</p>' +
      '<div class="grade-diagramas">' + (diagramasHtml || '<p class="vazio">Sem acordes.</p>') + '</div>' +
    '</section>';
}

// ---------- EDITOR ----------
function editorHtml() {
  const ed = state.editor;
  if (state.pendenteEditar && state.carregando) return carregandoHtml();

  let chipsHtml = "";
  QUALIDADES.forEach(function (q) {
    chipsHtml += '<button class="chip' + (ed.qualidade === q.suffix ? " ativo" : "") + '" data-action="qualidade" data-suffix="' + q.suffix + '">' + q.label + '</button>';
  });

  let padsHtml = "";
  NOTAS_TECLADO.forEach(function (nota, i) {
    const label = ed.useFlats ? sharpToFlatLabel(nota) : nota;
    const sustenido = nota.indexOf("#") !== -1;
    padsHtml += '<button class="pad' + (sustenido ? " pad-acid" : "") + '" data-action="pad" data-nota="' + nota + '" style="--i:' + i + '">' +
      '<span class="pad-nota">' + label + '</span><span class="pad-tecla">' + (sustenido ? "⇧" + nota.charAt(0) : nota) + '</span></button>';
  });

  let opcoesBaixo = '<option value="">sem baixo</option>';
  NOTAS_TECLADO.forEach(function (n) {
    const l = ed.useFlats ? sharpToFlatLabel(n) : n;
    opcoesBaixo += '<option value="' + l + '"' + (ed.baixo === l ? " selected" : "") + '>/' + l + '</option>';
  });

  let secoesPadraoHtml = "";
  SECOES_PADRAO.forEach(function (nome) {
    secoesPadraoHtml += '<button class="btn-secao ' + classeSecao(nome) + '" data-action="nova-secao" data-nome="' + escapeHtml(nome) + '">＋ ' + nome + '</button>';
  });

  const raizLabel = ed.useFlats ? sharpToFlatLabel(ed.raiz) : ed.raiz;
  const proximo = acordeDoPad(ed.raiz);

  const mesa = '<aside class="mesa revela" style="--d:1">' +
    '<div class="lcd">' +
      '<div class="lcd-topo"><span>PRÓXIMO ACORDE</span><span class="lcd-modo">' + (ed.juntar ? "◉ junto no compasso" : "○ novo compasso") + '</span></div>' +
      '<div class="lcd-acorde">' + formatarAcordeHtml(proximo) + '</div>' +
      '<div class="lcd-baixo"><button class="toggle mini' + (ed.som ? " on" : "") + '" data-action="ed-som">♪ som</button>' +
        '<button class="toggle mini' + (ed.useFlats ? " on" : "") + '" data-action="ed-bemois">♭</button>' +
        '<select class="select mini" data-change="baixo" title="Baixo invertido">' + opcoesBaixo + '</select></div>' +
    '</div>' +
    '<div class="chips">' + chipsHtml + '</div>' +
    '<div class="pads">' + padsHtml + '</div>' +
    '<div class="mesa-linha">' +
      '<button class="btn btn-p' + (ed.juntar ? " btn-ouro" : " btn-fantasma") + '" data-action="juntar" title="Espaço">' + (ed.juntar ? "◉ Próximo junto" : "○ Juntar no compasso") + '</button>' +
      '<button class="btn btn-fantasma btn-p" data-action="simbolo" data-tok="%" title="Repetir compasso">' + percentIconSVG(14) + '</button>' +
      '<button class="btn btn-fantasma btn-p" data-action="simbolo" data-tok="x2">x2</button>' +
      '<button class="btn btn-fantasma btn-p" data-action="simbolo" data-tok="x4">x4</button>' +
    '</div>' +
    '<div class="mesa-linha">' +
      '<button class="btn btn-fantasma btn-p" data-action="desfazer"' + (ed.historico.length ? "" : " disabled") + ' title="Ctrl+Z">↶ Desfazer</button>' +
      '<button class="btn btn-fantasma btn-p" data-action="refazer"' + (ed.refazer.length ? "" : " disabled") + ' title="Ctrl+Y">↷ Refazer</button>' +
      '<span class="mesa-sep"></span>' +
      '<span class="console-rotulo">Tom</span>' +
      '<button class="btn-redondo pequeno" data-action="ed-transpor" data-delta="-1" title="Transpor tudo −½">−</button>' +
      '<button class="btn-redondo pequeno" data-action="ed-transpor" data-delta="1" title="Transpor tudo +½">＋</button>' +
    '</div>' +
    '<details class="atalhos"><summary>⌨ Atalhos de teclado</summary>' +
      '<ul><li><kbd>A</kbd>–<kbd>G</kbd> insere o acorde (<kbd>Shift</kbd> = sustenido)</li>' +
      '<li><kbd>M</kbd> alterna menor · <kbd>7</kbd> alterna sétima</li>' +
      '<li><kbd>Espaço</kbd> próximo acorde no mesmo compasso</li>' +
      '<li><kbd>←</kbd><kbd>→</kbd> navega · <kbd>⌫</kbd> apaga · <kbd>Esc</kbd> solta</li>' +
      '<li><kbd>Ctrl</kbd>+<kbd>Z</kbd> desfaz · <kbd>Ctrl</kbd>+<kbd>Y</kbd> refaz</li></ul>' +
    '</details>' +
  '</aside>';

  const folha = '<div class="folha revela" style="--d:2">' +
    '<div class="folha-topo">' +
      '<h2 class="titulo-secao">Sequência</h2>' +
      '<div class="abas"><button class="aba' + (!ed.modoTexto ? " ativa" : "") + '" data-action="modo-texto" data-v="0">Visual</button>' +
      '<button class="aba' + (ed.modoTexto ? " ativa" : "") + '" data-action="modo-texto" data-v="1">Texto</button></div>' +
    '</div>' +
    (ed.modoTexto ? modoTextoHtml() : secoesEditorHtml()) +
    (!ed.modoTexto ? '<div class="novas-secoes"><div class="novas-secoes-lista">' + secoesPadraoHtml + '</div>' +
      '<div class="linha-input"><input id="campo-nova-secao" class="input" placeholder="Seção personalizada (ex.: Riff, Interlúdio)…" />' +
      '<button class="btn btn-p" data-action="nova-secao-custom">＋ Adicionar</button></div></div>' : '') +
  '</div>';

  return '<div class="pagina-topo revela editor-topo">' +
      '<div><h1 class="titulo-pagina">' + (ed.editandoId ? "Editar música" : "Nova música") + '</h1>' +
      '<p>' + (ed.editandoId ? "As alterações só valem depois de salvar." : "Seu rascunho fica salvo neste navegador enquanto você monta.") + '</p></div>' +
      (ed.editandoId ? '<a class="btn btn-fantasma btn-p" href="#/musica/' + encodeURIComponent(ed.editandoId) + '">← Voltar à música</a>' : '') +
    '</div>' +
    '<div class="meta revela" style="--d:1">' +
      '<label class="campo grande"><span>Título</span><input id="campo-titulo" class="input" placeholder="Nome da música" value="' + escapeHtml(ed.titulo) + '" /></label>' +
      '<label class="campo"><span>Autor / quem mapeou</span><input id="campo-autor" class="input" placeholder="Seu nome" value="' + escapeHtml(ed.autor) + '" /></label>' +
    '</div>' +
    '<div class="estudio">' + mesa + folha + '</div>' +
    '<div class="publicar-barra revela" style="--d:3">' +
      '<div class="segmentado">' +
        '<button class="' + (ed.categoria === "comunidade" ? "ativo" : "") + '" data-action="categoria" data-v="comunidade">Comunidade</button>' +
        '<button class="' + (ed.categoria === "oficial" ? "ativo" : "") + '" data-action="categoria" data-v="oficial">★ Oficial</button>' +
      '</div>' +
      (ed.categoria === "oficial" ? '<input id="campo-pin" class="input pin" type="password" inputmode="numeric" placeholder="PIN" value="' + escapeHtml(ed.pin) + '" />' : "") +
      '<span class="espaco"></span>' +
      (ed.erro ? '<p class="erro-msg">' + escapeHtml(ed.erro) + '</p>' : "") +
      (!ed.editandoId && (ed.secoes.length || ed.titulo) ? '<button class="link-btn" data-action="descartar">descartar rascunho</button>' : '') +
      '<button class="btn btn-grande btn-publicar" data-action="publicar" ' + (ed.publicando ? "disabled" : "") + '>' +
        (ed.publicando ? "Salvando…" : (ed.editandoId ? "💾 Salvar alterações" : "🤘 Publicar música")) + '</button>' +
    '</div>';
}

function secoesEditorHtml() {
  const ed = state.editor;
  if (!ed.secoes.length) {
    return '<div class="folha-vazia"><div class="vazio-icone">♫</div><p>Toque um pad pra começar — a primeira seção é criada sozinha.<br>Ou escolha uma seção abaixo.</p></div>';
  }
  const sel = selValida();
  let html = "";
  ed.secoes.forEach(function (secao, i) {
    const ativa = i === ed.secaoAtivaIdx;
    let compHtml = "";
    const ghostCompasso = '<div class="compasso fantasma"><span class="cursor"></span></div>';
    secao.compassos.forEach(function (compasso, c) {
      let toks = "";
      compasso.forEach(function (tok, k) {
        const pos = i + "-" + c + "-" + k;
        const eSel = sel && sel.s === i && sel.c === c && sel.k === k;
        const conteudo = isSimboloToken(tok) ? simboloTokenHtml(tok, 18) : formatarAcordeHtml(tok);
        toks += '<button class="tk ed-tk' + (eSel ? " sel" : "") + (ed.ultimo === pos ? " pop" : "") + (isSimboloToken(tok) ? " tk-simbolo" : "") +
          '" data-action="selecionar" data-pos="' + pos + '">' + conteudo + '</button>';
        if (ativa && eSel && ed.juntar) toks += '<span class="cursor"></span>';
      });
      if (ativa && !sel && ed.juntar && c === secao.compassos.length - 1) toks += '<span class="cursor"></span>';
      compHtml += '<div class="compasso' + (sel && sel.s === i && sel.c === c ? " compasso-sel" : "") + '">' + toks + '</div>';
      if (ativa && sel && sel.s === i && sel.c === c && !ed.juntar) compHtml += ghostCompasso;
    });
    if (ativa && !sel && (!ed.juntar || !secao.compassos.length)) compHtml += ghostCompasso;

    let titulo;
    if (ed.renomeando === i) {
      titulo = '<input id="campo-renomear" class="input renomear" value="' + escapeHtml(secao.titulo) + '" /><button class="btn-icone" data-action="sec-renomear-ok" data-idx="' + i + '">✓</button>';
    } else {
      titulo = '<button class="secao-tag como-botao" data-action="ativar-secao" data-idx="' + i + '"><span>' + escapeHtml(secao.titulo) + '</span><small>' + secao.compassos.length + '</small></button>';
    }

    html += '<section class="bloco-secao ed-secao ' + classeSecao(secao.titulo) + (ativa ? " ativa" : "") + '" data-action="ativar-secao" data-idx="' + i + '">' +
      '<div class="ed-secao-topo">' + titulo +
        (ativa ? '<span class="tocando-aqui">editando aqui</span>' : '') +
        '<div class="ed-secao-acoes">' +
          '<button class="btn-icone" data-action="sec-renomear" data-idx="' + i + '" title="Renomear">✎</button>' +
          '<button class="btn-icone" data-action="sec-subir" data-idx="' + i + '" title="Subir"' + (i === 0 ? " disabled" : "") + '>↑</button>' +
          '<button class="btn-icone" data-action="sec-descer" data-idx="' + i + '" title="Descer"' + (i === ed.secoes.length - 1 ? " disabled" : "") + '>↓</button>' +
          '<button class="btn-icone" data-action="sec-duplicar" data-idx="' + i + '" title="Duplicar seção">⧉</button>' +
          '<button class="btn-icone perigo" data-action="sec-remover" data-idx="' + i + '" title="Remover seção">✕</button>' +
        '</div>' +
      '</div>' +
      '<div class="grade-compassos">' + compHtml + '</div>' +
      (ativa && sel ? selToolbarHtml(sel) : '') +
    '</section>';
  });
  return html;
}

function selToolbarHtml(sel) {
  const ed = state.editor;
  const tok = ed.secoes[sel.s].compassos[sel.c][sel.k];
  return '<div class="sel-barra">' +
    '<span class="sel-rotulo">Selecionado: <b>' + (isSimboloToken(tok) ? escapeHtml(tok) : formatarAcordeHtml(tok)) + '</b></span>' +
    '<button class="btn-icone" data-action="sel-mover" data-delta="-1" title="Mover para trás">◀</button>' +
    '<button class="btn-icone" data-action="sel-mover" data-delta="1" title="Mover para frente">▶</button>' +
    '<button class="btn-icone" data-action="sel-ouvir" title="Ouvir">♪</button>' +
    '<button class="btn-icone" data-action="sel-trocar" title="Trocar pelo acorde do visor">↻</button>' +
    '<button class="btn-icone" data-action="sel-dup" title="Duplicar">⧉</button>' +
    '<button class="btn-icone perigo" data-action="sel-apagar" title="Apagar (⌫)">✕</button>' +
    '<button class="link-btn" data-action="sel-limpar">soltar (Esc)</button>' +
    '<span class="sel-dica">Novos acordes entram logo depois deste.</span>' +
  '</div>';
}

function modoTextoHtml() {
  const texto = secoesParaTexto(state.editor.secoes);
  return '<div class="modo-texto">' +
    '<p class="prateleira-sub">Cole ou digite: <code>[Seção]</code> numa linha e os compassos separados por <code>|</code>. Ex.: <code>| G D | Em | C D |</code></p>' +
    '<textarea id="texto-cifra" class="input textarea" spellcheck="false" rows="14">' + escapeHtml(texto) + '</textarea>' +
    '<div class="mesa-linha"><button class="btn" data-action="aplicar-texto">Aplicar texto</button>' +
    '<span class="prateleira-sub">Substitui a sequência atual (dá pra desfazer).</span></div>' +
  '</div>';
}

function secoesParaTexto(secoes) {
  return secoes.map(function (s) {
    const linhas = [];
    for (let i = 0; i < s.compassos.length; i += 4) {
      linhas.push("| " + s.compassos.slice(i, i + 4).map(function (c) { return c.join(" "); }).join(" | ") + " |");
    }
    return "[" + s.titulo + "]" + (linhas.length ? "\n" + linhas.join("\n") : "");
  }).join("\n\n");
}

function textoParaSecoes(texto) {
  const secoes = [];
  let atual = null;
  texto.split(/\r?\n/).forEach(function (linhaBruta) {
    const linha = linhaBruta.trim();
    if (!linha) return;
    const cab = linha.match(/^\[(.+)\]$/) || linha.match(/^([^|]+):$/);
    if (cab) { atual = { titulo: cab[1].trim(), compassos: [] }; secoes.push(atual); return; }
    if (!atual) { atual = { titulo: "Seção " + (secoes.length + 1), compassos: [] }; secoes.push(atual); }
    if (linha.indexOf("|") !== -1) {
      linha.split("|").forEach(function (parte) {
        const toks = parte.trim().split(/\s+/).filter(Boolean);
        if (toks.length) atual.compassos.push(toks);
      });
    } else {
      linha.split(/\s+/).filter(Boolean).forEach(function (t) { atual.compassos.push([t]); });
    }
  });
  return secoes;
}

// ==================== LÓGICA DO EDITOR ====================
function acordeDoPad(raiz) {
  const ed = state.editor;
  const r = ed.useFlats ? sharpToFlatLabel(raiz) : raiz;
  return r + ed.qualidade + (ed.baixo ? "/" + ed.baixo : "");
}

function mutar(fn) {
  const ed = state.editor;
  ed.historico.push(JSON.stringify({ secoes: ed.secoes, ativa: ed.secaoAtivaIdx }));
  if (ed.historico.length > 150) ed.historico.shift();
  ed.refazer = [];
  fn();
  salvarRascunho();
}
function desfazer() {
  const ed = state.editor;
  if (!ed.historico.length) return;
  ed.refazer.push(JSON.stringify({ secoes: ed.secoes, ativa: ed.secaoAtivaIdx }));
  const snap = JSON.parse(ed.historico.pop());
  ed.secoes = snap.secoes; ed.secaoAtivaIdx = snap.ativa; ed.sel = null;
  salvarRascunho();
}
function refazer() {
  const ed = state.editor;
  if (!ed.refazer.length) return;
  ed.historico.push(JSON.stringify({ secoes: ed.secoes, ativa: ed.secaoAtivaIdx }));
  const snap = JSON.parse(ed.refazer.pop());
  ed.secoes = snap.secoes; ed.secaoAtivaIdx = snap.ativa; ed.sel = null;
  salvarRascunho();
}

function selValida() {
  const ed = state.editor;
  const s = ed.sel;
  if (!s) return null;
  const sec = ed.secoes[s.s];
  if (!sec || !sec.compassos[s.c] || sec.compassos[s.c][s.k] === undefined) { ed.sel = null; return null; }
  return s;
}

function inserirToken(token) {
  const ed = state.editor;
  mutar(function () {
    if (!ed.secoes.length) { ed.secoes.push({ titulo: "Introdução", compassos: [] }); ed.secaoAtivaIdx = 0; }
    ed.secaoAtivaIdx = Math.min(ed.secaoAtivaIdx, ed.secoes.length - 1);
    const sel = selValida();
    let pos;
    if (sel) {
      const comps = ed.secoes[sel.s].compassos;
      if (ed.juntar) { comps[sel.c].splice(sel.k + 1, 0, token); pos = { s: sel.s, c: sel.c, k: sel.k + 1 }; }
      else { comps.splice(sel.c + 1, 0, [token]); pos = { s: sel.s, c: sel.c + 1, k: 0 }; }
      ed.sel = pos;
    } else {
      const alvo = ed.secoes[ed.secaoAtivaIdx];
      if (ed.juntar && alvo.compassos.length) {
        const ult = alvo.compassos[alvo.compassos.length - 1];
        ult.push(token);
        pos = { s: ed.secaoAtivaIdx, c: alvo.compassos.length - 1, k: ult.length - 1 };
      } else {
        alvo.compassos.push([token]);
        pos = { s: ed.secaoAtivaIdx, c: alvo.compassos.length - 1, k: 0 };
      }
    }
    ed.ultimo = pos.s + "-" + pos.c + "-" + pos.k;
    ed.juntar = false;
  });
}

function apagarSelecionadoOuUltimo() {
  const ed = state.editor;
  const sel = selValida();
  if (sel) {
    mutar(function () {
      const comps = ed.secoes[sel.s].compassos;
      comps[sel.c].splice(sel.k, 1);
      if (!comps[sel.c].length) comps.splice(sel.c, 1);
      // seleciona o anterior, pra apagar em sequência com ⌫
      if (sel.k > 0) ed.sel = { s: sel.s, c: sel.c, k: sel.k - 1 };
      else if (sel.c > 0 && comps[sel.c - 1]) ed.sel = { s: sel.s, c: sel.c - 1, k: comps[sel.c - 1].length - 1 };
      else ed.sel = null;
    });
    return;
  }
  const alvo = ed.secoes[ed.secaoAtivaIdx];
  if (!alvo || !alvo.compassos.length) return;
  mutar(function () {
    const ult = alvo.compassos[alvo.compassos.length - 1];
    ult.pop();
    if (!ult.length) alvo.compassos.pop();
  });
}

function moverSelecionado(delta) {
  const ed = state.editor;
  const sel = selValida();
  if (!sel) return;
  mutar(function () {
    const comps = ed.secoes[sel.s].compassos;
    const tok = comps[sel.c][sel.k];
    const comp = comps[sel.c];
    const alvoK = sel.k + delta;
    if (alvoK >= 0 && alvoK < comp.length) {
      comp[sel.k] = comp[alvoK]; comp[alvoK] = tok;
      ed.sel = { s: sel.s, c: sel.c, k: alvoK };
      return;
    }
    // atravessa a barra de compasso
    const alvoC = sel.c + delta;
    if (alvoC < 0 || alvoC >= comps.length) return;
    comp.splice(sel.k, 1);
    let c2 = alvoC;
    if (!comp.length) { comps.splice(sel.c, 1); if (delta > 0) c2 = alvoC - 1; }
    if (delta < 0) { comps[c2].push(tok); ed.sel = { s: sel.s, c: c2, k: comps[c2].length - 1 }; }
    else { comps[c2].unshift(tok); ed.sel = { s: sel.s, c: c2, k: 0 }; }
  });
}

function navegarSelecao(delta) {
  const ed = state.editor;
  const sec = ed.secoes[ed.secaoAtivaIdx];
  if (!sec) return;
  const lista = [];
  sec.compassos.forEach(function (comp, c) { comp.forEach(function (t, k) { lista.push({ s: ed.secaoAtivaIdx, c: c, k: k }); }); });
  if (!lista.length) return;
  const sel = selValida();
  let idx = -1;
  if (sel && sel.s === ed.secaoAtivaIdx) lista.forEach(function (p, i) { if (p.c === sel.c && p.k === sel.k) idx = i; });
  if (idx === -1) idx = delta < 0 ? lista.length - 1 : 0;
  else idx = Math.max(0, Math.min(lista.length - 1, idx + delta));
  ed.sel = lista[idx];
}

function tocarPad(nota) {
  const ed = state.editor;
  ed.raiz = nota;
  const ac = acordeDoPad(nota);
  if (ed.som) Som.acorde(ac);
  inserirToken(ac);
}

function publicar() {
  const ed = state.editor;
  ed.erro = "";
  if (!ed.titulo.trim() || !ed.autor.trim()) { ed.erro = "Preencha o título e o autor."; render(); return; }
  const temAcorde = ed.secoes.some(function (s) { return s.compassos.length > 0; });
  if (!temAcorde) { ed.erro = "Adicione pelo menos um acorde antes de publicar."; render(); return; }
  if (ed.categoria === "oficial" && ed.pin !== PIN_OFICIAL) { ed.erro = "PIN incorreto para o Repertório Oficial."; render(); return; }

  ed.publicando = true;
  render();
  const secoesLimpa = ed.secoes.filter(function (s) { return s.compassos.length > 0; }).map(function (s) { return { titulo: s.titulo, compassos: s.compassos }; });
  const dados = { title: ed.titulo.trim(), author: ed.autor.trim(), category: ed.categoria, secoes: secoesLimpa };
  if (state.usuario && !ed.editandoId) dados.user_id = state.usuario.id;
  const editando = ed.editandoId;
  const operacao = editando
    ? supabaseClient.from("songs").update(dados).eq("id", editando).select()
    : supabaseClient.from("songs").insert(dados).select();
  operacao.then(function (res) {
    ed.publicando = false;
    if (res.error) { ed.erro = "Erro ao salvar: " + res.error.message; render(); return; }
    const novoId = editando || (res.data && res.data[0] && res.data[0].id);
    if (!editando) apagarStorage(CHAVE_RASCUNHO);
    resetEditorLimpo();
    toast(editando ? "Alterações salvas 🤘" : "Música publicada! 🤘");
    carregarMusicas();
    ir(novoId ? "#/musica/" + encodeURIComponent(novoId) : "#/");
  });
}

// ==================== PLAYER (tocar junto) ====================
const player = { ativo: false, timer: null, passos: [], idx: 0, batida: 0, contagem: 0, global: 0, atual: null };

function construirPassos(musica) {
  const v = state.viewer;
  const passos = [];
  let anterior = null;
  (musica.secoes || []).forEach(function (sec, s) {
    sec.compassos.forEach(function (comp, c) {
      const tocaveis = [];
      comp.forEach(function (tok, k) {
        if (tok === "%") tocaveis.push({ k: k, som: anterior });
        else if (!isSimboloToken(tok)) { const real = transposeChord(tok, v.semitons, v.useFlats); anterior = real; tocaveis.push({ k: k, som: real }); }
      });
      if (!tocaveis.length) return;
      const n = tocaveis.length;
      const base = Math.max(1, Math.floor(4 / n));
      let resto = Math.max(0, 4 - base * n);
      tocaveis.forEach(function (t) {
        const b = base + (resto > 0 ? 1 : 0);
        if (resto > 0) resto--;
        passos.push({ pos: s + "-" + c + "-" + t.k, compasso: s + "-" + c, som: t.som, batidas: b });
      });
    });
  });
  return passos;
}

function iniciarTocar() {
  const m = encontrarMusicaPorId(state.musicaId);
  if (!m) return;
  Som.init();
  player.passos = construirPassos(m);
  if (!player.passos.length) { toast("Essa música ainda não tem acordes."); return; }
  player.ativo = true; player.idx = 0; player.batida = 0; player.contagem = 4; player.global = 0; player.atual = null;
  state.viewer.tocando = true;
  render();
  tique();
}

function pararTocar() {
  if (player.timer) clearTimeout(player.timer);
  player.timer = null;
  const estava = player.ativo;
  player.ativo = false; player.atual = null;
  if (state.viewer) state.viewer.tocando = false;
  document.querySelectorAll(".tk.tocando, .compasso.tocando").forEach(function (el) { el.classList.remove("tocando"); });
  const ct = document.getElementById("contagem");
  if (ct) ct.className = "contagem";
  return estava;
}

function tique() {
  if (!player.ativo) return;
  const v = state.viewer;
  const intervalo = 60000 / v.bpm;

  if (player.contagem > 0) {
    Som.clique(player.contagem === 4);
    mostrarContagem(player.contagem);
    player.contagem--;
    player.timer = setTimeout(tique, intervalo);
    return;
  }
  if (player.contagem === 0) { mostrarContagem(0); player.contagem = -1; }

  const passo = player.passos[player.idx];
  if (!passo) {
    pararTocar(); render(); toast("Fim! 🤘 Bora de novo?");
    return;
  }
  if (player.batida === 0) {
    player.atual = passo;
    destacarPasso();
    if (v.som && passo.som) Som.acorde(passo.som, { paraCima: player.global % 2 === 1 });
  }
  if (v.metronomo) Som.clique(player.global % 4 === 0);
  player.global++;
  player.batida++;
  if (player.batida >= passo.batidas) { player.batida = 0; player.idx++; }
  player.timer = setTimeout(tique, intervalo);
}

function mostrarContagem(n) {
  const el = document.getElementById("contagem");
  if (!el) return;
  if (n <= 0) { el.className = "contagem"; return; }
  el.textContent = n;
  el.className = "contagem";
  void el.offsetWidth;
  el.className = "contagem mostra";
}

function destacarPasso() {
  document.querySelectorAll(".tk.tocando, .compasso.tocando").forEach(function (el) { el.classList.remove("tocando"); });
  const p = player.atual;
  if (!p) return;
  const tk = document.querySelector('.partitura [data-pos="' + p.pos + '"]');
  const comp = document.querySelector('.partitura [data-compasso="' + p.compasso + '"]');
  if (tk) { tk.classList.remove("tocando"); void tk.offsetWidth; tk.classList.add("tocando"); }
  if (comp) {
    comp.classList.add("tocando");
    const r = comp.getBoundingClientRect();
    if (r.top < 140 || r.bottom > window.innerHeight - 80) comp.scrollIntoView({ behavior: "smooth", block: "center" });
  }
}

// ==================== UTILIDADES DE UI ====================
function toast(msg) {
  let box = document.getElementById("toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(function () { t.classList.add("sai"); }, 2400);
  setTimeout(function () { t.remove(); }, 2900);
}

function vibrar(el) {
  if (!el) return;
  el.classList.remove("vibrando"); void el.offsetWidth; el.classList.add("vibrando");
  setTimeout(function () { el.classList.remove("vibrando"); }, 900);
}

function atualizarResultados() {
  const box = document.getElementById("resultados");
  if (!box) return;
  if (state.page === "inicio") box.innerHTML = resultadosInicioHtml();
  else if (state.page === "oficial") box.innerHTML = gradeCardsHtml(filtrar(state.oficiais));
  else if (state.page === "comunidade") box.innerHTML = gradeCardsHtml(filtrar(state.comunidade));
}

// ==================== AUTH ====================
function sair() { supabaseClient.auth.signOut().then(function () { state.usuario = null; toast("Até a próxima!"); render(); }); }
function entrar(email, senha) {
  state.loginErro = ""; state.loginCarregando = true; render();
  supabaseClient.auth.signInWithPassword({ email: email, password: senha }).then(function (res) {
    state.loginCarregando = false;
    if (res.error) { state.loginErro = "Erro ao entrar: " + res.error.message; render(); return; }
    toast("Bem-vindo ao backstage 🤘");
    ir("#/");
  });
}
function criarConta(email, senha) {
  state.loginErro = ""; state.loginCarregando = true; render();
  supabaseClient.auth.signUp({ email: email, password: senha }).then(function (res) {
    state.loginCarregando = false;
    if (res.error) { state.loginErro = "Erro ao criar conta: " + res.error.message; render(); return; }
    if (res.data.session) { ir("#/"); return; }
    state.loginErro = "Conta criada! Confira seu e-mail pra confirmar antes de entrar.";
    render();
  });
}
function iniciarAuth() {
  supabaseClient.auth.getSession().then(function (res) {
    state.usuario = res.data.session ? res.data.session.user : null;
    render();
  });
  supabaseClient.auth.onAuthStateChange(function (event, session) {
    state.usuario = session ? session.user : null;
    if (state.usuario && state.editor && !state.editor.autor) state.editor.autor = nomeUsuario();
    render();
  });
}

// ==================== EVENTOS (delegação) ====================
function acao(nome, el) {
  const ed = state.editor;
  const v = state.viewer;
  const idx = el.dataset.idx !== undefined ? parseInt(el.dataset.idx, 10) : null;

  switch (nome) {
    case "tema":
      state.tema = state.tema === "claro" ? "escuro" : "claro";
      gravarStorage("mapaCifrasTema", state.tema); render(); return;
    case "sair": sair(); return;
    case "entrar":
    case "cadastrar": {
      const email = document.getElementById("login-email").value.trim();
      const senha = document.getElementById("login-senha").value;
      if (!email || !senha) { state.loginErro = "Preencha e-mail e senha."; render(); return; }
      if (nome === "cadastrar" && senha.length < 6) { state.loginErro = "A senha precisa ter pelo menos 6 caracteres."; render(); return; }
      if (nome === "entrar") entrar(email, senha); else criarConta(email, senha);
      return;
    }
    case "aleatoria": {
      const todas = state.oficiais.concat(state.comunidade);
      if (!todas.length) return;
      ir("#/musica/" + encodeURIComponent(todas[Math.floor(Math.random() * todas.length)].id));
      return;
    }

    // ---- visualização ----
    case "ouvir": Som.acorde(el.dataset.som); vibrar(el); return;
    case "tocar": if (player.ativo) { pararTocar(); render(); } else iniciarTocar(); return;
    case "metronomo": v.metronomo = !v.metronomo; el.classList.toggle("on", v.metronomo); return;
    case "som": v.som = !v.som; el.classList.toggle("on", v.som); return;
    case "transpor": transporViewer(parseInt(el.dataset.delta, 10)); return;
    case "tom-reset": v.semitons = 0; reconstruirSeTocando(); render(); return;
    case "bemois": v.useFlats = !v.useFlats; reconstruirSeTocando(); render(); return;
    case "escala":
      v.escala = Math.max(0.7, Math.min(1.8, Math.round((v.escala + 0.15 * parseInt(el.dataset.delta, 10)) * 100) / 100));
      gravarStorage("mapaCifrasEscala", v.escala); render(); return;
    case "compartilhar": {
      const url = location.href;
      if (navigator.share) { navigator.share({ title: document.title, url: url }).catch(function () {}); return; }
      if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { toast("Link copiado!"); }, function () { toast(url); });
      else toast(url);
      return;
    }

    // ---- editor ----
    case "qualidade": ed.qualidade = el.dataset.suffix; render(); return;
    case "pad": tocarPad(el.dataset.nota); render(); return;
    case "juntar": ed.juntar = !ed.juntar; render(); return;
    case "simbolo": inserirToken(el.dataset.tok); render(); return;
    case "desfazer": desfazer(); render(); return;
    case "refazer": refazer(); render(); return;
    case "ed-som": ed.som = !ed.som; render(); return;
    case "ed-bemois": ed.useFlats = !ed.useFlats; ed.baixo = ""; render(); return;
    case "ed-transpor": {
      const d = parseInt(el.dataset.delta, 10);
      mutar(function () {
        ed.secoes.forEach(function (s) { s.compassos = s.compassos.map(function (c) { return c.map(function (t) { return transposeChord(t, d, ed.useFlats); }); }); });
      });
      const prim = ed.secoes.length && ed.secoes[0].compassos.length ? ed.secoes[0].compassos[0][0] : null;
      if (prim && ed.som) Som.acorde(prim);
      toast("Música transposta " + (d > 0 ? "+½ tom" : "−½ tom"));
      render(); return;
    }
    case "nova-secao": mutar(function () { ed.secoes.push({ titulo: el.dataset.nome, compassos: [] }); ed.secaoAtivaIdx = ed.secoes.length - 1; ed.sel = null; ed.juntar = false; }); render(); rolarParaAtiva(); return;
    case "nova-secao-custom": {
      const campo = document.getElementById("campo-nova-secao");
      const nomeSec = campo ? campo.value.trim() : "";
      if (!nomeSec) { if (campo) campo.focus(); return; }
      mutar(function () { ed.secoes.push({ titulo: nomeSec, compassos: [] }); ed.secaoAtivaIdx = ed.secoes.length - 1; ed.sel = null; });
      render(); rolarParaAtiva(); return;
    }
    case "ativar-secao":
      if (ed.secaoAtivaIdx !== idx) { ed.secaoAtivaIdx = idx; ed.sel = null; render(); }
      return;
    case "sec-subir": case "sec-descer": {
      const alvo = idx + (nome === "sec-subir" ? -1 : 1);
      if (alvo < 0 || alvo >= ed.secoes.length) return;
      mutar(function () { const t = ed.secoes[idx]; ed.secoes[idx] = ed.secoes[alvo]; ed.secoes[alvo] = t; ed.secaoAtivaIdx = alvo; ed.sel = null; });
      render(); return;
    }
    case "sec-duplicar":
      mutar(function () { ed.secoes.splice(idx + 1, 0, JSON.parse(JSON.stringify(ed.secoes[idx]))); ed.secaoAtivaIdx = idx + 1; ed.sel = null; });
      toast("Seção duplicada"); render(); return;
    case "sec-remover":
      mutar(function () { ed.secoes.splice(idx, 1); ed.secaoAtivaIdx = Math.max(0, Math.min(ed.secaoAtivaIdx, ed.secoes.length - 1)); ed.sel = null; });
      toast("Seção removida — Ctrl+Z desfaz"); render(); return;
    case "sec-renomear": ed.renomeando = idx; render(); return;
    case "sec-renomear-ok": confirmarRenomear(); return;
    case "selecionar": {
      const p = el.dataset.pos.split("-").map(Number);
      const mesma = ed.sel && ed.sel.s === p[0] && ed.sel.c === p[1] && ed.sel.k === p[2];
      ed.secaoAtivaIdx = p[0];
      ed.sel = mesma ? null : { s: p[0], c: p[1], k: p[2] };
      const tok = ed.secoes[p[0]].compassos[p[1]][p[2]];
      if (!mesma && ed.som && !isSimboloToken(tok)) Som.acorde(tok);
      render(); return;
    }
    case "sel-mover": moverSelecionado(parseInt(el.dataset.delta, 10)); render(); return;
    case "sel-ouvir": { const s = selValida(); if (s) Som.acorde(ed.secoes[s.s].compassos[s.c][s.k]); return; }
    case "sel-trocar": {
      const s = selValida(); if (!s) return;
      const novo = acordeDoPad(ed.raiz);
      mutar(function () { ed.secoes[s.s].compassos[s.c][s.k] = novo; ed.ultimo = s.s + "-" + s.c + "-" + s.k; });
      if (ed.som) Som.acorde(novo);
      render(); return;
    }
    case "sel-dup": {
      const s = selValida(); if (!s) return;
      const tok = ed.secoes[s.s].compassos[s.c][s.k];
      ed.juntar = true; inserirToken(tok);
      render(); return;
    }
    case "sel-apagar": apagarSelecionadoOuUltimo(); render(); return;
    case "sel-limpar": ed.sel = null; render(); return;
    case "modo-texto": {
      const quer = el.dataset.v === "1";
      if (quer === ed.modoTexto) return;
      ed.modoTexto = quer; ed.sel = null; render(); return;
    }
    case "aplicar-texto": {
      const ta = document.getElementById("texto-cifra");
      const novas = textoParaSecoes(ta ? ta.value : "");
      mutar(function () { ed.secoes = novas; ed.secaoAtivaIdx = Math.max(0, novas.length - 1); ed.sel = null; });
      ed.modoTexto = false;
      toast(novas.length + " seção(ões) carregada(s)");
      render(); return;
    }
    case "categoria": ed.categoria = el.dataset.v; salvarRascunho(); render(); return;
    case "descartar":
      apagarStorage(CHAVE_RASCUNHO); resetEditorLimpo();
      if (state.usuario) state.editor.autor = nomeUsuario();
      toast("Rascunho descartado"); render(); return;
    case "publicar": publicar(); return;
  }
}

function transporViewer(d) {
  const v = state.viewer;
  v.semitons += d;
  if (v.semitons > 11) v.semitons -= 12;
  if (v.semitons < -11) v.semitons += 12;
  v.anim = d > 0 ? "sobe" : "desce";
  reconstruirSeTocando();
  render();
  const m = encontrarMusicaPorId(state.musicaId);
  const tom = m ? infoMusica(m).tom : null;
  if (tom && !player.ativo && v.som) Som.acorde(transposeChord(tom, v.semitons, v.useFlats), { vol: 0.18 });
}

function reconstruirSeTocando() {
  if (!player.ativo) return;
  const m = encontrarMusicaPorId(state.musicaId);
  if (m) player.passos = construirPassos(m);
}

function confirmarRenomear() {
  const ed = state.editor;
  const campo = document.getElementById("campo-renomear");
  const i = ed.renomeando;
  ed.renomeando = null;
  if (campo && campo.value.trim() && ed.secoes[i] && campo.value.trim() !== ed.secoes[i].titulo) {
    const novo = campo.value.trim();
    mutar(function () { ed.secoes[i].titulo = novo; });
  }
  render();
}

function rolarParaAtiva() {
  const el = document.querySelector(".ed-secao.ativa");
  if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function ligarEventos() {
  const r = root();
  r.addEventListener("click", function (e) {
    const el = e.target.closest("[data-action]");
    if (!el || !r.contains(el) || el.disabled) return;
    if (el.tagName === "BUTTON") e.preventDefault();
    acao(el.dataset.action, el, e);
  });
  r.addEventListener("change", function (e) {
    const el = e.target;
    if (el.dataset.change === "capo") { state.viewer.capo = parseInt(el.value, 10); render(); }
    if (el.dataset.change === "baixo") { state.editor.baixo = el.value; render(); }
  });
  r.addEventListener("input", function (e) {
    const el = e.target;
    const ed = state.editor;
    if (el.id === "campo-busca") { state.busca = el.value; atualizarResultados(); }
    if (el.id === "campo-titulo") { ed.titulo = el.value; salvarRascunho(); }
    if (el.id === "campo-autor") { ed.autor = el.value; salvarRascunho(); }
    if (el.id === "campo-pin") ed.pin = el.value;
    if (el.dataset.input === "bpm") {
      state.viewer.bpm = parseInt(el.value, 10);
      gravarStorage("mapaCifrasBpm:" + state.musicaId, state.viewer.bpm);
      const lbl = document.getElementById("bpm-valor");
      if (lbl) lbl.textContent = state.viewer.bpm;
    }
  });
  r.addEventListener("pointerdown", function (e) {
    const pad = e.target.closest(".pad");
    if (pad) { pad.classList.remove("batida"); void pad.offsetWidth; pad.classList.add("batida"); }
  });

  document.addEventListener("keydown", function (e) {
    const t = e.target;
    const digitando = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    if (digitando) {
      if (e.key === "Enter" && t.id === "campo-nova-secao") { e.preventDefault(); acao("nova-secao-custom", t); }
      if (e.key === "Enter" && t.id === "campo-renomear") { e.preventDefault(); confirmarRenomear(); }
      if (e.key === "Escape" && t.id === "campo-renomear") { state.editor.renomeando = null; render(); }
      if (e.key === "Enter" && (t.id === "login-senha" || t.id === "login-email")) { e.preventDefault(); acao("entrar", t); }
      return;
    }
    if (e.altKey || e.metaKey && !/^[zy]$/i.test(e.key)) return;

    if (state.page === "musica") {
      if (e.key === " ") { e.preventDefault(); acao("tocar", t); }
      else if (e.key === "ArrowUp") { e.preventDefault(); transporViewer(1); }
      else if (e.key === "ArrowDown") { e.preventDefault(); transporViewer(-1); }
      return;
    }
    if (state.page !== "criar" || !state.editor || state.editor.modoTexto) return;
    const ed = state.editor;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) refazer(); else desfazer(); render(); return; }
    if (ctrl && e.key.toLowerCase() === "y") { e.preventDefault(); refazer(); render(); return; }
    if (ctrl) return;

    const letra = e.key.length === 1 ? e.key.toUpperCase() : "";
    if (/^[A-G]$/.test(letra) && e.code && /^Key[A-G]$/.test(e.code)) {
      e.preventDefault();
      let idxN = NOTAS_TECLADO.indexOf(letra);
      if (e.shiftKey) idxN = (idxN + 1) % 12;
      tocarPad(NOTAS_TECLADO[idxN]);
      render();
      const pad = document.querySelector('.pad[data-nota="' + NOTAS_TECLADO[idxN] + '"]');
      if (pad) pad.classList.add("batida");
      return;
    }
    if (letra === "M") { const mm = { "": "m", "m": "", "7": "m7", "m7": "7", "maj7": "m7", "m7b5": "m7" }; ed.qualidade = mm[ed.qualidade] !== undefined ? mm[ed.qualidade] : "m"; render(); return; }
    if (e.key === "7") { const mapa = { "": "7", "7": "", "m": "m7", "m7": "m", "maj7": "", "6": "7", "9": "7" }; ed.qualidade = mapa[ed.qualidade] !== undefined ? mapa[ed.qualidade] : "7"; render(); return; }
    if (e.key === " ") { e.preventDefault(); ed.juntar = !ed.juntar; render(); return; }
    if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); apagarSelecionadoOuUltimo(); render(); return; }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      if (e.shiftKey) moverSelecionado(e.key === "ArrowLeft" ? -1 : 1);
      else navegarSelecao(e.key === "ArrowLeft" ? -1 : 1);
      render(); return;
    }
    if (e.key === "Escape") { ed.sel = null; render(); }
  });

  window.addEventListener("hashchange", aplicarRota);
}

// ==================== INICIALIZAÇÃO ====================
resetEditor();
ligarEventos();
aplicarRota();
carregarMusicas();
iniciarAuth();
