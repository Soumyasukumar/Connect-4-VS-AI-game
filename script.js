const ROWS = 6;
const COLS = 7;
const EMPTY = 0;
const RED = 1;     // Player 1 (Human in vs Computer)
const YELLOW = 2;  // Player 2 (Computer in vs Computer)

const SCORE_STORAGE_KEY = "dropfour_scores_v1";
const GUIDE_STORAGE_KEY = "dropfour_guide_seen_v1";

const boardEl = document.getElementById("board");
const previewRowEl = document.getElementById("preview-row");
const statusEl = document.getElementById("status");
const statusTextEl = document.getElementById("status-text");
const statusDiscEl = document.querySelector(".status-disc");

const scoreWinsEl = document.getElementById("score-wins");
const scoreDrawsEl = document.getElementById("score-draws");
const scoreLossesEl = document.getElementById("score-losses");
const scoreWinLabelEl = document.getElementById("score-win-label");
const scoreLossLabelEl = document.getElementById("score-loss-label");

const modeAiBtn = document.getElementById("mode-ai");
const modePvpBtn = document.getElementById("mode-pvp");
const difficultySwitchEl = document.getElementById("difficulty-switch");
const diffBtns = document.querySelectorAll(".diff-btn");
const startP1Btn = document.getElementById("start-p1");
const startP2Btn = document.getElementById("start-p2");

const hintBtn = document.getElementById("hint-btn");
const undoBtn = document.getElementById("undo-btn");
const resetBtn = document.getElementById("reset-btn");

const soundBtn = document.getElementById("sound-btn");
const helpBtn = document.getElementById("help-btn");
const guideModalEl = document.getElementById("guide-modal");
const closeGuideBtn = document.getElementById("close-guide-btn");
const confettiCanvas = document.getElementById("confetti-canvas");

let board = [];
let moveHistory = [];
let currentPlayer = RED;
let gameMode = "ai";        // "ai" | "pvp"
let difficulty = "medium";  // "easy" | "medium" | "hard"
let starter = "p1";         // "p1" (Red/You) | "p2" (Yellow/Computer)
let gameOver = false;
let isBusy = false;
let hoveredCol = null;
let pendingTimer = null;
let workerRequestId = 0;
let aiWorker = null;

/* ---------- Web Audio Sound Engine (Zero External Files) ---------- */

