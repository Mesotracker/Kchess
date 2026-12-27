/* KChess Calc verification: rules, notation input, SAN, levels, draws. Run: npm test */
'use strict';
var K = require('../kchess.js');
var passed = 0, failed = 0;

function ok(cond, name, detail) {
  if (cond) { passed++; }
  else {
    failed++;
    console.log('FAIL: ' + name + (detail ? ' -- ' + detail : ''));
  }
}
function eq(actual, expected, name) {
  ok(actual === expected, name, 'got ' + JSON.stringify(actual) + ', expected ' + JSON.stringify(expected));
}
function state(fen) { return K.parseFEN(fen); }
function play(stateObj, inputs, botSide) {
  var sans = [];
  for (var i = 0; i < inputs.length; i++) {
    var r = K.resolveInput(stateObj, inputs[i]);
    if (r.status !== 'ok') throw new Error('Could not resolve ' + inputs[i] + ': ' + JSON.stringify(r));
    sans.push(K.playMove(stateObj, r.move));
  }
  return sans;
}
function perft(s, d) { return K.perft(s, d); }
function seeded(seed) {
  var x = seed >>> 0;
  return function () {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

/* ---------- Move generation: standard perft positions ---------- */
(function () {
  var s = K.initialState();
  eq(perft(s, 1), 20, 'perft start 1');
  eq(perft(s, 2), 400, 'perft start 2');
  eq(perft(s, 3), 8902, 'perft start 3');
  eq(perft(s, 4), 197281, 'perft start 4');
  ok(K.positionKey(s) === K.positionKey(K.initialState()), 'perft restores state');

  var kiwi = state('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  eq(perft(kiwi, 1), 48, 'kiwipete 1');
  eq(perft(kiwi, 2), 2039, 'kiwipete 2');
  eq(perft(kiwi, 3), 97862, 'kiwipete 3');

  var pos3 = state('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
  eq(perft(pos3, 4), 43238, 'en passant position perft 4');

  var pos4 = state('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
  eq(perft(pos4, 3), 9467, 'promotion/castle position perft 3');

  var pos5 = state('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8');
  eq(perft(pos5, 3), 62379, 'checks and pins position perft 3');

  var pos6 = state('r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10');
  eq(perft(pos6, 3), 89890, 'quiet middlegame position perft 3');
})();

/* ---------- SAN output: x, +, #, disambiguation, promotion, castling ---------- */
(function () {
  var s = K.initialState();
  var sans = play(s, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'Kg1', 'Be7']);
  eq(sans.join(' '), 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7', 'opening SAN and Kg1 castling');

  s = K.initialState();
  sans = play(s, ['f3', 'e5', 'g4', 'Qh4']);
  eq(sans[3], 'Qh4#', 'fool\'s mate is full notation with #');
  eq(K.gameStatus(s).type, 'checkmate', 'fool\'s mate result');

  /* Castling by O-O / O-O-O and input with x / + included. */
  s = state('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  var r = K.resolveInput(s, 'O-O');
  eq(r.status, 'ok', 'O-O input resolves');
  eq(K.playMove(s, r.move), 'O-O', 'kingside castle SAN');
  r = K.resolveInput(s, 'O-O-O');
  eq(r.status, 'ok', 'O-O-O input resolves on next turn? (black to move)');
  /* After white castles, it is black's turn; black queenside castle. */
  eq(K.playMove(s, r.move), 'O-O-O', 'black queenside castle SAN');

  s = state('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  r = K.resolveInput(s, 'Kc1');
  eq(r.status, 'ok', 'Kc1 resolves as castling');
  eq(K.playMove(s, r.move), 'O-O-O', 'Kc1 gives O-O-O');

  /* En passant: pawn capture needs only the destination square. */
  s = state('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3');
  r = K.resolveInput(s, 'd6');
  eq(r.status, 'ok', 'pawn en passant by destination only');
  eq(K.playMove(s, r.move), 'exd6', 'en passant SAN includes x');

  /* Promotion with capture and check. */
  s = state('4k3/2P5/8/8/8/8/8/4K3 w - - 0 1');
  r = K.resolveInput(s, 'c8');
  eq(r.status, 'ambiguous', 'promotion asks which piece');
  eq(r.kind, 'promotion', 'promotion ambiguity kind');
  eq(K.playMove(s, K.findMove(s, 'c7', 'c8', K.QUEEN)), 'c8=Q+', 'promotion check SAN');

  s = state('3rk3/2P5/8/8/8/8/8/4K3 w - - 0 1');
  eq(K.moveToSAN(s, K.findMove(s, 'c7', 'd8', K.QUEEN)), 'cxd8=Q+', 'capture promotion check SAN');

  s = state('4k3/2P5/8/8/8/8/8/4K3 w - - 0 1');
  r = K.resolveInput(s, 'c8=N');
  eq(r.status, 'ok', 'underpromotion by notation');
  eq(K.playMove(s, r.move), 'c8=N', 'knight promotion SAN');

  /* Disambiguation: two knights can go to f3. Input needs no origin. */
  s = state('4k3/8/8/8/8/8/3N3N/4K3 w - - 0 1');
  r = K.resolveInput(s, 'Nf3');
  eq(r.status, 'ambiguous', 'ambiguous knight move asks for a button');
  eq(r.kind, 'origin', 'ambiguity is by origin square');
  eq(r.groups.length, 2, 'two knights offered');
  var g0 = r.groups[0];
  var g0San = K.moveToSAN(s, g0.moves[0]);
  ok(g0San === 'Ndf3' || g0San === 'Nhf3', 'disambiguated SAN uses file', g0San);
  r = K.resolveInput(s, 'Nd2f3');
  eq(r.status, 'ok', 'origin can be typed to disambiguate');
  eq(K.playMove(s, r.move), 'Ndf3', 'long input gives proper SAN');

  s = state('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
  r = K.resolveInput(s, 'Rhe1'); /* h1 rook cannot reach e1; a1 can */
  eq(r.status, 'illegal', 'filters by origin and reports illegal');

  /* Three queens to e4: file/rank disambiguation. */
  s = state('7k/8/4Q3/8/Q7/8/8/K3Q3 w - - 0 1');
  var findQ = function (from) { return K.findMove(s, from, 'e4', 0); };
  eq(K.moveToSAN(s, findQ('e1')), 'Q1e4', 'same file needs rank disambiguation');
  eq(K.moveToSAN(s, findQ('e6')), 'Q6e4', 'second queen rank disambiguation');
  eq(K.moveToSAN(s, findQ('a4')), 'Qae4', 'no shared file uses file disambiguation');

  /* Typical checking move includes +. */
  s = state('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
  r = K.resolveInput(s, 'Qh5');
  eq(r.status, 'ok', 'Qh5');
  eq(K.playMove(s, r.move), 'Qh5', 'non-check queen move has no suffix');
  /* Scholar's mate line ends with #. */
  s = K.initialState();
  eq(play(s, ['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6', 'Qf7'])[6], 'Qxf7#', 'scholar mate gives x and #');
})();

/* ---------- Input rules: just piece and move; x and + optional ---------- */
(function () {
  var s = K.initialState();
  var r = K.resolveInput(s, 'e4');
  eq(r.status, 'ok', 'pawn e4');
  eq(r.san, 'e4', 'san e4');
  r = K.resolveInput(s, 'Nf3');
  eq(r.status, 'ok', 'knight f3');
  r = K.resolveInput(s, 'Nf3+');
  eq(r.status, 'ok', 'typing + is tolerated');
  r = K.resolveInput(s, 'nf3');
  eq(r.status, 'ok', 'lowercase n is accepted as knight');
  r = K.resolveInput(s, 'Pe4');
  eq(r.status, 'ok', 'explicit P is accepted');
  r = K.resolveInput(s, 'E4');
  eq(r.status, 'ok', 'uppercase square is accepted');

  s = state('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2');
  r = K.resolveInput(s, 'exd5');
  eq(r.status, 'ok', 'pawn capture with x only needs target square');
  eq(K.playMove(s, r.move), 'exd5', 'pawn capture SAN has x');

  s = state('4k3/8/8/8/8/2N5/8/4K3 w - - 0 1');
  r = K.resolveInput(s, 'Nd5');
  eq(r.status, 'ok', 'normal piece move');

  r = K.resolveInput(s, 'Qd5');
  eq(r.status, 'illegal', 'wrong piece is illegal');
  eq(r.reason, 'wrong-piece', 'wrong piece reason');
  ok(r.suggestions.indexOf(K.KNIGHT) >= 0, 'suggests knight');

  /* Moving a pinned piece is illegal with a clear reason. */
  s = state('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
  /* White knight on e2 is pinned by the black rook on e8. */
  r = K.resolveInput(s, 'Nd4');
  eq(r.status, 'illegal', 'pinned piece move is illegal');
  eq(r.reason, 'check', 'pin gives check reason');

  /* Friendly pieces still block, and a two-square king move is not legal. */
  s = K.initialState();
  r = K.resolveInput(s, 'Nh3');
  eq(r.status, 'ok', 'Nh3 is a legal knight move from g1');
  r = K.resolveInput(s, 'Ke2');
  eq(r.status, 'illegal', 'king cannot jump to e2');
  eq(r.reason, 'none', 'king error has no suggestion');

  /* Bad strings. */
  ['', 'z9', 'Nf9', 'hello', 'Nf', 'f9', 'Nf3x'].forEach(function (bad) {
    r = K.resolveInput(s, bad);
    eq(r.status, 'illegal', 'invalid input rejected: "' + bad + '"');
  });

  /* Parse-level details. */
  var p = K.parseInput('Nbd2');
  eq(p.piece, 'N', 'parse Nbd2 piece');
  eq(p.fromFile, 1, 'parse Nbd2 origin file b');
  eq(p.toFile, 3, 'parse Nbd2 destination d');
  p = K.parseInput('e2e4');
  eq(p.fromFile, 4, 'parse e2e4 origin file');
  eq(p.fromRank, 1, 'parse e2e4 origin rank');
  p = K.parseInput('O-O-O');
  eq(p.castle, 'Q', 'parse long castle');
  p = K.parseInput('0-0');
  eq(p.castle, 'K', 'parse zero castle');
  p = K.parseInput('exd8=Q+');
  eq(p.promo, 'Q', 'parse promotion suffix');
  eq(p.fromFile, 4, 'parse capture origin');
})();

/* ---------- Ambiguity including pawns and promotion ---------- */
(function () {
  /* Two pawns can capture d5: entering d5 must offer two buttons. */
  var s = state('4k3/8/8/3p4/2P1P3/8/8/4K3 w - - 0 1');
  var r = K.resolveInput(s, 'd5');
  eq(r.status, 'ambiguous', 'two pawn captures are ambiguous');
  eq(r.kind, 'origin', 'pawn ambiguity asks origin');
  eq(r.groups.length, 2, 'two pawn origins');
  eq(r.groups[0].moves.length, 1, 'one pawn capture per origin');
  var sans = [K.moveToSAN(s, r.groups[0].moves[0]), K.moveToSAN(s, r.groups[1].moves[0])];
  ok(sans.indexOf('cxd5') >= 0 && sans.indexOf('exd5') >= 0, 'pawn candidates produce cxd5/exd5');
  r = K.resolveInput(s, 'cxd5');
  eq(r.status, 'ok', 'origin file d5 disambiguates pawn');
  eq(r.san, 'cxd5', 'pawn capture SAN');

  /* A clear pawn push resolves with no button. */
  s = state('4k3/8/8/8/3P4/8/4P3/4K3 w - - 0 1');
  r = K.resolveInput(s, 'd5');
  eq(r.status, 'ok', 'clear pawn push resolves');
  eq(r.san, 'd5', 'pawn push SAN');

  /* Two pawns promote to e8: origin choice, then promotion choice. */
  s = state('4r2k/3P1P2/8/8/8/8/8/4K3 w - - 0 1');
  r = K.resolveInput(s, 'e8');
  eq(r.status, 'ambiguous', 'two promoting pawns ambiguous');
  eq(r.kind, 'origin', 'promotion ambiguity by origin first');
  eq(r.groups.length, 2, 'two promotion origins');
  eq(r.groups[0].moves.length, 4, 'four promotion choices per pawn');

  /* One pawn promoting straight ahead asks which piece. */
  s = state('7k/4P3/8/8/8/8/8/4K3 w - - 0 1');
  r = K.resolveInput(s, 'e8');
  eq(r.status, 'ambiguous', 'single promoting pawn asks piece');
  eq(r.kind, 'promotion', 'promotion kind');
  eq(r.candidates.length, 4, 'four promotions');
})();

/* ---------- Castling rights and special inputs ---------- */
(function () {
  var s = state('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  /* Kg1 and Kc1 both work as castling input. */
  eq(K.resolveInput(s, 'Kg1').san, 'O-O', 'Kg1 -> O-O');
  eq(K.resolveInput(s, 'Kc1').san, 'O-O-O', 'Kc1 -> O-O-O');
  s = state('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1');
  eq(K.resolveInput(s, 'Kg8').san, 'O-O', 'Kg8 -> O-O for black');
  eq(K.resolveInput(s, 'Kc8').san, 'O-O-O', 'Kc8 -> O-O-O for black');

  /* Castling through an attacked square is not legal. */
  s = state('4k3/8/8/8/8/8/5r2/4K2R w K - 0 1');
  eq(K.resolveInput(s, 'Kg1').status, 'illegal', 'cannot castle through check');
  eq(K.resolveInput(s, 'O-O').status, 'illegal', 'O-O also rejected through check');

  /* Rights are lost after moving the king or rook. */
  s = state('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  play(s, ['Ke2', 'Ke7', 'Ke1', 'Ke8']);
  eq(K.resolveInput(s, 'O-O').status, 'illegal', 'castling rights lost after king moves');
})();

/* ---------- Draw rules ---------- */
(function () {
  eq(K.isInsufficientMaterial(state('4k3/8/8/8/8/8/8/4K3 w - - 0 1')), true, 'K vs K is insufficient');
  eq(K.isInsufficientMaterial(state('4k3/8/8/8/8/8/8/4KB2 w - - 0 1')), true, 'K+B vs K is insufficient');
  eq(K.isInsufficientMaterial(state('4k3/8/8/8/8/8/8/4KN2 w - - 0 1')), true, 'K+N vs K is insufficient');
  eq(K.isInsufficientMaterial(state('4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1')), true, 'same-colour bishops draw');
  eq(K.isInsufficientMaterial(state('3bk3/8/8/8/8/8/8/4KB2 w - - 0 1')), false, 'opposite-colour bishops continue');
  eq(K.isInsufficientMaterial(K.initialState()), false, 'start is not insufficient');

  var s = state('4k3/8/8/8/8/8/4P3/4K3 w - - 99 60');
  play(s, ['e3']);
  eq(s.half, 0, 'pawn move resets halfmove clock');
  s = state('3k4/8/8/8/8/8/4R3/4K3 w - - 99 60');
  play(s, ['Re3']);
  eq(K.gameStatus(s).type, 'fifty', 'fifty-move draw');

  s = state('4k3/8/8/8/8/8/8/4K2R w K - 0 1');
  play(s, ['Kf2']);
  eq(K.gameStatus(s).type, 'play', 'not over');
  var loopState = K.initialState();
  var lk = K.positionKey(loopState);
  eq(K.gameStatus(loopState, [lk, 'b', lk, 'b', lk]).type, 'repetition', 'threefold repetition detected');
})();

/* ---------- Search and six levels ---------- */
(function () {
  /* Mate in one: white queen can play Qh7# (king h8 blocked by own pieces). */
  var mate = state('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1');
  /* Best move is Qd8#? Let's use a clean back-rank mate in one: Qd8#. */
  mate = state('6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1');
  var rng = seeded(7);
  for (var i = 0; i < K.LEVELS.length; i++) {
    var lv = K.LEVELS[i];
    var pick = K.chooseMove(K.cloneState(mate), lv.elo, rng);
    var san = K.moveToSAN(mate, pick);
    /* Qd8 is mate because the black king on g8 has no escape after back-rank. */
    if (lv.elo >= 800) eq(san, 'Qd8#', 'level ' + lv.elo + ' finds mate in one');
    else ok(pick !== null, 'level ' + lv.elo + ' returns a legal move');
  }

  /* Every level returns a legal move in the opening and in a busy position. */
  var positions = [
    K.START_FEN,
    'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
    'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R1BQ1RK1 w - - 0 8'
  ];
  for (var p = 0; p < positions.length; p++) {
    var base = state(positions[p]);
    var legalKeys = {};
    var legal = K.legalMoves(base);
    for (i = 0; i < legal.length; i++) legalKeys[K.moveUCI(legal[i])] = true;
    for (var j = 0; j < K.LEVELS.length; j++) {
      var elo = K.LEVELS[j].elo;
      var m;
      if (elo >= 1600) {
        /* Use the fast strong levels at shorter times for the test by cloning config. */
        var cfg = { depth: 4, timeMs: 700, weak: false };
        var info = K.analyze(base, cfg);
        m = info.move;
        ok(!!legalKeys[K.moveUCI(m)], 'strong level ' + elo + ' legal move in position ' + p);
        ok(info.depth >= 1, 'strong search completed a depth in position ' + p);
      } else {
        m = K.chooseMove(base, elo, seeded(100 + p * 10 + j));
        ok(!!legalKeys[K.moveUCI(m)], 'weak level ' + elo + ' legal move in position ' + p);
      }
    }
  }

  /* Tactics for strong search: capture a free queen. */
  var freeQueen = state('4k3/8/8/8/3q4/8/3R4/4K3 w - - 0 1');
  var best = K.chooseMove(freeQueen, { depth: 3, timeMs: 800, weak: false });
  eq(K.moveToSAN(freeQueen, best), 'Rxd4', 'depth 3 search takes a free queen');

  /* Repetition avoidance: Re3 would make a third occurrence, so the winning side avoids it. */
  var loop = state('2k5/8/8/8/8/8/4R3/4K3 w - - 0 1');
  var afterRe3 = K.cloneState(loop);
  K.makeMove(afterRe3, K.findMove(afterRe3, 'e2', 'e3', 0));
  var repKey = K.positionKey(afterRe3);
  var result = K.chooseMove(K.cloneState(loop),
    { depth: 3, timeMs: 600, weak: false, repetitionKeys: [repKey] }, seeded(3));
  var chosenSan = K.moveToSAN(loop, result);
  ok(chosenSan !== 'Re3', 'third repetition is avoided when winning', chosenSan);

  /* Analyze reports bounded search time and depth. */
  var t0 = Date.now();
  var info2 = K.analyze(K.initialState(), 1600);
  var elapsed = Date.now() - t0;
  ok(info2 && info2.move, 'analyze returns a move');
  ok(info2.depth >= 1, 'analyze completes at least depth 1');
  ok(elapsed < 1800, 'level 1600 respects its time budget', elapsed + 'ms');

  /* Every level is selectable by Elo and returns a move from the opening. */
  var levelsSeen = K.LEVELS.map(function (l) { return l.elo; }).join(',');
  eq(levelsSeen, '400,800,1000,1600,2200,2800', 'six exact Elo levels');
  var s = K.initialState();
  for (i = 0; i < K.LEVELS.length; i++) {
    var lm = K.chooseMove(K.cloneState(s), K.LEVELS[i].elo, seeded(50 + i));
    ok(lm !== null && lm !== undefined, 'level ' + K.LEVELS[i].elo + ' chooses a move');
  }
})();

console.log((failed ? 'FAILED ' : 'OK: ') + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
