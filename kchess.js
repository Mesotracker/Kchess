/* KChess Calc engine: rules, full notation, notation input, and a small bot.
   ES5 only. No dependencies. Works in old e-reader browsers and in Node. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.KChess = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WHITE = 0, BLACK = 8;
  var EMPTY = 0, PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  var FLAG_EP = 1, FLAG_CASTLE = 2;
  var CASTLE_WK = 1, CASTLE_WQ = 2, CASTLE_BK = 4, CASTLE_BQ = 8;
  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  var MATE = 100000;
  var INF = 1000000;
  var FILES = 'abcdefgh';
  var PIECE_LETTER = ['', '', 'N', 'B', 'R', 'Q', 'K'];
  var TYPE_BY_LETTER = { P: PAWN, N: KNIGHT, B: BISHOP, R: ROOK, Q: QUEEN, K: KING };
  var PIECE_NAME = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
  var PIECE_CHARS = '0123456789abcde';

  var KNIGHT_OFFSETS = [33, 31, 18, 14, -33, -31, -18, -14];
  var BISHOP_DIRS = [17, 15, -17, -15];
  var ROOK_DIRS = [16, -16, 1, -1];
  var KING_DIRS = [17, 16, 15, 1, -1, -15, -16, -17];

  var now = Date.now ? Date.now : function () { return new Date().getTime(); };

  function onBoard(sq) { return (sq & 0x88) === 0; }
  function fileOf(sq) { return sq & 15; }
  function rankOf(sq) { return sq >> 4; }
  function squareName(sq) { return FILES.charAt(fileOf(sq)) + (rankOf(sq) + 1); }
  function pieceColor(p) { return p & 8; }
  function pieceType(p) { return p & 7; }

  function parseSquare(name) {
    if (typeof name !== 'string' || name.length !== 2) return -1;
    var f = FILES.indexOf(name.charAt(0));
    var r = '12345678'.indexOf(name.charAt(1));
    if (f < 0 || r < 0) return -1;
    return (r << 4) | f;
  }

  /* Squares 0..127; off-board values have a bit in 0x88. */
  var VALID_SQUARES = [];
  var IDX64 = [];
  var CASTLE_MASK = [];
  (function () {
    var sq, f, r, j;
    for (j = 0; j < 128; j++) {
      IDX64[j] = -1;
      CASTLE_MASK[j] = 15;
    }
    for (r = 0; r < 8; r++) {
      for (f = 0; f < 8; f++) {
        sq = (r << 4) | f;
        VALID_SQUARES.push(sq);
        IDX64[sq] = (7 - r) * 8 + f;
      }
    }
    CASTLE_MASK[4] &= ~(CASTLE_WK | CASTLE_WQ);   /* e1 */
    CASTLE_MASK[0] &= ~CASTLE_WQ;                  /* a1 */
    CASTLE_MASK[7] &= ~CASTLE_WK;                  /* h1 */
    CASTLE_MASK[116] &= ~(CASTLE_BK | CASTLE_BQ); /* e8 */
    CASTLE_MASK[112] &= ~CASTLE_BQ;                /* a8 */
    CASTLE_MASK[119] &= ~CASTLE_BK;                /* h8 */
  })();

  function initialState() {
    return parseFEN(START_FEN);
  }

  function parseFEN(fen) {
    if (typeof fen !== 'string') throw new Error('FEN must be a string');
    var parts = fen.replace(/^\s+|\s+$/g, '').split(/\s+/);
    var rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('Bad FEN rank count');
    var board = [];
    var i, j, f, r, sq;
    for (i = 0; i < 128; i++) board[i] = 0;
    var map = { p: 9, n: 10, b: 11, r: 12, q: 13, k: 14, P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6 };
    for (i = 0; i < 8; i++) {
      r = 7 - i;
      f = 0;
      var row = rows[i];
      for (j = 0; j < row.length; j++) {
        var ch = row.charAt(j);
        if (ch >= '1' && ch <= '8') {
          f += parseInt(ch, 10);
        } else if (map[ch]) {
          if (f > 7) throw new Error('Bad FEN row');
          board[(r << 4) | f] = map[ch];
          f++;
        } else {
          throw new Error('Bad FEN piece');
        }
      }
      if (f !== 8) throw new Error('Bad FEN row width');
    }
    var turn = parts[1] === 'b' ? BLACK : WHITE;
    var castling = 0;
    var cstr = parts[2] || '-';
    if (cstr.indexOf('K') >= 0) castling |= CASTLE_WK;
    if (cstr.indexOf('Q') >= 0) castling |= CASTLE_WQ;
    if (cstr.indexOf('k') >= 0) castling |= CASTLE_BK;
    if (cstr.indexOf('q') >= 0) castling |= CASTLE_BQ;
    var ep = (parts[3] && parts[3] !== '-') ? parseSquare(parts[3]) : -1;
    if (parts[3] && parts[3] !== '-' && ep < 0) throw new Error('Bad FEN en passant square');
    var half = parts[4] ? parseInt(parts[4], 10) : 0;
    var full = parts[5] ? parseInt(parts[5], 10) : 1;
    if (isNaN(half) || half < 0) half = 0;
    if (isNaN(full) || full < 1) full = 1;
    var wk = -1, bk = -1;
    for (i = 0; i < VALID_SQUARES.length; i++) {
      sq = VALID_SQUARES[i];
      if (board[sq] === KING) wk = sq;
      else if (board[sq] === (KING | BLACK)) bk = sq;
    }
    if (wk < 0 || bk < 0) throw new Error('FEN needs both kings');
    return { board: board, turn: turn, castling: castling, ep: ep, half: half, full: full, wk: wk, bk: bk };
  }

  function cloneState(s) {
    return {
      board: s.board.slice(),
      turn: s.turn,
      castling: s.castling,
      ep: s.ep,
      half: s.half,
      full: s.full,
      wk: s.wk,
      bk: s.bk
    };
  }

  function positionKey(s) {
    var str = '';
    var b = s.board;
    for (var i = 0; i < 128; i++) str += PIECE_CHARS.charAt(b[i]);
    return str + '|' + s.turn + '|' + s.castling + '|' + s.ep;
  }

  /* ---------- Attack tests and move generation ---------- */

  function isSquareAttacked(s, sq, byColor) {
    var b = s.board;
    var a, to, p, d;
    var pawn = PAWN | byColor;
    if (byColor === WHITE) {
      a = sq - 15; if (onBoard(a) && b[a] === pawn) return true;
      a = sq - 17; if (onBoard(a) && b[a] === pawn) return true;
    } else {
      a = sq + 15; if (onBoard(a) && b[a] === pawn) return true;
      a = sq + 17; if (onBoard(a) && b[a] === pawn) return true;
    }
    var knight = KNIGHT | byColor;
    for (var i = 0; i < 8; i++) {
      a = sq + KNIGHT_OFFSETS[i];
      if (onBoard(a) && b[a] === knight) return true;
    }
    var king = KING | byColor;
    for (i = 0; i < 8; i++) {
      a = sq + KING_DIRS[i];
      if (onBoard(a) && b[a] === king) return true;
    }
    var bishop = BISHOP | byColor, rook = ROOK | byColor, queen = QUEEN | byColor;
    for (i = 0; i < 4; i++) {
      d = BISHOP_DIRS[i];
      to = sq + d;
      while (onBoard(to)) {
        p = b[to];
        if (p) {
          if (p === bishop || p === queen) return true;
          break;
        }
        to += d;
      }
    }
    for (i = 0; i < 4; i++) {
      d = ROOK_DIRS[i];
      to = sq + d;
      while (onBoard(to)) {
        p = b[to];
        if (p) {
          if (p === rook || p === queen) return true;
          break;
        }
        to += d;
      }
    }
    return false;
  }

  function isInCheck(s, color) {
    var ksq = color === WHITE ? s.wk : s.bk;
    return isSquareAttacked(s, ksq, color ^ 8);
  }

  function mkMove(from, to, piece, cap, capSq, promo, flag) {
    return { from: from, to: to, piece: piece, cap: cap, capSq: capSq, promo: promo, flag: flag || 0 };
  }

  function addPawnMove(list, from, to, piece, cap, capSq, promoRank, flag) {
    if (rankOf(to) === promoRank) {
      list.push(mkMove(from, to, piece, cap, capSq, QUEEN | pieceColor(piece), 0));
      list.push(mkMove(from, to, piece, cap, capSq, ROOK | pieceColor(piece), 0));
      list.push(mkMove(from, to, piece, cap, capSq, BISHOP | pieceColor(piece), 0));
      list.push(mkMove(from, to, piece, cap, capSq, KNIGHT | pieceColor(piece), 0));
    } else {
      list.push(mkMove(from, to, piece, cap, capSq, 0, flag || 0));
    }
  }

  /* Captures-only generation is used by quiescence search. It still includes
     promotion pushes, since those change the material balance at once. */
  function generateMoves(s, capturesOnly) {
    var moves = [];
    var b = s.board;
    var us = s.turn;
    var them = us ^ 8;
    var sq, p, t, to, target, i, d, file, rank, piece;

    for (var vi = 0; vi < VALID_SQUARES.length; vi++) {
      sq = VALID_SQUARES[vi];
      p = b[sq];
      if (!p || pieceColor(p) !== us) continue;
      t = pieceType(p);

      if (t === PAWN) {
        var dir = us === WHITE ? 16 : -16;
        var startRank = us === WHITE ? 1 : 6;
        var promoRank = us === WHITE ? 7 : 0;
        var one = sq + dir;
        if (!b[one]) {
          if (!capturesOnly || rankOf(one) === promoRank) {
            addPawnMove(moves, sq, one, p, 0, -1, promoRank, 0);
          }
          if (!capturesOnly && rankOf(sq) === startRank) {
            var two = sq + (dir << 1);
            if (!b[two]) moves.push(mkMove(sq, two, p, 0, -1, 0, 0));
          }
        }
        for (i = -1; i <= 1; i += 2) {
          to = one + i;
          if (!onBoard(to)) continue;
          target = b[to];
          if (target && pieceColor(target) === them) {
            addPawnMove(moves, sq, to, p, target, to, promoRank, 0);
          } else if (!target && to === s.ep) {
            /* En passant. addPawnMove never promotes here. */
            moves.push(mkMove(sq, to, p, PAWN | them, to - dir, 0, FLAG_EP));
          }
        }
      } else if (t === KNIGHT) {
        for (i = 0; i < 8; i++) {
          to = sq + KNIGHT_OFFSETS[i];
          if (!onBoard(to)) continue;
          target = b[to];
          if (!target) {
            if (!capturesOnly) moves.push(mkMove(sq, to, p, 0, -1, 0, 0));
          } else if (pieceColor(target) === them) {
            moves.push(mkMove(sq, to, p, target, to, 0, 0));
          }
        }
      } else if (t === KING) {
        for (i = 0; i < 8; i++) {
          to = sq + KING_DIRS[i];
          if (!onBoard(to)) continue;
          target = b[to];
          if (!target) {
            if (!capturesOnly) moves.push(mkMove(sq, to, p, 0, -1, 0, 0));
          } else if (pieceColor(target) === them) {
            moves.push(mkMove(sq, to, p, target, to, 0, 0));
          }
        }
        if (!capturesOnly) {
          if (us === WHITE && sq === 4) {
            if ((s.castling & CASTLE_WK) && !b[5] && !b[6] && b[7] === (ROOK | WHITE) &&
                !isSquareAttacked(s, 4, BLACK) && !isSquareAttacked(s, 5, BLACK) && !isSquareAttacked(s, 6, BLACK)) {
              moves.push(mkMove(4, 6, p, 0, -1, 0, FLAG_CASTLE));
            }
            if ((s.castling & CASTLE_WQ) && !b[3] && !b[2] && !b[1] && b[0] === (ROOK | WHITE) &&
                !isSquareAttacked(s, 4, BLACK) && !isSquareAttacked(s, 3, BLACK) && !isSquareAttacked(s, 2, BLACK)) {
              moves.push(mkMove(4, 2, p, 0, -1, 0, FLAG_CASTLE));
            }
          } else if (us === BLACK && sq === 116) {
            if ((s.castling & CASTLE_BK) && !b[117] && !b[118] && b[119] === (ROOK | BLACK) &&
                !isSquareAttacked(s, 116, WHITE) && !isSquareAttacked(s, 117, WHITE) && !isSquareAttacked(s, 118, WHITE)) {
              moves.push(mkMove(116, 118, p, 0, -1, 0, FLAG_CASTLE));
            }
            if ((s.castling & CASTLE_BQ) && !b[115] && !b[114] && !b[113] && b[112] === (ROOK | BLACK) &&
                !isSquareAttacked(s, 116, WHITE) && !isSquareAttacked(s, 115, WHITE) && !isSquareAttacked(s, 114, WHITE)) {
              moves.push(mkMove(116, 114, p, 0, -1, 0, FLAG_CASTLE));
            }
          }
        }
      } else {
        var dirs = t === BISHOP ? BISHOP_DIRS : (t === ROOK ? ROOK_DIRS : KING_DIRS);
        var count = (t === QUEEN) ? 8 : 4;
        for (i = 0; i < count; i++) {
          d = dirs[i];
          to = sq + d;
          while (onBoard(to)) {
            target = b[to];
            if (!target) {
              if (!capturesOnly) moves.push(mkMove(sq, to, p, 0, -1, 0, 0));
            } else {
              if (pieceColor(target) === them) moves.push(mkMove(sq, to, p, target, to, 0, 0));
              break;
            }
            to += d;
          }
        }
      }
    }
    return moves;
  }

  function makeMove(s, m) {
    var b = s.board;
    var us = pieceColor(m.piece);
    var them = us ^ 8;
    m.prevCastling = s.castling;
    m.prevEp = s.ep;
    m.prevHalf = s.half;
    m.prevFull = s.full;
    m.prevWk = s.wk;
    m.prevBk = s.bk;

    b[m.from] = 0;
    b[m.to] = m.promo ? m.promo : m.piece;

    if (m.flag & FLAG_EP) {
      m.epCapSq = m.to + (us === WHITE ? -16 : 16);
      b[m.epCapSq] = 0;
    } else if (m.flag & FLAG_CASTLE) {
      var rookFrom, rookTo;
      if (m.to > m.from) {
        rookFrom = m.from + 3;
        rookTo = m.from + 1;
      } else {
        rookFrom = m.from - 4;
        rookTo = m.from - 1;
      }
      b[rookTo] = b[rookFrom];
      b[rookFrom] = 0;
      m.rookFrom = rookFrom;
      m.rookTo = rookTo;
    }

    if (pieceType(m.piece) === KING) {
      if (us === WHITE) s.wk = m.to; else s.bk = m.to;
    }

    s.castling &= CASTLE_MASK[m.from] & CASTLE_MASK[m.to];

    s.ep = -1;
    if (pieceType(m.piece) === PAWN && (m.to - m.from === 32 || m.from - m.to === 32)) {
      s.ep = (m.from + m.to) >> 1;
    }

    if (pieceType(m.piece) === PAWN || m.cap) s.half = 0; else s.half++;
    if (us === BLACK) s.full++;
    s.turn = them;
  }

  function unmakeMove(s, m) {
    var b = s.board;
    var us = pieceColor(m.piece);
    b[m.from] = m.piece;
    if (m.flag & FLAG_EP) {
      b[m.to] = 0;
      b[m.epCapSq] = m.cap;
    } else if (m.flag & FLAG_CASTLE) {
      b[m.to] = 0;
      b[m.rookFrom] = b[m.rookTo];
      b[m.rookTo] = 0;
    } else {
      b[m.to] = m.cap;
    }
    s.turn = us;
    s.castling = m.prevCastling;
    s.ep = m.prevEp;
    s.half = m.prevHalf;
    s.full = m.prevFull;
    s.wk = m.prevWk;
    s.bk = m.prevBk;
  }

  function legalMoves(s) {
    var pseudo = generateMoves(s, false);
    var out = [];
    var us = s.turn;
    for (var i = 0; i < pseudo.length; i++) {
      var m = pseudo[i];
      makeMove(s, m);
      if (!isInCheck(s, us)) out.push(m);
      unmakeMove(s, m);
    }
    return out;
  }

  /* ---------- Full algebraic notation (SAN) ---------- */

  function moveToSAN(s, m) {
    var san;
    if (m.flag & FLAG_CASTLE) {
      san = m.to > m.from ? 'O-O' : 'O-O-O';
    } else {
      var type = pieceType(m.piece);
      var dest = squareName(m.to);
      if (type === PAWN) {
        san = (m.cap ? FILES.charAt(fileOf(m.from)) + 'x' : '') + dest;
        if (m.promo) san += '=' + PIECE_LETTER[pieceType(m.promo)];
      } else {
        var dis = '';
        var all = legalMoves(s);
        var sameFile = false, sameRank = false, other = false;
        for (var i = 0; i < all.length; i++) {
          var n = all[i];
          if (n.from !== m.from && n.to === m.to && pieceType(n.piece) === type) {
            other = true;
            if (fileOf(n.from) === fileOf(m.from)) sameFile = true;
            if (rankOf(n.from) === rankOf(m.from)) sameRank = true;
          }
        }
        if (other) {
          if (!sameFile) dis = FILES.charAt(fileOf(m.from));
          else if (!sameRank) dis = String(rankOf(m.from) + 1);
          else dis = squareName(m.from);
        }
        san = PIECE_LETTER[type] + dis + (m.cap ? 'x' : '') + dest;
      }
    }

    makeMove(s, m);
    var opp = s.turn;
    if (isInCheck(s, opp)) {
      san += legalMoves(s).length === 0 ? '#' : '+';
    }
    unmakeMove(s, m);
    return san;
  }

  function playMove(s, m) {
    var san = moveToSAN(s, m);
    makeMove(s, m);
    return san;
  }

  function findMove(s, from, to, promoType) {
    var fromSq = typeof from === 'number' ? from : parseSquare(from);
    var toSq = typeof to === 'number' ? to : parseSquare(to);
    var moves = legalMoves(s);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (m.from !== fromSq || m.to !== toSq) continue;
      if (promoType && (!m.promo || pieceType(m.promo) !== promoType)) continue;
      return m;
    }
    return null;
  }

  function moveUCI(m) {
    return squareName(m.from) + squareName(m.to) + (m.promo ? PIECE_LETTER[pieceType(m.promo)].toLowerCase() : '');
  }

  /* ---------- Notation input: "piece + square", no x or + needed ---------- */

  function parseInput(raw) {
    if (raw === null || typeof raw === 'undefined') return null;
    var s = String(raw).replace(/^\s+|\s+$/g, '');
    if (!s) return null;
    s = s.replace(/[+#!?]+$/g, '').replace(/\s+/g, '').replace(/\u00d7/g, 'x');

    var castleTest = s.replace(/0/g, 'O').replace(/[\u2013\u2014-]/g, '');
    if (castleTest === 'OO' || castleTest === 'OOO') {
      return {
        piece: 'K', castle: castleTest === 'OO' ? 'K' : 'Q',
        fromFile: -1, fromRank: -1, toFile: -1, toRank: -1, promo: null
      };
    }

    var promo = null;
    var pm = s.match(/=?([QRBN])$/i);
    if (pm) {
      var before = s.charAt(s.length - pm[0].length - 1);
      if (before >= '1' && before <= '8') {
        promo = pm[1].toUpperCase();
        s = s.slice(0, s.length - pm[0].length);
      }
    }
    if (s.charAt(s.length - 1) === 'x' || s.charAt(s.length - 1) === 'X') return null;
    s = s.replace(/x/g, '');

    var piece = 'P';
    var rest = s;
    var ch = s.charAt(0);
    if (ch === 'P' || ch === 'p') {
      rest = s.slice(1);
    } else if (ch === 'N' || ch === 'n' || ch === 'B' || ch === 'R' || ch === 'Q' || ch === 'K' ||
               ch === 'r' || ch === 'q' || ch === 'k') {
      piece = ch.toUpperCase();
      rest = s.slice(1);
    }
    rest = rest.toLowerCase();
    if (rest.length < 2) return null;

    var dest = rest.slice(-2);
    if (!/^[a-h][1-8]$/.test(dest)) return null;
    var origin = rest.slice(0, rest.length - 2);
    var fromFile = -1, fromRank = -1;
    if (origin.length === 1) {
      if (origin >= 'a' && origin <= 'h') fromFile = origin.charCodeAt(0) - 97;
      else if (origin >= '1' && origin <= '8') fromRank = origin.charCodeAt(0) - 49;
      else return null;
    } else if (origin.length === 2) {
      if (!/^[a-h][1-8]$/.test(origin)) return null;
      fromFile = origin.charCodeAt(0) - 97;
      fromRank = origin.charCodeAt(1) - 49;
    } else if (origin.length !== 0) {
      return null;
    }

    return {
      piece: piece, castle: null,
      fromFile: fromFile, fromRank: fromRank,
      toFile: dest.charCodeAt(0) - 97, toRank: dest.charCodeAt(1) - 49,
      promo: promo
    };
  }

  function inputToText(parsed) {
    if (!parsed) return '';
    if (parsed.castle) return parsed.castle === 'K' ? 'O-O' : 'O-O-O';
    var out = parsed.piece === 'P' ? '' : parsed.piece;
    if (parsed.fromFile >= 0) out += FILES.charAt(parsed.fromFile);
    if (parsed.fromRank >= 0) out += String(parsed.fromRank + 1);
    out += FILES.charAt(parsed.toFile) + String(parsed.toRank + 1);
    if (parsed.promo) out += '=' + parsed.promo;
    return out;
  }

  function resolveInput(state, raw) {
    var parsed = typeof raw === 'string' ? parseInput(raw) : raw;
    if (!parsed) return { status: 'illegal', reason: 'format', parsed: null };
    var us = state.turn;
    var legal = legalMoves(state);
    var i, m;

    if (parsed.castle) {
      var wantToFile = parsed.castle === 'K' ? 6 : 2;
      for (i = 0; i < legal.length; i++) {
        m = legal[i];
        if ((m.flag & FLAG_CASTLE) && fileOf(m.to) === wantToFile) {
          return { status: 'ok', move: m, san: moveToSAN(state, m), parsed: parsed };
        }
      }
      return { status: 'illegal', reason: 'castle', parsed: parsed, suggestions: [] };
    }

    var type = TYPE_BY_LETTER[parsed.piece];
    var candidates = [];
    for (i = 0; i < legal.length; i++) {
      m = legal[i];
      if (pieceType(m.piece) !== type) continue;
      if (fileOf(m.to) !== parsed.toFile || rankOf(m.to) !== parsed.toRank) continue;
      if (parsed.fromFile >= 0 && fileOf(m.from) !== parsed.fromFile) continue;
      if (parsed.fromRank >= 0 && rankOf(m.from) !== parsed.fromRank) continue;
      if (parsed.promo && (!m.promo || pieceType(m.promo) !== TYPE_BY_LETTER[parsed.promo])) continue;
      candidates.push(m);
    }

    if (candidates.length === 0) {
      var suggestions = [];
      var seen = {};
      for (i = 0; i < legal.length; i++) {
        m = legal[i];
        if (fileOf(m.to) === parsed.toFile && rankOf(m.to) === parsed.toRank) {
          var st = pieceType(m.piece);
          if (!seen[st]) { seen[st] = 1; suggestions.push(st); }
        }
      }
      var pseudo = generateMoves(state, false);
      var wouldCheck = false;
      for (i = 0; i < pseudo.length; i++) {
        m = pseudo[i];
        if (pieceType(m.piece) !== type) continue;
        if (fileOf(m.to) !== parsed.toFile || rankOf(m.to) !== parsed.toRank) continue;
        if (parsed.fromFile >= 0 && fileOf(m.from) !== parsed.fromFile) continue;
        if (parsed.fromRank >= 0 && rankOf(m.from) !== parsed.fromRank) continue;
        if (parsed.promo && (!m.promo || pieceType(m.promo) !== TYPE_BY_LETTER[parsed.promo])) continue;
        makeMove(state, m);
        if (isInCheck(state, us)) wouldCheck = true;
        unmakeMove(state, m);
        if (wouldCheck) break;
      }
      return {
        status: 'illegal',
        reason: wouldCheck ? 'check' : (suggestions.length ? 'wrong-piece' : 'none'),
        suggestions: suggestions,
        parsed: parsed
      };
    }

    var groups = [], groupMap = {};
    for (i = 0; i < candidates.length; i++) {
      m = candidates[i];
      if (!groupMap[m.from]) {
        groupMap[m.from] = { from: m.from, piece: m.piece, moves: [] };
        groups.push(groupMap[m.from]);
      }
      groupMap[m.from].moves.push(m);
    }
    if (groups.length > 1) {
      return { status: 'ambiguous', kind: 'origin', groups: groups, candidates: candidates, parsed: parsed };
    }
    if (groups[0].moves.length > 1) {
      return { status: 'ambiguous', kind: 'promotion', group: groups[0], candidates: groups[0].moves, parsed: parsed };
    }
    m = candidates[0];
    return { status: 'ok', move: m, san: moveToSAN(state, m), parsed: parsed };
  }

  /* ---------- Draw and result checks ---------- */

  function isInsufficientMaterial(s) {
    var b = s.board, wB = [], bB = [], wN = 0, bN = 0;
    for (var i = 0; i < 64; i++) {
      var sq = VALID_SQUARES[i];
      var p = b[sq];
      if (!p) continue;
      var t = pieceType(p);
      if (t === KING) continue;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      if (t === KNIGHT) {
        if (pieceColor(p) === WHITE) wN++; else bN++;
      } else if (t === BISHOP) {
        if (pieceColor(p) === WHITE) wB.push(sq); else bB.push(sq);
      }
    }
    var wCount = wB.length + wN, bCount = bB.length + bN;
    if (wCount === 0 && bCount === 0) return true;
    if (wCount <= 1 && bCount === 0) return true;
    if (wCount === 0 && bCount <= 1) return true;
    if (wCount === 1 && bCount === 1 && wB.length === 1 && bB.length === 1) {
      var ws = wB[0], bs = bB[0];
      return ((fileOf(ws) + rankOf(ws)) & 1) === ((fileOf(bs) + rankOf(bs)) & 1);
    }
    return false;
  }

  function gameStatus(s, keys, legal) {
    if (!legal) legal = legalMoves(s);
    var check = isInCheck(s, s.turn);
    if (legal.length === 0) {
      if (check) {
        return { over: true, type: 'checkmate', winner: s.turn ^ 8, check: true };
      }
      return { over: true, type: 'stalemate', winner: -1, check: false };
    }
    if (isInsufficientMaterial(s)) return { over: true, type: 'material', winner: -1, check: false };
    if (s.half >= 100) return { over: true, type: 'fifty', winner: -1, check: false };
    if (keys && keys.length) {
      var last = keys[keys.length - 1];
      var count = 0;
      for (var i = 0; i < keys.length; i++) if (keys[i] === last) count++;
      if (count >= 3) return { over: true, type: 'repetition', winner: -1, check: false };
    }
    return { over: false, type: check ? 'check' : 'play', winner: -1, check: check };
  }

  /* ---------- Evaluation ---------- */

  var PIECE_VALUE = [0, 100, 320, 330, 500, 900, 0];

  var PST_PAWN = [
      0,   0,   0,   0,   0,   0,   0,   0,
     50,  50,  50,  50,  50,  50,  50,  50,
     10,  10,  20,  30,  30,  20,  10,  10,
      5,   5,  10,  25,  25,  10,   5,   5,
      0,   0,   0,  20,  20,   0,   0,   0,
      5,  -5, -10,   0,   0, -10,  -5,   5,
      5,  10,  10, -20, -20,  10,  10,   5,
      0,   0,   0,   0,   0,   0,   0,   0
  ];
  var PST_KNIGHT = [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20,   0,   0,   0,   0, -20, -40,
    -30,   0,  10,  15,  15,  10,   0, -30,
    -30,   5,  15,  20,  20,  15,   5, -30,
    -30,   0,  15,  20,  20,  15,   0, -30,
    -30,   5,  10,  15,  15,  10,   5, -30,
    -40, -20,   0,   5,   5,   0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50
  ];
  var PST_BISHOP = [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10,   0,   0,   0,   0,   0,   0, -10,
    -10,   0,   5,  10,  10,   5,   0, -10,
    -10,   5,   5,  10,  10,   5,   5, -10,
    -10,   0,  10,  10,  10,  10,   0, -10,
    -10,  10,  10,  10,  10,  10,  10, -10,
    -10,   5,   0,   0,   0,   0,   5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20
  ];
  var PST_ROOK = [
      0,   0,   0,   0,   0,   0,   0,   0,
      5,  10,  10,  10,  10,  10,  10,   5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
     -5,   0,   0,   0,   0,   0,   0,  -5,
      0,   0,   0,   5,   5,   0,   0,   0
  ];
  var PST_QUEEN = [
    -20, -10, -10,  -5,  -5, -10, -10, -20,
    -10,   0,   0,   0,   0,   0,   0, -10,
    -10,   0,   5,   5,   5,   5,   0, -10,
     -5,   0,   5,   5,   5,   5,   0,  -5,
      0,   0,   5,   5,   5,   5,   0,  -5,
    -10,   5,   5,   5,   5,   5,   0, -10,
    -10,   0,   5,   0,   0,   0,   0, -10,
    -20, -10, -10,  -5,  -5, -10, -10, -20
  ];
  var KING_MG = [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
     20,  20,   0,   0,   0,   0,  20,  20,
     20,  30,  10,   0,   0,  10,  30,  20
  ];
  var KING_EG = [
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10,   0,   0, -10, -20, -30,
    -30, -10,  20,  30,  30,  20, -10, -30,
    -30, -10,  30,  40,  40,  30, -10, -30,
    -30, -10,  30,  40,  40,  30, -10, -30,
    -30, -10,  20,  30,  30,  20, -10, -30,
    -30, -30,   0,   0,   0,   0, -30, -30,
    -50, -30, -30, -30, -30, -30, -50, -50
  ];
  var PST_BY_TYPE = [null, PST_PAWN, PST_KNIGHT, PST_BISHOP, PST_ROOK, PST_QUEEN, null];
  var PASSED_MG = [0, 5, 12, 22, 38, 65, 100];
  var PASSED_EG = [0, 10, 20, 35, 60, 100, 150];

  function hasEnemyPawnAhead(b, f, r, from, to, enemyPawn) {
    /* White pawns look up the board, black pawns look down. */
    for (var rr = from; rr !== to; rr += (to > from ? 1 : -1)) {
      for (var ff = f - 1; ff <= f + 1; ff++) {
        if (ff < 0 || ff > 7) continue;
        if (b[(rr << 4) | ff] === enemyPawn) return true;
      }
    }
    return false;
  }

  function evaluate(s) {
    var b = s.board;
    var mg = 0, eg = 0;
    var nonPawn = 0;
    var wPawnFiles = [0, 0, 0, 0, 0, 0, 0, 0];
    var bPawnFiles = [0, 0, 0, 0, 0, 0, 0, 0];
    var wPawns = [], bPawns = [], wRooks = [], bRooks = [];
    var wBishops = 0, bBishops = 0;

    for (var i = 0; i < 64; i++) {
      var sq = VALID_SQUARES[i];
      var p = b[sq];
      if (!p) continue;
      var t = pieceType(p);
      var white = pieceColor(p) === WHITE;
      var sign = white ? 1 : -1;
      var idx = white ? IDX64[sq] : IDX64[sq ^ 0x70];
      if (t === KING) {
        mg += sign * KING_MG[idx];
        eg += sign * KING_EG[idx];
      } else {
        var ps = PST_BY_TYPE[t][idx];
        var v = PIECE_VALUE[t] + ps;
        mg += sign * v;
        eg += sign * v;
        if (t === PAWN) {
          var f = fileOf(sq), r = rankOf(sq);
          if (white) { wPawnFiles[f]++; wPawns.push(sq); }
          else { bPawnFiles[f]++; bPawns.push(sq); }
        } else if (t === KNIGHT) {
          nonPawn += 1;
        } else if (t === BISHOP) {
          nonPawn += 1;
          if (white) wBishops++; else bBishops++;
        } else if (t === ROOK) {
          nonPawn += 2;
          if (white) wRooks.push(sq); else bRooks.push(sq);
        } else if (t === QUEEN) {
          nonPawn += 4;
        }
      }
    }

    /* Pawn structure: doubled and isolated pawns. */
    var f2, bonus;
    for (f2 = 0; f2 < 8; f2++) {
      if (wPawnFiles[f2] > 1) { mg -= 10 * (wPawnFiles[f2] - 1); eg -= 14 * (wPawnFiles[f2] - 1); }
      if (bPawnFiles[f2] > 1) { mg += 10 * (bPawnFiles[f2] - 1); eg += 14 * (bPawnFiles[f2] - 1); }
    }
    var k, psq, pf, pr, idxPass;
    for (k = 0; k < wPawns.length; k++) {
      psq = wPawns[k]; pf = fileOf(psq); pr = rankOf(psq);
      if ((pf === 0 || wPawnFiles[pf - 1] === 0) && (pf === 7 || wPawnFiles[pf + 1] === 0)) {
        mg -= 14; eg -= 16;
      }
      if (!hasEnemyPawnAhead(b, pf, pr, pr + 1, 8, PAWN | BLACK)) {
        idxPass = pr < 7 ? pr : 6;
        bonus = PASSED_MG[idxPass]; mg += bonus;
        bonus = PASSED_EG[idxPass]; eg += bonus;
      }
    }
    for (k = 0; k < bPawns.length; k++) {
      psq = bPawns[k]; pf = fileOf(psq); pr = rankOf(psq);
      if ((pf === 0 || bPawnFiles[pf - 1] === 0) && (pf === 7 || bPawnFiles[pf + 1] === 0)) {
        mg += 14; eg += 16;
      }
      if (!hasEnemyPawnAhead(b, pf, pr, pr - 1, -1, PAWN | WHITE)) {
        idxPass = 7 - pr; if (idxPass > 6) idxPass = 6; if (idxPass < 0) idxPass = 0;
        bonus = PASSED_MG[idxPass]; mg -= bonus;
        bonus = PASSED_EG[idxPass]; eg -= bonus;
      }
    }

    /* Rooks like open and half-open files; two bishops get a small bonus. */
    for (k = 0; k < wRooks.length; k++) {
      pf = fileOf(wRooks[k]);
      if (wPawnFiles[pf] === 0) { if (bPawnFiles[pf] === 0) { mg += 15; eg += 10; } else { mg += 7; eg += 5; } }
    }
    for (k = 0; k < bRooks.length; k++) {
      pf = fileOf(bRooks[k]);
      if (bPawnFiles[pf] === 0) { if (wPawnFiles[pf] === 0) { mg -= 15; eg -= 10; } else { mg -= 7; eg -= 5; } }
    }
    if (wBishops >= 2) { mg += 28; eg += 35; }
    if (bBishops >= 2) { mg -= 28; eg -= 35; }

    var phase = nonPawn > 24 ? 24 : nonPawn;
    var score = ((mg * phase + eg * (24 - phase)) / 24) | 0;
    score += 10; /* small first-move bonus, from side to move's view */
    return s.turn === WHITE ? score : -score;
  }

  /* ---------- Search ---------- */

  function orderMoves(moves, ply, ctx) {
    var i, m, sc, key, killers;
    killers = ctx.killers;
    for (i = 0; i < moves.length; i++) {
      m = moves[i];
      sc = 0;
      if (m.cap) sc += 1000000 + PIECE_VALUE[pieceType(m.cap)] * 16 - PIECE_VALUE[pieceType(m.piece)];
      if (m.promo) sc += 800000 + PIECE_VALUE[pieceType(m.promo)];
      if (!m.cap) {
        key = (m.from << 7) | m.to;
        if (ply < 60) {
          if (killers[ply * 2] === key) sc += 700000;
          else if (killers[ply * 2 + 1] === key) sc += 650000;
        }
        var h = ctx.history[key] || 0;
        if (h > 500000) h = 500000;
        sc += h;
      }
      m._order = sc;
    }
    moves.sort(function (a, b) { return b._order - a._order; });
  }

  function quiesce(s, alpha, beta, ply, ctx) {
    ctx.nodes++;
    if ((ctx.nodes & 255) === 0 && now() >= ctx.deadline) ctx.stop = true;
    if (ctx.stop) return 0;
    if (ply > 60) return evaluate(s);

    var us = s.turn;
    var inCheck = isInCheck(s, us);
    var best = -INF;
    var moves, i, m, score, legalCount = 0;

    if (!inCheck) {
      best = evaluate(s);
      if (best >= beta) return best;
      if (best > alpha) alpha = best;
      moves = generateMoves(s, true);
    } else {
      moves = generateMoves(s, false);
    }
    orderMoves(moves, ply, ctx);

    for (i = 0; i < moves.length; i++) {
      m = moves[i];
      makeMove(s, m);
      if (isInCheck(s, us)) { unmakeMove(s, m); continue; }
      legalCount++;
      score = -quiesce(s, -beta, -alpha, ply + 1, ctx);
      unmakeMove(s, m);
      if (ctx.stop) return 0;
      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) break;
        }
      }
    }
    if (inCheck && legalCount === 0) return -MATE + ply;
    return best;
  }

  function negamax(s, depth, alpha, beta, ply, ctx) {
    ctx.nodes++;
    if ((ctx.nodes & 255) === 0 && now() >= ctx.deadline) ctx.stop = true;
    if (ctx.stop) return 0;
    if (depth <= 0) return quiesce(s, alpha, beta, ply, ctx);

    var us = s.turn;
    var inCheck = isInCheck(s, us);
    var moves = generateMoves(s, false);
    orderMoves(moves, ply, ctx);

    var best = -INF;
    var legalCount = 0;
    var alphaOrig = alpha;
    var i, m, score, key;

    for (i = 0; i < moves.length; i++) {
      m = moves[i];
      makeMove(s, m);
      if (isInCheck(s, us)) { unmakeMove(s, m); continue; }
      legalCount++;

      if (legalCount === 1) {
        score = -negamax(s, depth - 1, -beta, -alpha, ply + 1, ctx);
      } else {
        score = -negamax(s, depth - 1, -alpha - 1, -alpha, ply + 1, ctx);
        if (score > alpha && score < beta) {
          score = -negamax(s, depth - 1, -beta, -alpha, ply + 1, ctx);
        }
      }
      unmakeMove(s, m);
      if (ctx.stop) return 0;

      if (score > best) {
        best = score;
        if (score > alpha) {
          alpha = score;
          if (alpha >= beta) {
            if (!m.cap) {
              key = (m.from << 7) | m.to;
              if (ply < 60) {
                if (ctx.killers[ply * 2] !== key) {
                  ctx.killers[ply * 2 + 1] = ctx.killers[ply * 2];
                  ctx.killers[ply * 2] = key;
                }
              }
              ctx.history[key] = (ctx.history[key] || 0) + depth * depth;
            }
            break;
          }
        }
      }
    }
    if (legalCount === 0) return inCheck ? -MATE + ply : 0;
    return best;
  }

  function makeCtx() {
    return { nodes: 0, stop: false, deadline: Infinity, killers: [], history: [] };
  }

  function rootOrderValue(m) {
    var sc = 0;
    if (m.cap) sc += 1000000 + PIECE_VALUE[pieceType(m.cap)] * 16 - PIECE_VALUE[pieceType(m.piece)];
    if (m.promo) sc += 800000 + PIECE_VALUE[pieceType(m.promo)];
    return sc;
  }

  /* Weak levels: give every legal move an exact shallow score, so the noise
     below is added to real values (not to partially pruned bounds). */
  function searchWeak(s, cfg, rng, ctx) {
    var legal = legalMoves(s);
    var scored = [];
    var i, m, sc;
    ctx.stop = false;
    ctx.deadline = Infinity;
    for (i = 0; i < legal.length; i++) {
      m = legal[i];
      makeMove(s, m);
      sc = -negamax(s, cfg.depth - 1, -INF, INF, 1, ctx);
      unmakeMove(s, m);
      scored.push({ move: m, score: sc });
    }
    if (!scored.length) return legal[0];

    var bestIndex = 0;
    for (i = 1; i < scored.length; i++) {
      if (scored[i].score > scored[bestIndex].score) bestIndex = i;
    }
    /* Never pass over a forced mate. */
    if (scored[bestIndex].score >= MATE - 1000) return scored[bestIndex].move;

    if (cfg.blunder > 0 && rng() < cfg.blunder) {
      return legal[Math.floor(rng() * legal.length) % legal.length];
    }

    var bestVal = -Infinity, pick = scored[0].move;
    for (i = 0; i < scored.length; i++) {
      var val = scored[i].score + (rng() * 2 - 1) * cfg.noise;
      if (val > bestVal) { bestVal = val; pick = scored[i].move; }
    }
    return pick;
  }

  /* Strong levels: iterative deepening alpha-beta with quiescence. */
  function searchStrong(s, cfg, repSet) {
    var rootMoves = legalMoves(s);
    if (!rootMoves.length) return null;
    var ctx = makeCtx();
    var start = now();
    var deadline = start + cfg.timeMs;
    var i, m, depth, sc, aborted;

    for (i = 0; i < rootMoves.length; i++) {
      m = rootMoves[i];
      m._order = rootOrderValue(m);
      if (repSet) {
        makeMove(s, m);
        m._rep = repSet[positionKey(s)] === true;
        unmakeMove(s, m);
      } else {
        m._rep = false;
      }
    }
    rootMoves.sort(function (a, b) { return b._order - a._order; });

    var completedBest = rootMoves[0];
    var completedScore = 0;
    var completedDepth = 0;

    for (depth = 1; depth <= cfg.depth; depth++) {
      if (depth > 1 && now() >= deadline) break;
      ctx.stop = false;
      ctx.deadline = depth === 1 ? Infinity : deadline;
      var alpha = -INF;
      var iterBest = null, iterScore = -INF;
      aborted = false;

      for (i = 0; i < rootMoves.length; i++) {
        m = rootMoves[i];
        makeMove(s, m);
        if (m._rep) sc = 0;
        else sc = -negamax(s, depth - 1, -INF, -alpha, 1, ctx);
        unmakeMove(s, m);
        if (ctx.stop) { aborted = true; break; }
        m._rootScore = sc;
        if (sc > alpha) {
          alpha = sc;
          iterBest = m;
          iterScore = sc;
        }
      }
      if (aborted || iterBest === null) break;

      completedBest = iterBest;
      completedScore = iterScore;
      completedDepth = depth;
      /* Put the best move first next time, then the previous scores. */
      rootMoves.sort(function (a, b) {
        if (a === completedBest) return -1;
        if (b === completedBest) return 1;
        var as = typeof a._rootScore === 'number' ? a._rootScore : -INF;
        var bs = typeof b._rootScore === 'number' ? b._rootScore : -INF;
        return bs - as;
      });
      if (iterScore >= MATE - 1000) break;
    }
    return { move: completedBest, score: completedScore, depth: completedDepth, nodes: ctx.nodes, timeMs: now() - start };
  }

  var LEVELS = [
    { elo: 400,  name: 'Beginner', depth: 1, timeMs: 60,   noise: 240, blunder: 0.40, weak: true },
    { elo: 800,  name: 'Novice',   depth: 2, timeMs: 160,  noise: 140, blunder: 0.20, weak: true },
    { elo: 1000, name: 'Casual',   depth: 3, timeMs: 350,  noise: 75,  blunder: 0.07, weak: true },
    { elo: 1600, name: 'Club',     depth: 4, timeMs: 1000, noise: 0,   blunder: 0,    weak: false },
    { elo: 2200, name: 'Expert',   depth: 6, timeMs: 3000, noise: 0,   blunder: 0,    weak: false },
    { elo: 2800, name: 'Master',   depth: 12, timeMs: 5500, noise: 0,  blunder: 0,    weak: false }
  ];

  function levelConfig(level) {
    if (typeof level === 'number') {
      for (var i = 0; i < LEVELS.length; i++) {
        if (LEVELS[i].elo === level) return LEVELS[i];
      }
      /* Also allow a zero-based level index. */
      if (level >= 0 && level < LEVELS.length && Math.floor(level) === level) return LEVELS[level];
      return null;
    }
    if (level && typeof level === 'object') return level;
    return null;
  }

  function chooseMove(state, level, opts) {
    var cfg = levelConfig(level);
    if (!cfg) throw new Error('Unknown level');
    var rng = Math.random;
    var repKeys = null;
    if (typeof opts === 'function') {
      rng = opts;
    } else if (opts) {
      if (typeof opts.rng === 'function') rng = opts.rng;
      if (opts.repetitionKeys) repKeys = opts.repetitionKeys;
    }

    var legal = legalMoves(state);
    if (legal.length === 0) return null;
    if (legal.length === 1) return legal[0];

    if (cfg.weak) {
      return searchWeak(state, cfg, rng, makeCtx());
    }

    var repSet = null;
    if (repKeys && repKeys.length) {
      repSet = {};
      for (var i = 0; i < repKeys.length; i++) repSet[repKeys[i]] = true;
    }
    var result = searchStrong(state, cfg, repSet);
    return result ? result.move : legal[0];
  }

  /* Same as chooseMove, but also reports the completed depth, score, nodes and time.
     Only strong levels run a bounded search; weak levels report depth 0. */
  function analyze(state, level, opts) {
    var cfg = levelConfig(level);
    if (!cfg) throw new Error('Unknown level');
    var rng = Math.random, repKeys = null;
    if (typeof opts === 'function') rng = opts;
    else if (opts) {
      if (typeof opts.rng === 'function') rng = opts.rng;
      if (opts.repetitionKeys) repKeys = opts.repetitionKeys;
    }
    var legal = legalMoves(state);
    if (!legal.length) return null;
    if (cfg.weak) {
      return { move: searchWeak(state, cfg, rng, makeCtx()), score: 0, depth: cfg.depth, nodes: 0, timeMs: 0 };
    }
    var repSet = null;
    if (repKeys && repKeys.length) {
      repSet = {};
      for (var i = 0; i < repKeys.length; i++) repSet[repKeys[i]] = true;
    }
    return searchStrong(state, cfg, repSet);
  }

  /* ---------- Small helpers for tests and UI ---------- */

  function perft(s, depth) {
    if (depth === 0) return 1;
    var moves = legalMoves(s);
    if (depth === 1) return moves.length;
    var total = 0;
    for (var i = 0; i < moves.length; i++) {
      makeMove(s, moves[i]);
      total += perft(s, depth - 1);
      unmakeMove(s, moves[i]);
    }
    return total;
  }

  return {
    WHITE: WHITE, BLACK: BLACK,
    EMPTY: EMPTY, PAWN: PAWN, KNIGHT: KNIGHT, BISHOP: BISHOP, ROOK: ROOK, QUEEN: QUEEN, KING: KING,
    FLAG_EP: FLAG_EP, FLAG_CASTLE: FLAG_CASTLE,
    START_FEN: START_FEN,
    PIECE_NAME: PIECE_NAME,
    LEVELS: LEVELS,
    initialState: initialState,
    parseFEN: parseFEN,
    cloneState: cloneState,
    positionKey: positionKey,
    generateMoves: generateMoves,
    legalMoves: legalMoves,
    makeMove: makeMove,
    unmakeMove: unmakeMove,
    isSquareAttacked: isSquareAttacked,
    isInCheck: isInCheck,
    moveToSAN: moveToSAN,
    moveUCI: moveUCI,
    playMove: playMove,
    findMove: findMove,
    parseInput: parseInput,
    inputToText: inputToText,
    resolveInput: resolveInput,
    isInsufficientMaterial: isInsufficientMaterial,
    gameStatus: gameStatus,
    evaluate: evaluate,
    chooseMove: chooseMove,
    analyze: analyze,
    squareName: squareName,
    parseSquare: parseSquare,
    perft: perft
  };
});