const SoundFX = (() => {
    let ctx = null;
    let muted = false;

    function getCtx() {
        if (muted) return null;
        if (!ctx) {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (AudioCtx) ctx = new AudioCtx();
        }
        if (ctx && ctx.state === "suspended") ctx.resume();
        return ctx;
    }

    function tone(freq, duration, type = "sine", volume = 0.14, delay = 0, slideTo = null) {
        const audio = getCtx();
        if (!audio) return;

        const now = audio.currentTime + delay;
        const osc = audio.createOscillator();
        const gain = audio.createGain();

        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (slideTo) {
            osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
        }

        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(volume, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

        osc.connect(gain);
        gain.connect(audio.destination);
        osc.start(now);
        osc.stop(now + duration + 0.02);
    }

    return {
        toggleMute() {
            muted = !muted;
            return muted;
        },
        playClick() {
            tone(520, 0.05, "triangle", 0.08, 0, 680);
        },
        playDrop(row, dropMs) {
            // Soft whoosh on release + bouncy clack when landing
            tone(320, 0.11, "sine", 0.06, 0, 140);
            const landSec = (dropMs * 0.58) / 1000;
            const basePitch = 150 + (ROWS - row) * 18;
            tone(basePitch, 0.09, "triangle", 0.18, landSec, basePitch * 0.65);
            tone(basePitch * 1.15, 0.06, "triangle", 0.09, landSec + 0.12, basePitch * 0.8);
        },
        playHint() {
            tone(587, 0.11, "sine", 0.1, 0);
            tone(880, 0.16, "sine", 0.11, 0.09);
        },
        playWin() {
            const notes = [523.25, 659.25, 783.99, 1046.5];
            notes.forEach((n, i) => tone(n, 0.24, "triangle", 0.14, i * 0.09));
        },
        playLoss() {
            tone(340, 0.18, "sawtooth", 0.08, 0, 260);
            tone(250, 0.28, "sawtooth", 0.08, 0.16, 165);
        },
        playDraw() {
            tone(440, 0.14, "sine", 0.1, 0);
            tone(440, 0.2, "sine", 0.1, 0.16);
        },
    };
})();

/* ---------- Confetti Burst (Canvas) ---------- */

let confettiAnimId = null;

function launchConfetti() {
    const ctx = confettiCanvas.getContext("2d");
    if (!ctx) return;

    cancelAnimationFrame(confettiAnimId);
    confettiCanvas.width = window.innerWidth;
    confettiCanvas.height = window.innerHeight;

    const colors = ["#ff3b58", "#ffc82c", "#ffffff", "#19c37d", "#ff7a90"];
    const pieces = Array.from({ length: 110 }, () => {
        const angle = Math.random() * Math.PI * 2;
        const speed = 4 + Math.random() * 9;
        return {
            x: confettiCanvas.width / 2 + (Math.random() - 0.5) * 140,
            y: confettiCanvas.height * 0.35,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 6,
            w: 7 + Math.random() * 6,
            h: 4 + Math.random() * 5,
            color: colors[Math.floor(Math.random() * colors.length)],
            rot: Math.random() * 360,
            vRot: (Math.random() - 0.5) * 12,
            life: 1,
        };
    });

    function frame() {
        ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        let alive = false;

        for (const p of pieces) {
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.24; // gravity
            p.vx *= 0.99;
            p.rot += p.vRot;
            p.life -= 0.01;

            if (p.life > 0 && p.y < confettiCanvas.height + 20) {
                alive = true;
                ctx.save();
                ctx.globalAlpha = Math.max(0, p.life);
                ctx.translate(p.x, p.y);
                ctx.rotate((p.rot * Math.PI) / 180);
                ctx.fillStyle = p.color;
                ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                ctx.restore();
            }
        }

        if (alive) {
            confettiAnimId = requestAnimationFrame(frame);
        } else {
            ctx.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
        }
    }

    frame();
}

/* ---------- Scoreboard (localStorage) ---------- */

function loadScores() {
    try {
        const saved = JSON.parse(localStorage.getItem(SCORE_STORAGE_KEY));
        if (saved && saved.ai && saved.pvp) return saved;
    } catch {
        // Ignore storage errors
    }
    return {
        ai: { wins: 0, losses: 0, draws: 0 },
        pvp: { wins: 0, losses: 0, draws: 0 },
    };
}

let scores = loadScores();

function saveScores() {
    try {
        localStorage.setItem(SCORE_STORAGE_KEY, JSON.stringify(scores));
    } catch {
        // Ignore storage errors
    }
}

function renderScoreboard() {
    const bucket = scores[gameMode];
    scoreWinsEl.textContent = bucket.wins;
    scoreDrawsEl.textContent = bucket.draws;
    scoreLossesEl.textContent = bucket.losses;

    if (gameMode === "ai") {
        scoreWinLabelEl.textContent = "Wins";
        scoreLossLabelEl.textContent = "Losses";
    } else {
        scoreWinLabelEl.textContent = "P1 Wins";
        scoreLossLabelEl.textContent = "P2 Wins";
    }
}

function recordResult(result) {
    if (result === "win") scores[gameMode].wins++;
    else if (result === "loss") scores[gameMode].losses++;
    else if (result === "draw") scores[gameMode].draws++;
    saveScores();
    renderScoreboard();
}

/* ---------- Web Worker: Minimax with Alpha-Beta Pruning ---------- */

const AI_WORKER_SOURCE = `
  const ROWS = 6;
  const COLS = 7;
  const EMPTY = 0;
  const HUMAN = 1;
  const AI = 2;
  const WIN_SCORE = 1000000;
  const COL_ORDER = [3, 2, 4, 1, 5, 0, 6];

  function getValidCols(grid) {
    const valid = [];
    for (let i = 0; i < COL_ORDER.length; i++) {
      const c = COL_ORDER[i];
      if (grid[c] === EMPTY) valid.push(c);
    }
    return valid;
  }

  function getDropRow(grid, col) {
    for (let r = ROWS - 1; r >= 0; r--) {
      if (grid[r * COLS + col] === EMPTY) return r;
    }
    return -1;
  }

  function hasFour(grid, player) {
    for (let r = 0; r < ROWS; r++) {
      const rowOffset = r * COLS;
      for (let c = 0; c <= COLS - 4; c++) {
        const i = rowOffset + c;
        if (
          grid[i] === player &&
          grid[i + 1] === player &&
          grid[i + 2] === player &&
          grid[i + 3] === player
        ) return true;
      }
    }
    for (let c = 0; c < COLS; c++) {
      for (let r = 0; r <= ROWS - 4; r++) {
        const i = r * COLS + c;
        if (
          grid[i] === player &&
          grid[i + 7] === player &&
          grid[i + 14] === player &&
          grid[i + 21] === player
        ) return true;
      }
    }
    for (let r = 0; r <= ROWS - 4; r++) {
      for (let c = 0; c <= COLS - 4; c++) {
        const i = r * COLS + c;
        if (
          grid[i] === player &&
          grid[i + 8] === player &&
          grid[i + 16] === player &&
          grid[i + 24] === player
        ) return true;
      }
    }
    for (let r = 0; r <= ROWS - 4; r++) {
      for (let c = 3; c < COLS; c++) {
        const i = r * COLS + c;
        if (
          grid[i] === player &&
          grid[i + 6] === player &&
          grid[i + 12] === player &&
          grid[i + 18] === player
        ) return true;
      }
    }
    return false;
  }

  function scoreWindow(a, b, c, d) {
    let aiCount = 0;
    let humanCount = 0;

    if (a === AI) aiCount++; else if (a === HUMAN) humanCount++;
    if (b === AI) aiCount++; else if (b === HUMAN) humanCount++;
    if (c === AI) aiCount++; else if (c === HUMAN) humanCount++;
    if (d === AI) aiCount++; else if (d === HUMAN) humanCount++;

    if (aiCount > 0 && humanCount > 0) return 0;

    if (aiCount === 4) return 10000;
    if (aiCount === 3) return 14;
    if (aiCount === 2) return 4;
    if (aiCount === 1) return 1;

    if (humanCount === 4) return -10000;
    if (humanCount === 3) return -16;
    if (humanCount === 2) return -4;
    if (humanCount === 1) return -1;

    return 0;
  }

  function evaluateBoard(grid) {
    let score = 0;

    for (let r = 0; r < ROWS; r++) {
      const base = r * COLS;
      const center = grid[base + 3];
      if (center === AI) score += 6;
      else if (center === HUMAN) score -= 6;

      const leftMid = grid[base + 2];
      if (leftMid === AI) score += 2;
      else if (leftMid === HUMAN) score -= 2;

      const rightMid = grid[base + 4];
      if (rightMid === AI) score += 2;
      else if (rightMid === HUMAN) score -= 2;
    }

    for (let r = 0; r < ROWS; r++) {
      const base = r * COLS;
      for (let c = 0; c <= COLS - 4; c++) {
        const i = base + c;
        score += scoreWindow(grid[i], grid[i + 1], grid[i + 2], grid[i + 3]);
      }
    }

    for (let c = 0; c < COLS; c++) {
      for (let r = 0; r <= ROWS - 4; r++) {
        const i = r * COLS + c;
        score += scoreWindow(grid[i], grid[i + 7], grid[i + 14], grid[i + 21]);
      }
    }

    for (let r = 0; r <= ROWS - 4; r++) {
      for (let c = 0; c <= COLS - 4; c++) {
        const i = r * COLS + c;
        score += scoreWindow(grid[i], grid[i + 8], grid[i + 16], grid[i + 24]);
      }
    }

    for (let r = 0; r <= ROWS - 4; r++) {
      for (let c = 3; c < COLS; c++) {
        const i = r * COLS + c;
        score += scoreWindow(grid[i], grid[i + 6], grid[i + 12], grid[i + 18]);
      }
    }

    return score;
  }

  function minimax(grid, depth, alpha, beta, maximizing) {
    if (hasFour(grid, AI)) return WIN_SCORE + depth;
    if (hasFour(grid, HUMAN)) return -WIN_SCORE - depth;

    const validCols = getValidCols(grid);
    if (validCols.length === 0) return 0;
    if (depth === 0) return evaluateBoard(grid);

    if (maximizing) {
      let best = -Infinity;
      for (let i = 0; i < validCols.length; i++) {
        const col = validCols[i];
        const row = getDropRow(grid, col);
        const idx = row * COLS + col;

        grid[idx] = AI;
        const val = minimax(grid, depth - 1, alpha, beta, false);
        grid[idx] = EMPTY;

        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (let i = 0; i < validCols.length; i++) {
        const col = validCols[i];
        const row = getDropRow(grid, col);
        const idx = row * COLS + col;

        grid[idx] = HUMAN;
        const val = minimax(grid, depth - 1, alpha, beta, true);
        grid[idx] = EMPTY;

        if (val < best) best = val;
        if (best < beta) beta = best;
        if (alpha >= beta) break;
      }
      return best;
    }
  }

  function pickBestMove(grid, difficulty, isHint) {
    const validCols = getValidCols(grid);
    if (validCols.length === 0) return -1;

    if (!isHint && difficulty === "easy" && Math.random() < 0.35) {
      return validCols[Math.floor(Math.random() * validCols.length)];
    }

    const depthMap = { easy: 2, medium: 4, hard: 7 };
    const depth = isHint ? 5 : (depthMap[difficulty] || 4);

    for (let i = 0; i < validCols.length; i++) {
      const col = validCols[i];
      const row = getDropRow(grid, col);
      const idx = row * COLS + col;
      grid[idx] = AI;
      const winsNow = hasFour(grid, AI);
      grid[idx] = EMPTY;
      if (winsNow) return col;
    }

    let bestScore = -Infinity;
    let bestCol = validCols[0];
    let alpha = -Infinity;
    const beta = Infinity;

    for (let i = 0; i < validCols.length; i++) {
      const col = validCols[i];
      const row = getDropRow(grid, col);
      const idx = row * COLS + col;

      grid[idx] = AI;
      const score = minimax(grid, depth - 1, alpha, beta, false);
      grid[idx] = EMPTY;

      if (score > bestScore) {
        bestScore = score;
        bestCol = col;
      }
      if (bestScore > alpha) alpha = bestScore;
    }

    return bestCol;
  }

  self.onmessage = function (e) {
    const { requestId, type, flatBoard, difficulty, forPlayer } = e.data;
    const grid = new Int8Array(flatBoard);

    if (forPlayer === HUMAN) {
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === HUMAN) grid[i] = AI;
        else if (grid[i] === AI) grid[i] = HUMAN;
      }
    }

    const col = pickBestMove(grid, difficulty, type === "hint");
    self.postMessage({ requestId, type, col });
  };
`;

const workerBlobUrl = URL.createObjectURL(
    new Blob([AI_WORKER_SOURCE], { type: "application/javascript" })
);

function createAiWorker() {
    if (aiWorker) aiWorker.terminate();
    aiWorker = new Worker(workerBlobUrl);
    aiWorker.onmessage = handleWorkerMessage;
}

function handleWorkerMessage(e) {
    const { requestId, type, col } = e.data;
    if (requestId !== workerRequestId || gameOver) return;

    if (type === "hint") {
        setBusy(false);
        SoundFX.playHint();
        showHintColumn(col);
        return;
    }

    const aiRow = getAvailableRow(board, col);
    if (aiRow !== -1) {
        playMove(aiRow, col, YELLOW);
    } else {
        setBusy(false);
    }
}

function buildFlatBoard() {
    const flatBoard = new Int8Array(ROWS * COLS);
    for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
            flatBoard[r * COLS + c] = board[r][c];
        }
    }
    return flatBoard;
}

