/* KChess Calc interface. ES5 only, no dependencies. */
(function () {
  'use strict';

  var K = window.KChess;
  if (!K) return;

  var STORAGE_KEY = 'kchessCalc.v1';
  var DEFAULT_ELO = 1000;
  var FILES = 'abcdefgh';
  var GLYPH = ['', 'P', 'N', 'B', 'R', 'Q', 'K'];
  var LETTER_TYPE = { P: K.PAWN, N: K.KNIGHT, B: K.BISHOP, R: K.ROOK, Q: K.QUEEN, K: K.KING };

  var el = {};
  var storageOk = true;
  var ui = {
    elo: DEFAULT_ELO,
    humanColor: K.WHITE,
    thinking: false,
    token: 0,
    undoStack: [],
    entryStr: '',
    pending: null,
    notice: null
  };
  var game = null;

  /* ---------- Small helpers ---------- */

  function byId(id) { return document.getElementById(id); }

  function isArray(x) {
    return Object.prototype.toString.call(x) === '[object Array]';
  }

  function isInt(x, min, max) {
    return typeof x === 'number' && isFinite(x) && Math.floor(x) === x && x >= min && x <= max;
  }

  function colorName(c) { return c === K.WHITE ? 'WHITE' : 'BLACK'; }

  function levelByElo(elo) {
    for (var i = 0; i < K.LEVELS.length; i++) {
      if (K.LEVELS[i].elo === elo) return K.LEVELS[i];
    }
    return K.LEVELS[2];
  }

  function validElo(elo) {
    for (var i = 0; i < K.LEVELS.length; i++) {
      if (K.LEVELS[i].elo === elo) return true;
    }
    return false;
  }

  function canInputNow() {
    return !game.over && !ui.thinking && game.state.turn === ui.humanColor;
  }

  function eachButton(root, fn) {
    var list = root.getElementsByTagName('button');
    for (var i = 0; i < list.length; i++) fn(list[i]);
  }

  /* ---------- Static controls ---------- */

  function buildStatic() {
    var i, html;

    html = '<table class="grid-table"><tbody><tr>';
    for (i = 0; i < K.LEVELS.length; i++) {
      var lv = K.LEVELS[i];
      html += '<td><button type="button" class="lvl-btn" data-act="level" data-value="' + lv.elo +
        '" aria-pressed="false" title="Level ' + (i + 1) + ': ' + lv.name + ', target Elo ' + lv.elo +
        '"><span class="lvl-n">L' + (i + 1) + '</span><span class="lvl-elo">' + lv.elo + '</span></button></td>';
    }
    html += '</tr></tbody></table>';
    el.levels.innerHTML = html;

    var pieces = [
      ['P', 'PAWN'], ['N', 'KNIGHT'], ['B', 'BISHOP'], ['R', 'ROOK'], ['Q', 'QUEEN'], ['K', 'KING']
    ];
    html = '<table class="grid-table"><tbody><tr>';
    for (i = 0; i < pieces.length; i++) {
      html += '<td><button type="button" class="key-btn piece-btn" data-act="piece" data-value="' + pieces[i][0] +
        '" aria-pressed="false" title="' + pieces[i][1].charAt(0) + pieces[i][1].slice(1).toLowerCase() + ' (' +
        pieces[i][0] + ')"><span class="pk-letter">' + pieces[i][0] + '</span><span class="pk-name">' +
        pieces[i][1] + '</span></button></td>';
    }
    html += '</tr></tbody></table>';
    el.pieceKeys.innerHTML = html;

    html = '<table class="grid-table"><tbody><tr>';
    for (i = 0; i < 8; i++) {
      html += '<td><button type="button" class="key-btn" data-act="file" data-value="' + FILES.charAt(i) +
        '" title="File ' + FILES.charAt(i) + '">' + FILES.charAt(i) + '</button></td>';
    }
    html += '</tr></tbody></table>';
    el.fileKeys.innerHTML = html;

    html = '<table class="grid-table"><tbody><tr>';
    for (i = 1; i <= 8; i++) {
      html += '<td><button type="button" class="key-btn" data-act="rank" data-value="' + i +
        '" title="Rank ' + i + '">' + i + '</button></td>';
    }
    html += '</tr></tbody></table>';
    el.rankKeys.innerHTML = html;
  }

  /* ---------- Game state ---------- */

  function refreshGameStatus() {
    var legal = K.legalMoves(game.state);
    game.status = K.gameStatus(game.state, game.keys, legal);
    game.over = game.status.over;
  }

  function snapshot() {
    var lm = game.lastMove ? { from: game.lastMove.from, to: game.lastMove.to } : null;
    return {
      state: K.cloneState(game.state),
      moves: game.moves.slice(),
      keys: game.keys.slice(),
      lastMove: lm
    };
  }

  function saveGame() {
    if (!storageOk) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 1,
        state: game.state,
        moves: game.moves,
        keys: game.keys,
        lastMove: game.lastMove,
        humanColor: ui.humanColor,
        elo: ui.elo
      }));
    } catch (e) {
      storageOk = false;
    }
  }

  function loadGame() {
    if (!window.localStorage) return false;
    var raw;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      storageOk = false;
      return false;
    }
    if (!raw) return false;

    var d;
    try {
      d = JSON.parse(raw);
    } catch (e2) {
      return false;
    }
    if (!d || d.v !== 1 || !d.state) return false;
    var st = d.state;
    if (!isArray(st.board) || st.board.length !== 128) return false;
    var i;
    for (i = 0; i < 128; i++) {
      if (!isInt(st.board[i], 0, 14)) return false;
    }
    if (st.turn !== K.WHITE && st.turn !== K.BLACK) return false;
    if (!isInt(st.castling, 0, 15) || !isInt(st.ep, -1, 127)) return false;
    if (!isInt(st.half, 0, 10000000) || !isInt(st.full, 1, 10000000)) return false;
    if (!isInt(st.wk, 0, 127) || !isInt(st.bk, 0, 127)) return false;
    if (st.board[st.wk] !== K.KING || st.board[st.bk] !== (K.KING | K.BLACK)) return false;
    if (!validElo(d.elo)) return false;
    if (d.humanColor !== K.WHITE && d.humanColor !== K.BLACK) return false;

    var moves = [];
    if (isArray(d.moves)) {
      for (i = 0; i < d.moves.length && i < 1200; i++) {
        var mv = d.moves[i];
        if (mv && typeof mv.san === 'string' && mv.san.length <= 12 &&
            isInt(mv.from, 0, 127) && isInt(mv.to, 0, 127)) {
          moves.push({ san: mv.san, bot: !!mv.bot, from: mv.from, to: mv.to });
        }
      }
    }

    var key = K.positionKey(st);
    var keys = [key];
    if (isArray(d.keys) && d.keys.length && d.keys.length < 3000) {
      var clean = true;
      for (i = 0; i < d.keys.length; i++) {
        if (typeof d.keys[i] !== 'string') { clean = false; break; }
      }
      if (clean && d.keys[d.keys.length - 1] === key) keys = d.keys.slice();
    }

    var lastMove = null;
    if (d.lastMove && isInt(d.lastMove.from, 0, 127) && isInt(d.lastMove.to, 0, 127)) {
      lastMove = { from: d.lastMove.from, to: d.lastMove.to };
    }

    game = { state: st, moves: moves, keys: keys, lastMove: lastMove, status: null, over: false };
    ui.humanColor = d.humanColor;
    ui.elo = d.elo;
    ui.undoStack = [];
    ui.entryStr = '';
    ui.pending = null;
    ui.notice = null;
    ui.thinking = false;
    refreshGameStatus();
    return true;
  }

  function newGame(humanColor, elo) {
    ui.token++;
    ui.humanColor = humanColor === K.BLACK ? K.BLACK : K.WHITE;
    if (validElo(elo)) ui.elo = elo;
    ui.thinking = false;
    ui.undoStack = [];
    ui.entryStr = '';
    ui.pending = null;
    ui.notice = null;

    var st = K.initialState();
    game = {
      state: st,
      moves: [],
      keys: [K.positionKey(st)],
      lastMove: null,
      status: null,
      over: false
    };
    refreshGameStatus();
    saveGame();

    if (!game.over && game.state.turn !== ui.humanColor) {
      beginBotTurn();
    } else {
      render();
    }
  }

  function keysAtLeastTwice(keys) {
    var counts = {}, out = [], i, k;
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      counts[k] = (counts[k] || 0) + 1;
    }
    for (i = 0; i < keys.length; i++) {
      k = keys[i];
      if (counts[k] >= 2 && out.indexOf(k) < 0) out.push(k);
    }
    return out;
  }

  function beginBotTurn() {
    if (game.over || game.state.turn === ui.humanColor) {
      ui.thinking = false;
      render();
      return;
    }
    ui.thinking = true;
    ui.token++;
    var token = ui.token;
    render();
    window.setTimeout(function () { runBot(token); }, 150);
  }

  function runBot(token) {
    if (token !== ui.token) return;
    if (game.over || game.state.turn === ui.humanColor) {
      ui.thinking = false;
      render();
      return;
    }

    var move = null;
    try {
      move = K.chooseMove(game.state, ui.elo, { repetitionKeys: keysAtLeastTwice(game.keys) });
    } catch (err) {
      move = null;
    }
    if (token !== ui.token) return;
    ui.thinking = false;

    if (!move) {
      /* Safety net if the search failed for any reason. */
      var legal = K.legalMoves(game.state);
      if (legal.length) move = legal[Math.floor(Math.random() * legal.length) % legal.length];
    }
    if (!move) {
      refreshGameStatus();
      saveGame();
      render();
      return;
    }

    var san = K.playMove(game.state, move);
    game.moves.push({ san: san, bot: true, from: move.from, to: move.to });
    game.lastMove = { from: move.from, to: move.to };
    game.keys.push(K.positionKey(game.state));
    refreshGameStatus();
    saveGame();
    render();
  }

  function playHumanMove(move) {
    if (!canInputNow()) return;
    ui.undoStack.push(snapshot());
    var san = K.playMove(game.state, move);
    game.moves.push({ san: san, bot: false, from: move.from, to: move.to });
    game.lastMove = { from: move.from, to: move.to };
    game.keys.push(K.positionKey(game.state));
    refreshGameStatus();
    ui.entryStr = '';
    ui.pending = null;
    ui.notice = null;
    saveGame();

    if (game.over) {
      render();
    } else {
      beginBotTurn();
    }
  }

  function undo() {
    if (!ui.undoStack.length) return;
    ui.token++;
    var snap = ui.undoStack.pop();
    ui.thinking = false;
    ui.pending = null;
    ui.entryStr = '';
    ui.notice = { text: 'Move taken back. Play your move again.', error: false };
    game.state = snap.state;
    game.moves = snap.moves;
    game.keys = snap.keys;
    game.lastMove = snap.lastMove;
    refreshGameStatus();
    saveGame();
    render();
  }

  function changeLevel(elo) {
    if (!validElo(elo) || elo === ui.elo) return;
    ui.elo = elo;
    ui.notice = null;
    saveGame();
    render();
  }

  function changeSide(side) {
    if (side !== K.WHITE && side !== K.BLACK) return;
    if (side === ui.humanColor) return;
    newGame(side, ui.elo);
  }

  /* ---------- Input handling ---------- */

  function activePiece() {
    if (ui.pending && ui.pending.parsed) return ui.pending.parsed.piece || 'P';
    var s = ui.entryStr;
    if (s.length && 'NBRQK'.indexOf(s.charAt(0)) >= 0) return s.charAt(0);
    return 'P';
  }

  function pressPiece(piece) {
    if (!canInputNow()) return;
    ui.pending = null;
    ui.notice = null;
    ui.entryStr = piece === 'P' ? '' : piece;
    render();
  }

  function pressFile(fileChar) {
    if (!canInputNow()) return;
    ui.pending = null;
    ui.notice = null;
    var s = ui.entryStr;
    var prefix = (s.length && 'NBRQK'.indexOf(s.charAt(0)) >= 0) ? s.charAt(0) : '';
    ui.entryStr = prefix + fileChar;
    render();
  }

  function suggestionText(types) {
    if (!types || !types.length) return '';
    var names = [], i;
    for (i = 0; i < types.length; i++) names.push(K.PIECE_NAME[types[i]]);
    if (names.length === 1) return ' A ' + names[0] + ' can move there.';
    if (names.length === 2) return ' A ' + names[0] + ' or ' + names[1] + ' can move there.';
    return ' A ' + names.slice(0, names.length - 1).join(', ') + ' or ' + names[names.length - 1] + ' can move there.';
  }

  function submitRaw(raw, prefix) {
    var res = K.resolveInput(game.state, raw);
    if (res.status === 'ok') {
      playHumanMove(res.move);
      return;
    }
    if (res.status === 'ambiguous') {
      var text = K.inputToText(res.parsed);
      ui.entryStr = '';
      ui.notice = null;
      if (res.kind === 'origin') {
        ui.pending = { kind: 'origin', groups: res.groups, candidates: res.candidates, parsed: res.parsed, text: text };
      } else {
        ui.pending = { kind: 'promotion', group: res.group, candidates: res.candidates, parsed: res.parsed, text: text };
      }
      render();
      return;
    }

    var text = 'No legal move: ' + raw + '.';
    if (res.reason === 'castle') {
      text = 'Castling is not legal right now.';
    } else {
      if (res.reason === 'check') text += ' Your king would be in check.';
      text += suggestionText(res.suggestions);
    }
    ui.entryStr = prefix || '';
    ui.notice = { text: text, error: true };
    render();
  }

  function pressRank(rankChar) {
    if (!canInputNow()) return;
    ui.pending = null;
    ui.notice = null;
    var s = ui.entryStr;
    if (!s) {
      ui.notice = { text: 'Pick a file first (a–h), then a rank.', error: true };
      render();
      return;
    }
    var last = s.charAt(s.length - 1);
    if (!(last >= 'a' && last <= 'h')) {
      ui.notice = { text: 'Pick a file first (a–h), then a rank.', error: true };
      render();
      return;
    }
    submitRaw(s + rankChar, s);
  }

  function pressDel() {
    if (!canInputNow()) return;
    ui.notice = null;
    if (ui.pending) {
      ui.pending = null;
      ui.entryStr = '';
    } else if (ui.entryStr) {
      ui.entryStr = ui.entryStr.slice(0, ui.entryStr.length - 1);
    }
    render();
  }

  function pressClear() {
    if (!canInputNow()) return;
    ui.pending = null;
    ui.entryStr = '';
    ui.notice = null;
    render();
  }

  function pressOrigin(index) {
    if (!canInputNow() || !ui.pending || ui.pending.kind !== 'origin') return;
    var g = ui.pending.groups[index];
    if (!g) return;
    ui.notice = null;
    if (g.moves.length === 1) {
      playHumanMove(g.moves[0]);
      return;
    }
    var parsed = ui.pending.parsed;
    ui.pending = {
      kind: 'promotion',
      group: g,
      candidates: g.moves,
      parsed: parsed,
      text: K.inputToText(parsed)
    };
    render();
  }

  function pressPromo(letter) {
    if (!canInputNow() || !ui.pending || ui.pending.kind !== 'promotion') return;
    var type = LETTER_TYPE[letter];
    if (!type) return;
    var list = ui.pending.candidates;
    for (var i = 0; i < list.length; i++) {
      if (list[i].promo && (list[i].promo & 7) === type) {
        playHumanMove(list[i]);
        return;
      }
    }
  }

  /* ---------- Rendering ---------- */

  function movesLabel(n) {
    return n === 1 ? '1 MOVE' : n + ' MOVES';
  }

  function renderStatus() {
    var st = game.status;
    var info;
    if (st.over) {
      var fullMoves = Math.ceil(game.moves.length / 2);
      if (st.type === 'checkmate') {
        var won = st.winner === ui.humanColor;
        info = {
          left: 'CHECKMATE · ' + (won ? 'YOU WIN' : 'BOT WINS'),
          right: colorName(st.winner) + ' MATES · ' + movesLabel(fullMoves)
        };
      } else {
        var names = {
          stalemate: 'DRAW · STALEMATE',
          material: 'DRAW · MATERIAL',
          fifty: 'DRAW · 50-MOVE RULE',
          repetition: 'DRAW · REPETITION'
        };
        info = {
          left: names[st.type] || 'DRAW',
          right: 'GAME OVER · ' + movesLabel(fullMoves)
        };
      }
    } else if (ui.thinking) {
      var lv = levelByElo(ui.elo);
      var timing = lv.weak ? 'QUICK' : 'UP TO ' + Math.max(1, Math.ceil(lv.timeMs / 1000)) + 'S';
      info = { left: 'BOT THINKS...', right: 'ELO ' + ui.elo + ' · ' + timing };
    } else if (game.state.turn === ui.humanColor) {
      info = {
        left: (st.check ? 'CHECK · ' : '') + 'YOUR MOVE',
        right: colorName(game.state.turn) + ' · ELO ' + ui.elo
      };
    } else {
      info = { left: 'BOT TO MOVE', right: colorName(game.state.turn) + ' · ELO ' + ui.elo };
    }
    el.statusText.textContent = info.left;
    el.statusMeta.textContent = info.right;
  }

  function renderBoard() {
    var st = game.state;
    var humanBlack = ui.humanColor === K.BLACK;
    var displayRanks = humanBlack ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
    var displayFiles = humanBlack ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
    var last = game.lastMove;
    var checkSq = (game.status && game.status.check) ? (st.turn === K.WHITE ? st.wk : st.bk) : -1;
    var html = '<table class="board-table" aria-hidden="true"><tbody>';
    var ri, fi, f, r, sq, p, type, cls, ch;

    for (ri = 0; ri < 8; ri++) {
      r = displayRanks[ri];
      html += '<tr><th class="coord rank">' + (r + 1) + '</th>';
      for (fi = 0; fi < 8; fi++) {
        f = displayFiles[fi];
        sq = (r << 4) | f;
        p = st.board[sq];
        cls = 'sq ' + (((f + r) & 1) === 0 ? 'dark' : 'light');
        ch = '';
        if (p) {
          type = p & 7;
          cls += (p & 8) === 0 ? ' pw' : ' pb';
          ch = GLYPH[type];
          if ((p & 8) !== 0) ch = ch.toLowerCase();
        }
        if (last && (sq === last.from || sq === last.to)) cls += ' last';
        if (sq === checkSq) cls += ' check';
        html += '<td class="' + cls + '">' + ch + '</td>';
      }
      html += '</tr>';
    }
    html += '<tr><th class="coord corner"></th>';
    for (fi = 0; fi < 8; fi++) {
      f = displayFiles[fi];
      html += '<th class="coord file">' + FILES.charAt(f) + '</th>';
    }
    html += '</tr></tbody></table>';
    el.board.innerHTML = html;

    var label = 'Chess board. ' + colorName(st.turn) + ' to move.';
    if (last) label += ' Last move from ' + K.squareName(last.from) + ' to ' + K.squareName(last.to) + '.';
    if (checkSq >= 0) label += ' ' + colorName(st.turn) + ' is in check.';
    el.board.setAttribute('aria-label', label);
  }

  function renderOutput() {
    var san = null;
    for (var i = game.moves.length - 1; i >= 0; i--) {
      if (game.moves[i].bot) { san = game.moves[i].san; break; }
    }
    el.botOutput.textContent = san || '—';
    el.botOutput.className = 'bot-output' + (san ? '' : ' empty');
  }

  function renderLog() {
    var moves = game.moves, html = '', i;
    if (!moves.length) {
      el.moveLog.innerHTML = '<div class="log-empty">Moves will appear here. Bold moves are from the bot.</div>';
      return;
    }
    for (i = 0; i < moves.length; i += 2) {
      var w = moves[i];
      var b = moves[i + 1];
      html += '<div class="log-row"><span class="log-num">' + (i / 2 + 1) + '.</span>' +
        '<span class="log-cell w' + (w.bot ? ' bot' : '') + '" title="' + (w.bot ? 'Bot' : 'You') + '">' + w.san + '</span>' +
        '<span class="log-cell b' + (b ? (b.bot ? ' bot' : '') : '') + '"' + (b ? ' title="' + (b.bot ? 'Bot' : 'You') + '"' : '') + '>' +
        (b ? b.san : '') + '</span></div>';
    }
    el.moveLog.innerHTML = html;
    el.moveLog.scrollTop = el.moveLog.scrollHeight;
  }

  function hintForEntry() {
    var s = ui.entryStr;
    if (!s) return 'Piece + square. No x or + needed.';
    if (s.length === 1) {
      var c = s.charAt(0);
      if (c >= 'A' && c <= 'Z') return 'Now pick a file (a–h), then a rank.';
      return 'Now pick a rank (1–8).';
    }
    return 'Now pick a rank (1–8).';
  }

  function currentNotice() {
    if (ui.notice) return ui.notice;
    if (ui.pending) return null;
    if (game.over) return { text: 'Game over. Press NEW GAME to play again.', error: false };
    if (ui.thinking || game.state.turn !== ui.humanColor) {
      return { text: 'Bot is thinking. Please wait.', error: false };
    }
    return { text: hintForEntry(), error: false };
  }

  function renderEntry() {
    var can = canInputNow();
    var locked = !can || !!ui.pending;
    el.entryText.textContent = ui.pending ? ui.pending.text : (can ? ui.entryStr : '');
    el.entryDisplay.className = 'entry-display' + (locked ? ' locked' : '');
    if (!locked) {
      el.entryPiece.textContent = K.PIECE_NAME[LETTER_TYPE[activePiece()]].toUpperCase();
    } else if (ui.pending) {
      el.entryPiece.textContent = K.PIECE_NAME[LETTER_TYPE[activePiece()]].toUpperCase();
    } else {
      el.entryPiece.textContent = '—';
    }
  }

  function renderCandidates() {
    if (!ui.pending) {
      el.candidates.hidden = true;
      el.candidates.innerHTML = '';
      return;
    }
    var p = ui.pending, html = '', i;
    if (p.kind === 'origin') {
      var type = LETTER_TYPE[p.parsed.piece];
      var name = K.PIECE_NAME[type];
      var dest = FILES.charAt(p.parsed.toFile) + (p.parsed.toRank + 1);
      var n = p.groups.length;
      var words = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'];
      var countWord = words[n] || String(n);
      html += '<div class="cand-prompt">' + countWord + ' ' + name + (n === 1 ? '' : 's') +
        ' can move to ' + dest + '. Pick the one you mean:</div>';
      for (i = 0; i < p.groups.length; i++) {
        var g = p.groups[i];
        var fromName = K.squareName(g.from);
        html += '<button type="button" class="cand-btn" data-act="origin" data-value="' + i +
          '" aria-label="' + name + ' from ' + fromName + '"><span class="cand-main">' + fromName +
          '</span><span class="cand-sub">' + name.toUpperCase() + '</span></button>';
      }
    } else if (p.kind === 'promotion') {
      html += '<div class="cand-prompt">Promote the pawn on ' + K.squareName(p.group.from) + ' to:</div>';
      for (i = 0; i < p.candidates.length; i++) {
        var m = p.candidates[i];
        var pt = m.promo & 7;
        var letter = pt === K.QUEEN ? 'Q' : (pt === K.ROOK ? 'R' : (pt === K.BISHOP ? 'B' : 'N'));
        html += '<button type="button" class="cand-btn" data-act="promote" data-value="' + letter +
          '" aria-label="Promote to ' + K.PIECE_NAME[pt] + '"><span class="cand-main">' + letter +
          '</span><span class="cand-sub">' + K.PIECE_NAME[pt].toUpperCase() + '</span></button>';
      }
    }
    el.candidates.innerHTML = html;
    el.candidates.hidden = false;
  }

  function renderMessage() {
    var n = currentNotice();
    if (!n) {
      el.message.textContent = '';
      el.message.className = 'message';
      el.message.style.visibility = 'hidden';
      return;
    }
    el.message.style.visibility = 'visible';
    el.message.textContent = n.text;
    el.message.className = 'message' + (n.error ? ' error' : '');
  }

  function renderControls() {
    var can = canInputNow();
    var piece = activePiece();
    var all = el.app.getElementsByTagName('button');
    var i, b, act, val;
    for (i = 0; i < all.length; i++) {
      b = all[i];
      act = b.getAttribute('data-act');
      val = b.getAttribute('data-value');
      if (act === 'level') {
        var onLevel = parseInt(val, 10) === ui.elo;
        b.className = 'lvl-btn' + (onLevel ? ' on' : '');
        b.setAttribute('aria-pressed', onLevel ? 'true' : 'false');
      } else if (act === 'side') {
        var onSide = parseInt(val, 10) === ui.humanColor;
        b.className = 'seg-btn' + (onSide ? ' on' : '');
        b.setAttribute('aria-pressed', onSide ? 'true' : 'false');
      } else if (act === 'piece') {
        var onPiece = can && val === piece;
        b.className = 'key-btn piece-btn' + (onPiece ? ' on' : '');
        b.setAttribute('aria-pressed', onPiece ? 'true' : 'false');
        b.disabled = !can;
      } else if (act === 'file' || act === 'rank' || act === 'del' || act === 'clear') {
        b.disabled = !can;
      } else if (act === 'undo') {
        b.disabled = ui.undoStack.length === 0;
      }
    }
  }

  function render() {
    renderBoard();
    renderOutput();
    renderLog();
    renderEntry();
    renderCandidates();
    renderMessage();
    renderControls();
    renderStatus();
  }

  /* ---------- Events ---------- */

  function onAppClick(ev) {
    var node = ev.target || ev.srcElement;
    while (node && node !== el.app && (node.tagName || '').toUpperCase() !== 'BUTTON') {
      node = node.parentNode;
    }
    if (!node || node === el.app || node.disabled) return;
    var act = node.getAttribute('data-act');
    var val = node.getAttribute('data-value');
    if (act === 'level') changeLevel(parseInt(val, 10));
    else if (act === 'side') changeSide(parseInt(val, 10));
    else if (act === 'piece') pressPiece(val);
    else if (act === 'file') pressFile(val);
    else if (act === 'rank') pressRank(val);
    else if (act === 'del') pressDel();
    else if (act === 'clear') pressClear();
    else if (act === 'undo') undo();
    else if (act === 'new') newGame(ui.humanColor, ui.elo);
    else if (act === 'origin') pressOrigin(parseInt(val, 10));
    else if (act === 'promote') pressPromo(val);
  }

  function onKeyDown(ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var key = ev.key;
    if (key === 'Backspace') {
      ev.preventDefault();
      if (canInputNow()) pressDel();
      return;
    }
    if (key === 'Escape') {
      ev.preventDefault();
      if (canInputNow()) pressClear();
      return;
    }
    if (typeof key !== 'string' || key.length !== 1) return;
    if (!canInputNow()) return;

    if (ui.pending) {
      if (ui.pending.kind === 'promotion') {
        var up = key.toUpperCase();
        if (up === 'Q' || up === 'R' || up === 'B' || up === 'N') {
          ev.preventDefault();
          pressPromo(up);
          return;
        }
      } else if (ui.pending.kind === 'origin') {
        if (key >= '1' && key <= '9') {
          ev.preventDefault();
          pressOrigin(parseInt(key, 10) - 1);
          return;
        }
      }
    }

    if (key === 'B') {
      ev.preventDefault();
      pressPiece('B');
      return;
    }
    if (key >= 'a' && key <= 'h') {
      ev.preventDefault();
      pressFile(key);
      return;
    }
    if (key >= 'A' && key <= 'H') {
      ev.preventDefault();
      pressFile(key.toLowerCase());
      return;
    }
    if (key >= '1' && key <= '8') {
      ev.preventDefault();
      pressRank(key);
      return;
    }
    var low = key.toLowerCase();
    if (low === 'n') pressPiece('N');
    else if (low === 'q') pressPiece('Q');
    else if (low === 'r') pressPiece('R');
    else if (low === 'k') pressPiece('K');
    else if (low === 'p') pressPiece('P');
    else return;
    ev.preventDefault();
  }

  function registerSW() {
    if (!('serviceWorker' in navigator)) return;
    try {
      var p = navigator.serviceWorker.register('sw.js');
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) { /* offline cache is optional */ }
  }

  function init() {
    el.app = byId('app');
    el.levels = byId('levels');
    el.statusText = byId('statusText');
    el.statusMeta = byId('statusMeta');
    el.board = byId('board');
    el.botOutput = byId('botOutput');
    el.moveLog = byId('moveLog');
    el.entryDisplay = byId('entryDisplay');
    el.entryPiece = byId('entryPiece');
    el.entryText = byId('entryText');
    el.message = byId('message');
    el.candidates = byId('candidates');
    el.pieceKeys = byId('pieceKeys');
    el.fileKeys = byId('fileKeys');
    el.rankKeys = byId('rankKeys');
    el.undoBtn = byId('undoBtn');

    buildStatic();
    el.app.addEventListener('click', onAppClick, false);
    document.addEventListener('keydown', onKeyDown, false);

    var loaded = loadGame();
    if (loaded) {
      render();
      if (!game.over && game.state.turn !== ui.humanColor) beginBotTurn();
    } else {
      newGame(K.WHITE, DEFAULT_ELO);
    }

    if (document.readyState === 'complete') registerSW();
    else window.addEventListener('load', registerSW, false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, false);
  } else {
    init();
  }
})();