function requestAiMove() {
    workerRequestId++;
    const thisRequestId = workerRequestId;
    const flatBoard = buildFlatBoard();

    pendingTimer = setTimeout(() => {
        if (thisRequestId !== workerRequestId || gameOver) return;
        aiWorker.postMessage(
            {
                requestId: thisRequestId,
                type: "ai",
                flatBoard: flatBoard.buffer,
                difficulty,
                forPlayer: YELLOW,
            },
            [flatBoard.buffer]
        );
    }, 240);
}

function requestHint() {
    if (gameOver || isBusy) return;
    if (gameMode === "ai" && currentPlayer === YELLOW) return;

    clearHintHighlight();
    setBusy(true);
    workerRequestId++;
    const thisRequestId = workerRequestId;
    const flatBoard = buildFlatBoard();

    aiWorker.postMessage(
        {
            requestId: thisRequestId,
            type: "hint",
            flatBoard: flatBoard.buffer,
            difficulty,
            forPlayer: currentPlayer,
        },
        [flatBoard.buffer]
    );
}

/* ---------- Core Game Logic ---------- */

function initGame() {
    clearTimeout(pendingTimer);
    pendingTimer = null;
    workerRequestId++;
    createAiWorker();

    board = Array.from({ length: ROWS }, () => Array(COLS).fill(EMPTY));
    moveHistory = [];
    currentPlayer = starter === "p1" ? RED : YELLOW;
    gameOver = false;
    isBusy = false;
    hoveredCol = null;

    boardEl.classList.remove("locked");
    statusEl.classList.remove("thinking");

    previewRowEl.innerHTML = "";
    for (let c = 0; c < COLS; c++) {
        const slot = document.createElement("div");
        slot.className = "preview-slot";
        const disc = document.createElement("div");
        disc.className = "preview-disc";
        disc.dataset.col = c;
        slot.appendChild(disc);
        previewRowEl.appendChild(slot);
    }

    boardEl.innerHTML = "";
    for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
            const cell = document.createElement("div");
            cell.className = "cell";
            cell.dataset.row = r;
            cell.dataset.col = c;
            cell.setAttribute("role", "gridcell");
            cell.addEventListener("click", () => handleColumnInput(c));
            cell.addEventListener("mouseenter", () => setHoveredColumn(c));
            cell.addEventListener("mouseleave", () => clearHoveredColumn(c));
            boardEl.appendChild(cell);
        }
    }

    updateStatus();
    updateActionButtons();

    // If Computer starts, trigger its opening move immediately
    if (gameMode === "ai" && currentPlayer === YELLOW) {
        setBusy(true);
        statusEl.classList.add("thinking");
        requestAiMove();
    }
}

function setBusy(busy) {
    isBusy = busy;
    boardEl.classList.toggle("locked", busy);
    updateActionButtons();
    if (busy) {
        hidePreviewAndHighlight();
    } else if (hoveredCol !== null && !gameOver) {
        renderPreviewAndHighlight(hoveredCol);
    }
}

function updateActionButtons() {
    const isAiTurn = gameMode === "ai" && currentPlayer === YELLOW;
    const minUndoMoves = gameMode === "ai" && starter === "p2" ? 2 : 1;
    hintBtn.disabled = isBusy || gameOver || isAiTurn;
    undoBtn.disabled = isBusy || moveHistory.length < minUndoMoves || isAiTurn;
}

function setHoveredColumn(col) {
    hoveredCol = col;
    if (gameOver || isBusy) return;
    if (gameMode === "ai" && currentPlayer === YELLOW) return;
    renderPreviewAndHighlight(col);
}

function clearHoveredColumn(col) {
    if (hoveredCol === col) hoveredCol = null;
    hidePreviewAndHighlight();
}

function renderPreviewAndHighlight(col) {
    hidePreviewAndHighlight();
    if (getAvailableRow(board, col) === -1) return;

    boardEl.querySelectorAll(`.cell[data-col="${col}"]`).forEach((cell) => {
        cell.classList.add("col-hover");
    });

    const previewDisc = previewRowEl.querySelector(`.preview-disc[data-col="${col}"]`);
    if (previewDisc) {
        previewDisc.className = `preview-disc ${currentPlayer === RED ? "red" : "yellow"} visible`;
    }
}

function hidePreviewAndHighlight() {
    boardEl.querySelectorAll(".cell.col-hover").forEach((cell) => {
        cell.classList.remove("col-hover");
    });
    previewRowEl.querySelectorAll(".preview-disc.visible").forEach((disc) => {
        disc.classList.remove("visible");
    });
}

function showHintColumn(col) {
    clearHintHighlight();
    if (col < 0 || getAvailableRow(board, col) === -1) return;

    boardEl.querySelectorAll(`.cell[data-col="${col}"]`).forEach((cell) => {
        cell.classList.add("col-hint");
    });

    const previewDisc = previewRowEl.querySelector(`.preview-disc[data-col="${col}"]`);
    if (previewDisc) {
        previewDisc.className = `preview-disc ${currentPlayer === RED ? "red" : "yellow"} visible`;
    }
}

function clearHintHighlight() {
    boardEl.querySelectorAll(".cell.col-hint").forEach((cell) => {
        cell.classList.remove("col-hint");
    });
}

function getAvailableRow(grid, col) {
    for (let r = ROWS - 1; r >= 0; r--) {
        if (grid[r][col] === EMPTY) return r;
    }
    return -1;
}

function handleColumnInput(col) {
    if (gameOver || isBusy) return;
    if (gameMode === "ai" && currentPlayer === YELLOW) return;

    const row = getAvailableRow(board, col);
    if (row === -1) return;

    clearHintHighlight();
    playMove(row, col, currentPlayer);
}

function playMove(row, col, player) {
    board[row][col] = player;
    moveHistory.push({ row, col, player });
    statusEl.classList.remove("thinking");
    setBusy(true);

    const dropMs = renderDisc(row, col, player);
    SoundFX.playDrop(row, dropMs);

    pendingTimer = setTimeout(() => {
        const winningCells = getWinningCells(board, player);
        if (winningCells) {
            gameOver = true;
            setBusy(false);
            markWinningDiscs(winningCells);
            showWinner(player);
            recordResult(player === RED ? "win" : "loss");

            if (gameMode === "pvp" || player === RED) {
                SoundFX.playWin();
                launchConfetti();
            } else {
                SoundFX.playLoss();
            }
            return;
        }

        if (isBoardFull(board)) {
            gameOver = true;
            setBusy(false);
            showDraw();
            recordResult("draw");
            SoundFX.playDraw();
            return;
        }

        currentPlayer = player === RED ? YELLOW : RED;
        updateStatus();

        if (gameMode === "ai" && currentPlayer === YELLOW) {
            statusEl.classList.add("thinking");
            updateActionButtons();
            requestAiMove();
        } else {
            setBusy(false);
        }
    }, dropMs);
}

function undoMove() {
    if (isBusy || moveHistory.length === 0) return;

    SoundFX.playClick();
    clearHintHighlight();
    boardEl.querySelectorAll(".disc.win").forEach((d) => d.classList.remove("win"));
    gameOver = false;
    statusEl.classList.remove("thinking");

    let stepsToUndo = 1;
    if (gameMode === "ai") {
        const lastMove = moveHistory[moveHistory.length - 1];
        if (lastMove.player === YELLOW && moveHistory.length >= 2) {
            stepsToUndo = 2;
        }
    }

    for (let i = 0; i < stepsToUndo; i++) {
        const move = moveHistory.pop();
        if (!move) break;
        board[move.row][move.col] = EMPTY;
        const cell = boardEl.querySelector(`.cell[data-row="${move.row}"][data-col="${move.col}"]`);
        if (cell) cell.innerHTML = "";
        currentPlayer = move.player;
    }

    updateStatus();
    updateActionButtons();
}

function renderDisc(row, col, player) {
    const cell = boardEl.querySelector(`.cell[data-row="${row}"][data-col="${col}"]`);
    const disc = document.createElement("div");
    disc.className = `disc ${player === RED ? "red" : "yellow"}`;

    const dropRows = row + 1;
    const dropMs = Math.round((0.32 + dropRows * 0.06) * 1000);
    disc.style.setProperty("--drop-start", `${-dropRows * 120}%`);
    disc.style.setProperty("--drop-duration", `${dropMs}ms`);

    cell.appendChild(disc);
    return dropMs;
}

function markWinningDiscs(cells) {
    cells.forEach(([r, c]) => {
        const disc = boardEl.querySelector(`.cell[data-row="${r}"][data-col="${c}"] .disc`);
        if (disc) disc.classList.add("win");
    });
}

function updateStatus() {
    const isRed = currentPlayer === RED;
    statusDiscEl.className = `status-disc ${isRed ? "red" : "yellow"}`;

    if (gameMode === "ai") {
        statusTextEl.textContent = isRed ? "Your turn (Red)" : "Computer is thinking...";
    } else {
        statusTextEl.textContent = isRed ? "Player 1's turn (Red)" : "Player 2's turn (Yellow)";
    }
}

function showWinner(player) {
    const isRed = player === RED;
    statusEl.classList.remove("thinking");
    statusDiscEl.className = `status-disc ${isRed ? "red" : "yellow"}`;

    if (gameMode === "ai") {
        statusTextEl.textContent = isRed
            ? "Awesome! You connected four and beat the AI!"
            : "Good try! The Computer got four this time.";
    } else {
        statusTextEl.textContent = isRed
            ? "Nice! Player 1 (Red) wins the round!"
            : "Nice! Player 2 (Yellow) wins the round!";
    }
}

function showDraw() {
    statusEl.classList.remove("thinking");
    statusDiscEl.className = "status-disc draw";
    statusTextEl.textContent = "What a close match! It's a draw.";
}

function isBoardFull(grid) {
    return grid[0].every((cell) => cell !== EMPTY);
}

function getWinningCells(grid, player) {
    const directions = [
        [0, 1],
        [1, 0],
        [1, 1],
        [1, -1],
    ];

    for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
            if (grid[r][c] !== player) continue;

            for (const [dr, dc] of directions) {
                const line = [[r, c]];
                for (let step = 1; step < 4; step++) {
                    const nr = r + dr * step;
                    const nc = c + dc * step;
                    if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS || grid[nr][nc] !== player) {
                        break;
                    }
                    line.push([nr, nc]);
                }
                if (line.length === 4) return line;
            }
        }
    }
    return null;
}

/* ---------- Welcome Guide Modal ---------- */

function openGuide() {
    guideModalEl.classList.remove("hidden");
}

function closeGuide() {
    guideModalEl.classList.add("hidden");
    try {
        localStorage.setItem(GUIDE_STORAGE_KEY, "1");
    } catch {
        // Ignore storage errors
    }
}

function checkFirstVisitGuide() {
    try {
        if (!localStorage.getItem(GUIDE_STORAGE_KEY)) {
            openGuide();
        }
    } catch {
        openGuide();
    }
}

/* ---------- Controls & Keyboard (1–7) ---------- */

function updateStarterLabels() {
    if (gameMode === "ai") {
        startP1Btn.textContent = "You";
        startP2Btn.textContent = "Computer";
    } else {
        startP1Btn.textContent = "P1 (Red)";
        startP2Btn.textContent = "P2 (Yellow)";
    }
}

function setMode(mode) {
    if (gameMode === mode) return;
    SoundFX.playClick();
    gameMode = mode;
    modeAiBtn.classList.toggle("active", mode === "ai");
    modePvpBtn.classList.toggle("active", mode === "pvp");
    difficultySwitchEl.classList.toggle("hidden", mode !== "ai");
    updateStarterLabels();
    renderScoreboard();
    initGame();
}

function setDifficulty(level) {
    if (difficulty === level) return;
    SoundFX.playClick();
    difficulty = level;
    diffBtns.forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.level === level);
    });
    initGame();
}

function setStarter(who) {
    if (starter === who) return;
    SoundFX.playClick();
    starter = who;
    startP1Btn.classList.toggle("active", who === "p1");
    startP2Btn.classList.toggle("active", who === "p2");
    initGame();
}

modeAiBtn.addEventListener("click", () => setMode("ai"));
modePvpBtn.addEventListener("click", () => setMode("pvp"));
diffBtns.forEach((btn) => {
    btn.addEventListener("click", () => setDifficulty(btn.dataset.level));
});
startP1Btn.addEventListener("click", () => setStarter("p1"));
startP2Btn.addEventListener("click", () => setStarter("p2"));

hintBtn.addEventListener("click", requestHint);
undoBtn.addEventListener("click", undoMove);
resetBtn.addEventListener("click", () => {
    SoundFX.playClick();
    initGame();
});

soundBtn.addEventListener("click", () => {
    const isMuted = SoundFX.toggleMute();
    soundBtn.textContent = isMuted ? "🔇" : "🔊";
    soundBtn.title = isMuted ? "Sound Off" : "Sound On";
    if (!isMuted) SoundFX.playClick();
});

helpBtn.addEventListener("click", () => {
    SoundFX.playClick();
    openGuide();
});
closeGuideBtn.addEventListener("click", () => {
    SoundFX.playClick();
    closeGuide();
});
guideModalEl.addEventListener("click", (e) => {
    if (e.target === guideModalEl) closeGuide();
});

document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !guideModalEl.classList.contains("hidden")) {
        closeGuide();
        return;
    }
    if (!guideModalEl.classList.contains("hidden")) return;

    if (e.key >= "1" && e.key <= "7") {
        handleColumnInput(Number(e.key) - 1);
    }
});

updateStarterLabels();
renderScoreboard();
initGame();
checkFirstVisitGuide();