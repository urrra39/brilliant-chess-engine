import { Chess } from "chess.js";

const ASSET_URLS = {
  backdrop: "/generated-assets/diamond_velvet_backdrop.webp",
  lapis: "/generated-assets/lapis_square_texture.webp",
  opal: "/generated-assets/opal_square_texture.webp",
  whitePieces: "/generated-assets/white_diamond_chess_pieces-transparent.webp",
  blackPieces: "/generated-assets/black_diamond_chess_pieces-transparent.webp",
  effects: "/generated-assets/crystal_chess_effects-transparent.webp",
};

const FRAME_URLS = {
  whitePieces: "/generated-assets/white_diamond_chess_pieces-transparent.frames.json",
  blackPieces: "/generated-assets/black_diamond_chess_pieces-transparent.frames.json",
  effects: "/generated-assets/crystal_chess_effects-transparent.frames.json",
};

const STOCKFISH_VERSION = "Stockfish 18";
const STOCKFISH_WORKER = "/stockfish/stockfish-18-lite-single.js";
const PIECE_NAMES = {
  k: "king",
  q: "queen",
  r: "rook",
  b: "bishop",
  n: "knight",
  p: "pawn",
};

export function createGame({ mount, sdk, ready, tweaks, assets }) {
  let shell;
  let canvas;
  let ctx;
  let resizeObserver;
  let raf = 0;
  let cleanup = () => {};
  let destroyEngine = () => {};
  const unsubscribers = [];

  const config = {
    engineDepth: clampNumber(tweaks?.get?.("engineDepth"), 16, 4, 20),
    engineMoveMs: clampNumber(tweaks?.get?.("engineMoveMs"), 1600, 200, 5000),
    effectIntensity: clampNumber(tweaks?.get?.("effectIntensity"), 1, 0.35, 1.8),
  };

  const game = {
    chess: new Chess(),
    loaded: false,
    started: false,
    engineReady: false,
    adviceThinking: false,
    gameOver: false,
    submitted: false,
    boardFlipped: false,
    orientation: "white",
    selected: null,
    legalMoves: [],
    adviceMove: null,
    adviceText: "Best move loading…",
    lastMove: null,
    drag: null,
    pointer: null,
    message: "Loading crystal board…",
    subMessage: "Preparing Stockfish 18",
    resultText: "",
    bestScore: 0,
    engineInfo: "",
    loadError: "",
    images: {},
    frames: {},
    layout: { width: 0, height: 0, boardX: 0, boardY: 0, boardSize: 0, cell: 0 },
    particles: [],
    animations: [],
    ripples: [],
    selectedAt: 0,
    startedAt: 0,
    adviceAt: 0,
    victoryAt: 0,
  };

  let engine = null;
  let requestSerial = 0;
  const ui = {};

  return {
    start() {
      shell = document.createElement("section");
      shell.className = "diamond-chess-shell";
      shell.innerHTML = `
        <canvas class="diamond-canvas" aria-label="Brilliant Chess Engine board"></canvas>
        <div class="top-hud" aria-live="polite">
          <div class="side-card player-card">
            <span class="gem-dot white-dot"></span>
            <div>
              <strong>WHITE</strong>
              <small>Player</small>
            </div>
          </div>
          <div class="status-card">
            <strong data-role="status">Loading…</strong>
            <small data-role="substatus">Stockfish starting</small>
          </div>
          <div class="side-card black-card">
            <span class="gem-dot black-dot"></span>
            <div>
              <strong>BLACK</strong>
              <small>Player</small>
            </div>
          </div>
        </div>
        <div class="bottom-bar">
          <button type="button" data-action="new">New</button>
          <button type="button" data-action="undo">Undo</button>
          <button type="button" data-action="flip">Flip</button>
        </div>
        <div class="start-overlay" data-role="startOverlay">
          <div class="start-prompt">
            <span class="prompt-kicker" data-role="promptKicker">Loading engine and art</span>
            <strong data-role="promptTitle">Two-player diamond chess</strong>
            <span data-role="promptText">${STOCKFISH_VERSION} shows the best move automatically</span>
            <button type="button" data-role="startButton" disabled>Loading…</button>
          </div>
        </div>
      `;

      canvas = shell.querySelector("canvas");
      ctx = canvas.getContext("2d");
      Object.assign(ui, {
        status: shell.querySelector('[data-role="status"]'),
        statusCard: shell.querySelector(".status-card"),
        substatus: shell.querySelector('[data-role="substatus"]'),
        overlay: shell.querySelector('[data-role="startOverlay"]'),
        startButton: shell.querySelector('[data-role="startButton"]'),
        promptKicker: shell.querySelector('[data-role="promptKicker"]'),
        promptTitle: shell.querySelector('[data-role="promptTitle"]'),
        promptText: shell.querySelector('[data-role="promptText"]'),
        newButton: shell.querySelector('[data-action="new"]'),
        undoButton: shell.querySelector('[data-action="undo"]'),
        flipButton: shell.querySelector('[data-action="flip"]'),
      });

      mount.replaceChildren(shell);
      wireTweaks();
      wireEvents();
      resizeObserver = new ResizeObserver(resizeCanvas);
      resizeObserver.observe(shell);
      resizeCanvas();
      loadBestScore();
      const assetPromise = loadRequiredAssets();
      const enginePromise = bootEngine();
      Promise.all([assetPromise, enginePromise])
        .then(() => {
          game.loaded = true;
          game.message = `${STOCKFISH_VERSION} ready`;
          game.subMessage = "Local two-player · auto best moves";
          updateOverlay();
          updateUi();
        })
        .catch((error) => {
          game.loadError = error instanceof Error ? error.message : String(error);
          game.message = "Could not load engine";
          game.subMessage = "Refresh to try again";
          updateOverlay();
          updateUi();
        });

      raf = requestAnimationFrame(renderLoop);

      cleanup = () => {
        cancelAnimationFrame(raf);
        resizeObserver?.disconnect();
        unsubscribers.splice(0).forEach((unsubscribe) => unsubscribe?.());
        destroyEngine();
        mount.replaceChildren();
      };
    },
    destroy() {
      cleanup();
      cleanup = () => {};
    },
    sdk,
    ready,
    tweaks,
    assets,
  };

  function wireTweaks() {
    if (!tweaks?.subscribe) return;
    unsubscribers.push(
      tweaks.subscribe("engineDepth", (value) => {
        config.engineDepth = clampNumber(value, config.engineDepth, 4, 20);
      }),
      tweaks.subscribe("engineMoveMs", (value) => {
        config.engineMoveMs = clampNumber(value, config.engineMoveMs, 200, 5000);
      }),
      tweaks.subscribe("effectIntensity", (value) => {
        config.effectIntensity = clampNumber(value, config.effectIntensity, 0.35, 1.8);
      }),
    );
  }

  function wireEvents() {
    ui.startButton.addEventListener("click", startFromOverlay);
    ui.newButton.addEventListener("click", resetGame);
    ui.undoButton.addEventListener("click", undoPair);
    ui.flipButton.addEventListener("click", () => {
      game.boardFlipped = !game.boardFlipped;
      game.orientation = game.boardFlipped ? "black" : "white";
    });

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", cancelDrag);
  }

  async function loadRequiredAssets() {
    const [backdrop, lapis, opal, whitePieces, blackPieces, effects, whiteFrames, blackFrames, effectFrames] = await Promise.all([
      loadImage(assetUrl("DIAMOND_VELVET_BACKDROP", ASSET_URLS.backdrop)),
      loadImage(assetUrl("LAPIS_SQUARE_TEXTURE", ASSET_URLS.lapis)),
      loadImage(assetUrl("OPAL_SQUARE_TEXTURE", ASSET_URLS.opal)),
      loadImage(assetUrl("WHITE_DIAMOND_CHESS_PIECES", ASSET_URLS.whitePieces)),
      loadImage(assetUrl("BLACK_DIAMOND_CHESS_PIECES", ASSET_URLS.blackPieces)),
      loadImage(assetUrl("CRYSTAL_CHESS_EFFECTS", ASSET_URLS.effects)),
      loadJson(FRAME_URLS.whitePieces),
      loadJson(FRAME_URLS.blackPieces),
      loadJson(FRAME_URLS.effects),
    ]);

    game.images = { backdrop, lapis, opal, whitePieces, blackPieces, effects };
    game.frames = {
      whitePieces: indexFrames(whiteFrames.frames),
      blackPieces: indexFrames(blackFrames.frames),
      effects: indexFrames(effectFrames.frames),
    };
  }

  async function bootEngine() {
    engine = new StockfishClient((line) => {
      if (line.startsWith("info depth")) {
        const depth = line.match(/depth\s+(\d+)/)?.[1];
        const score = line.match(/score\s+(cp|mate)\s+(-?\d+)/);
        game.engineInfo = depth ? `Depth ${depth}${score ? ` · ${score[1]} ${score[2]}` : ""}` : "";
        updateUi();
      }
    });
    destroyEngine = () => engine?.destroy();
    await engine.ready;
    game.engineReady = true;
  }

  function assetUrl(id, fallback) {
    return assets?.get?.(id) || fallback;
  }

  function updateOverlay() {
    if (!ui.overlay || game.started) return;
    if (game.loadError) {
      ui.promptKicker.textContent = "Engine load failed";
      ui.promptTitle.textContent = "Stockfish unavailable";
      ui.promptText.textContent = "The diamond board loaded, but the engine could not start.";
      ui.startButton.textContent = "Refresh needed";
      ui.startButton.disabled = true;
      return;
    }
    if (!game.loaded) {
      ui.promptKicker.textContent = "Loading crystal board";
      ui.promptTitle.textContent = "Brilliant Chess Engine";
      ui.promptText.textContent = "Preparing Stockfish best-move advisor";
      ui.startButton.textContent = "Loading…";
      ui.startButton.disabled = true;
      return;
    }
    ui.promptKicker.textContent = `${STOCKFISH_VERSION} ready`;
    ui.promptTitle.textContent = "Local two-player";
    ui.promptText.textContent = "Both sides are yours. Best moves appear automatically.";
    ui.startButton.textContent = "Start";
    ui.startButton.disabled = false;
  }

  function startFromOverlay() {
    if (!game.loaded || game.started || game.loadError) return;
    game.started = true;
    game.startedAt = performance.now();
    closeOverlay();
    game.message = "White to move";
    game.subMessage = "Best move appears in cyan";
    pulseHaptic(20);
    scheduleAdvice();
    updateUi();
  }

  function resetGame() {
    game.chess = new Chess();
    game.started = true;
    game.startedAt = performance.now();
    game.gameOver = false;
    game.submitted = false;
    game.adviceThinking = false;
    game.selected = null;
    game.legalMoves = [];
    game.adviceMove = null;
    game.adviceText = "Best move loading…";
    game.lastMove = null;
    game.resultText = "";
    game.animations = [];
    game.ripples = [];
    game.particles = [];
    game.victoryAt = 0;
    ui.statusCard?.classList.remove("victory");
    game.message = "White to move";
    game.subMessage = "Fresh local two-player board";
    closeOverlay();
    requestSerial += 1;
    engine?.stop();
    updateUi();
    scheduleAdvice();
    pulseHaptic(15);
  }

  function closeOverlay() {
    if (ui.overlay.hidden) return;
    ui.overlay.classList.add("closing");
    window.setTimeout(() => {
      ui.overlay.hidden = true;
      ui.overlay.classList.remove("closing");
    }, 260);
  }

  function onPointerDown(event) {
    if (!canPlayerAct()) return;
    const point = pointerPoint(event);
    const square = pointToSquare(point.x, point.y);
    game.pointer = point;
    if (!square) return;

    if (game.selected && isLegalTarget(square)) {
      attemptPlayerMove(game.selected, square);
      return;
    }

    const piece = game.chess.get(square);
    if (piece?.color === game.chess.turn()) {
      selectSquare(square);
      game.drag = { from: square, x: point.x, y: point.y, moved: false, pointerId: event.pointerId };
      canvas.setPointerCapture?.(event.pointerId);
    } else {
      clearSelection();
    }
  }

  function onPointerMove(event) {
    if (!game.drag) return;
    const point = pointerPoint(event);
    game.pointer = point;
    game.drag.x = point.x;
    game.drag.y = point.y;
    const { x, y } = squareCenter(game.drag.from);
    if (Math.hypot(point.x - x, point.y - y) > game.layout.cell * 0.18) {
      game.drag.moved = true;
    }
  }

  function onPointerUp(event) {
    if (!game.drag) return;
    const drag = game.drag;
    const point = pointerPoint(event);
    const target = pointToSquare(point.x, point.y);
    canvas.releasePointerCapture?.(drag.pointerId);
    game.drag = null;
    game.pointer = null;
    if (target && target !== drag.from && isLegalMove(drag.from, target)) {
      attemptPlayerMove(drag.from, target);
    }
  }

  function cancelDrag() {
    game.drag = null;
    game.pointer = null;
  }

  function canPlayerAct() {
    return game.started && game.loaded && !game.gameOver;
  }

  function selectSquare(square) {
    game.selected = square;
    game.selectedAt = performance.now();
    game.legalMoves = game.chess.moves({ square, verbose: true });
    game.message = `${colorName(game.chess.turn())}: ${square.toUpperCase()} selected`;
    game.subMessage = `${game.legalMoves.length} legal move${game.legalMoves.length === 1 ? "" : "s"}`;
    pulseHaptic(8);
    updateUi();
  }

  function clearSelection() {
    game.selected = null;
    game.legalMoves = [];
    updateUi();
  }

  function isLegalTarget(square) {
    return game.legalMoves.some((move) => move.to === square);
  }

  function isLegalMove(from, to) {
    return game.chess.moves({ square: from, verbose: true }).some((move) => move.to === to);
  }

  function attemptPlayerMove(from, to) {
    if (!canPlayerAct() || !isLegalMove(from, to)) return false;
    const move = game.chess.move({ from, to, promotion: promotionFor(from, to) });
    if (!move) return false;
    afterMove(move);
    if (!game.gameOver) scheduleAdvice();
    return true;
  }

  function promotionFor(from, to) {
    const piece = game.chess.get(from);
    if (piece?.type === "p" && (to.endsWith("8") || to.endsWith("1"))) return "q";
    return undefined;
  }

  function afterMove(move) {
    game.selected = null;
    game.legalMoves = [];
    game.adviceMove = null;
    game.lastMove = { from: move.from, to: move.to, at: performance.now(), color: move.color };
    queueMoveAnimations(move);
    game.message = `${colorName(move.color)} played ${move.san}`;
    game.subMessage = `${colorName(game.chess.turn())} to move · ${materialText()}`;
    pulseHaptic(move.captured ? 35 : 12);
    updateGameOver();
    updateUi();
  }

  async function scheduleAdvice() {
    if (!engine || game.gameOver || !game.started) return;
    const requestId = ++requestSerial;
    engine.stop();
    game.adviceThinking = true;
    game.engineInfo = "";
    game.adviceText = `Calculating for ${colorName(game.chess.turn())}…`;
    updateUi();
    try {
      const bestMove = await engine.bestMove(game.chess.fen(), {
        depth: config.engineDepth,
        moveMs: config.engineMoveMs,
      });
      if (requestId !== requestSerial) return;
      game.adviceThinking = false;
      if (!bestMove || bestMove === "(none)" || game.gameOver) return;
      const advice = moveToAdvice(bestMove);
      game.adviceMove = advice;
      game.adviceAt = performance.now();
      game.adviceText = advice ? `Best for ${colorName(advice.color)}: ${advice.from.toUpperCase()}→${advice.to.toUpperCase()}${advice.san ? ` (${advice.san})` : ""}` : "No legal best move";
      game.message = `${colorName(game.chess.turn())} to move`;
      game.subMessage = game.adviceText;
      updateUi();
    } catch {
      if (requestId !== requestSerial) return;
      game.adviceThinking = false;
      game.adviceText = "Best move paused";
      updateUi();
    }
  }

  function moveToAdvice(uci) {
    const from = uci.slice(0, 2);
    const to = uci.slice(2, 4);
    const promotion = uci[4] || "q";
    const legal = game.chess.moves({ verbose: true }).find((move) => move.from === from && move.to === to && (!move.promotion || move.promotion === promotion));
    if (!legal) return { from, to, color: game.chess.turn(), san: "" };
    return { from, to, color: legal.color, san: legal.san };
  }

  function undoPair() {
    if (game.adviceThinking) requestSerial += 1;
    engine?.stop();
    const history = game.chess.history();
    if (history.length === 0) return;
    game.chess.undo();
    game.gameOver = false;
    game.submitted = false;
    game.selected = null;
    game.legalMoves = [];
    game.adviceMove = null;
    game.lastMove = null;
    game.animations = [];
    game.ripples = [];
    game.victoryAt = 0;
    ui.statusCard?.classList.remove("victory");
    game.message = "Last move undone";
    game.subMessage = `${colorName(game.chess.turn())} to move`;
    pulseHaptic(18);
    updateUi();
    scheduleAdvice();
  }

  function updateGameOver() {
    if (!game.chess.isGameOver()) return;
    game.gameOver = true;
    game.adviceThinking = false;
    if (game.chess.isCheckmate()) {
      const winner = game.chess.turn() === "b" ? "White" : "Black";
      game.resultText = `${winner} checkmates`;
      celebrateWin();
    } else if (game.chess.isDraw()) {
      game.resultText = "Draw — flawless facets";
    } else {
      game.resultText = "Game over";
    }
    game.message = game.resultText;
    game.subMessage = `Score ${scorePosition()}`;
    submitScore(scorePosition());
  }

  async function submitScore(score) {
    if (game.submitted || !Number.isFinite(score)) return;
    game.submitted = true;
    const bestScore = Math.max(game.bestScore, score);
    game.bestScore = bestScore;
    try {
      await sdk?.gameState?.save?.({ version: 1, bestScore });
    } catch {
      // Save is best-effort; the game keeps running if persistence fails.
    }
    try {
      await sdk?.leaderboard?.submit?.(score);
    } catch {
      // Leaderboards are best-effort in preview/local play.
    }
    updateUi();
  }

  async function loadBestScore() {
    try {
      const saved = await sdk?.gameState?.load?.();
      if (saved?.version === 1 && Number.isFinite(saved.bestScore)) {
        game.bestScore = saved.bestScore;
        updateUi();
      }
    } catch {
      game.bestScore = 0;
    }
  }

  function scorePosition() {
    const ply = game.chess.history().length;
    let base = 120 + materialBalance() * 18 - ply;
    if (game.chess.isCheckmate()) base = game.chess.turn() === "b" ? 1200 - ply : 40 + materialBalance() * 8;
    else if (game.chess.isDraw()) base = 450 + Math.max(0, materialBalance() * 8);
    return Math.max(0, Math.round(base));
  }

  function updateUi() {
    if (!ui.status) return;
    ui.status.textContent = game.adviceThinking ? game.adviceText : game.message;
    ui.substatus.textContent = game.adviceThinking && game.engineInfo ? game.engineInfo : `${game.subMessage}${game.bestScore ? ` · Best ${game.bestScore}` : ""}`;
    ui.undoButton.disabled = game.chess.history().length === 0;
    ui.newButton.disabled = !game.loaded;
    updateOverlay();
  }

  function resizeCanvas() {
    if (!canvas || !shell) return;
    const rect = shell.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    game.layout.width = rect.width;
    game.layout.height = rect.height;
    computeBoardLayout();
  }

  function computeBoardLayout() {
    const { width, height } = game.layout;
    const boardSize = Math.floor(Math.min(width * 0.9, height * 0.66, 680));
    game.layout.boardSize = Math.max(220, boardSize);
    game.layout.cell = game.layout.boardSize / 8;
    game.layout.boardX = Math.floor((width - game.layout.boardSize) / 2);
    game.layout.boardY = Math.floor(clamp((height - game.layout.boardSize) * 0.4, 64, height - game.layout.boardSize - 92));
  }

  function renderLoop(now) {
    render(now);
    raf = requestAnimationFrame(renderLoop);
  }

  function render(now) {
    if (!ctx) return;
    const { width, height } = game.layout;
    ctx.clearRect(0, 0, width, height);
    if (game.loaded) drawCoverImageOnContext(ctx, game.images.backdrop, 0, 0, width, height);
    else drawLoadingBackdrop(width, height, now);
    drawBackdropVignette(width, height);
    if (game.loaded) {
      drawBoard(now);
      drawParticles(now);
      drawRipples(now);
    }
  }

  function drawLoadingBackdrop(width, height, now) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, "#071019");
    gradient.addColorStop(0.55, "#101820");
    gradient.addColorStop(1, "#03070c");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 0.28 + Math.sin(now / 420) * 0.08;
    ctx.fillStyle = "#d9f7ff";
    ctx.beginPath();
    ctx.arc(width * 0.78, height * 0.18, 38, 0, Math.PI * 2);
    ctx.arc(width * 0.12, height * 0.68, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawBackdropVignette(width, height) {
    const gradient = ctx.createRadialGradient(width / 2, height * 0.45, width * 0.15, width / 2, height * 0.45, width * 0.72);
    gradient.addColorStop(0, "rgba(10, 18, 29, 0)");
    gradient.addColorStop(1, "rgba(0, 0, 0, 0.58)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }

  function drawBoard(now) {
    const { boardX, boardY, boardSize, cell } = game.layout;
    if (!boardSize) return;

    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.82)";
    ctx.shadowBlur = 24 + 6 * Math.sin(now / 900);
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = "rgba(3, 9, 13, .44)";
    roundRect(ctx, boardX - 11, boardY - 11, boardSize + 22, boardSize + 22, 5);
    ctx.fill();
    ctx.restore();

    const sheen = now / 5200;
    const frameCx = boardX + boardSize / 2;
    const frameCy = boardY + boardSize / 2;
    const frameRadius = boardSize * 0.72;
    const frameGradient = ctx.createLinearGradient(
      frameCx - Math.cos(sheen) * frameRadius,
      frameCy - Math.sin(sheen) * frameRadius,
      frameCx + Math.cos(sheen) * frameRadius,
      frameCy + Math.sin(sheen) * frameRadius,
    );
    frameGradient.addColorStop(0, "#ffffff");
    frameGradient.addColorStop(0.18, "#8a94a6");
    frameGradient.addColorStop(0.5, "#e9f0fb");
    frameGradient.addColorStop(0.78, "#5f6b7d");
    frameGradient.addColorStop(1, "#f7fbff");
    ctx.fillStyle = frameGradient;
    ctx.fillRect(boardX - 5, boardY - 5, boardSize + 10, boardSize + 10);
    ctx.fillStyle = "#10151d";
    ctx.fillRect(boardX - 2, boardY - 2, boardSize + 4, boardSize + 4);

    drawSquares(now);
    drawHighlights(now);
    drawPieces(now);
    drawCoordinates(now);
    drawBoardSparkles(now);
    drawAmbientTwinkles(now);
  }

  function drawSquares(now) {
    const { boardX, boardY, cell } = game.layout;
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const square = displayToSquare(row, col);
        // Standard chess coloring: a1 is dark, so queens start on their own color.
        const isLight = (fileIndex(square[0]) + Number(square[1])) % 2 === 0;
        const img = isLight ? game.images.opal : game.images.lapis;
        const x = boardX + col * cell;
        const y = boardY + row * cell;
        const wave = game.startedAt ? easeOutCubic(clamp((now - game.startedAt - (row + col) * 42) / 460, 0, 1)) : 1;
        ctx.save();
        ctx.globalAlpha = wave;
        drawTextureSquare(img, x, y, cell, row, col);
        ctx.strokeStyle = `rgba(214, 228, 248, ${0.5 * wave})`;
        ctx.lineWidth = Math.max(1, cell * 0.018);
        ctx.strokeRect(x + 0.5, y + 0.5, cell - 1, cell - 1);
        if (wave > 0 && wave < 1) {
          ctx.globalAlpha = Math.sin(wave * Math.PI) * 0.5;
          ctx.fillStyle = "#eaf3ff";
          ctx.fillRect(x, y, cell, cell);
        }
        ctx.restore();
      }
    }
  }

  function drawTextureSquare(img, x, y, size, row, col) {
    if (!img) return;
    const sx = (row * 97 + col * 31) % Math.max(1, img.naturalWidth - 512);
    const sy = (col * 113 + row * 43) % Math.max(1, img.naturalHeight - 512);
    ctx.drawImage(img, sx, sy, Math.min(512, img.naturalWidth), Math.min(512, img.naturalHeight), x, y, size, size);
  }

  function drawHighlights(now) {
    const { cell } = game.layout;
    if (game.lastMove) {
      const settle = easeOutCubic(clamp((now - game.lastMove.at) / 320, 0, 1));
      const breathe = 0.82 + 0.18 * Math.sin(now / 460);
      [game.lastMove.from, game.lastMove.to].forEach((square) => fillSquare(square, `rgba(148, 202, 255, ${0.26 * settle * breathe})`));
    }

    if (game.selected) {
      const appear = easeOutCubic(clamp((now - game.selectedAt) / 180, 0, 1));
      const haloPulse = 1 + 0.035 * Math.sin(now / 300);
      drawEffect("select_halo", game.selected, cell * 1.12 * haloPulse, (0.72 + 0.13 * Math.sin(now / 300)) * appear * config.effectIntensity);
      game.legalMoves.forEach((move, index) => {
        const targetPiece = game.chess.get(move.to);
        const pop = easeOutCubic(clamp((now - game.selectedAt - index * 26) / 220, 0, 1));
        const twinkle = 0.85 + 0.15 * Math.sin(now / 260 + index * 1.7);
        drawEffect(targetPiece ? "capture_burst" : "legal_glint", move.to, (targetPiece ? cell * 0.95 : cell * 0.74) * (0.7 + 0.3 * pop), (targetPiece ? 0.66 : 0.52) * pop * twinkle * config.effectIntensity);
      });
    }
    if (game.adviceMove) {
      const appear = easeOutCubic(clamp((now - game.adviceAt) / 240, 0, 1));
      const advicePulse = 0.78 + 0.22 * Math.sin(now / 300);
      fillSquare(game.adviceMove.from, `rgba(158, 16, 38, ${0.16 * appear * advicePulse})`);
      fillSquare(game.adviceMove.to, `rgba(158, 16, 38, ${0.27 * appear * advicePulse})`);
      drawAdviceArrow(game.adviceMove, appear, now);
    }
    if (game.chess.inCheck()) {
      const kingSquare = findKing(game.chess.turn());
      if (kingSquare) drawEffect("check_aura", kingSquare, cell * (1.14 + 0.05 * Math.sin(now / 230)), (0.72 + 0.2 * Math.sin(now / 230)) * config.effectIntensity);
    }
  }

  function drawAdviceArrow(move, appear, now) {
    const from = squareCenter(move.from);
    const to = squareCenter(move.to);
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const startX = from.x + Math.cos(angle) * game.layout.cell * 0.22;
    const startY = from.y + Math.sin(angle) * game.layout.cell * 0.22;
    const endX = to.x - Math.cos(angle) * game.layout.cell * 0.24;
    const endY = to.y - Math.sin(angle) * game.layout.cell * 0.24;
    const pulse = 0.82 + 0.18 * Math.sin(now / 240);
    ctx.save();
    ctx.globalAlpha = 0.88 * appear * pulse;
    ctx.strokeStyle = "#8f0a1e";
    ctx.fillStyle = "#8f0a1e";
    ctx.shadowColor = "rgba(186, 12, 38, .95)";
    ctx.shadowBlur = game.layout.cell * (0.16 + 0.06 * Math.sin(now / 240));
    ctx.lineWidth = Math.max(4, game.layout.cell * 0.085);
    ctx.lineCap = "round";
    const dash = Math.max(8, game.layout.cell * 0.24);
    ctx.setLineDash([dash, dash * 0.55]);
    ctx.lineDashOffset = -((now / 22) % (dash * 1.55));
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.55 * appear * pulse;
    ctx.strokeStyle = "#e2314f";
    ctx.lineWidth = Math.max(2, game.layout.cell * 0.035);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.stroke();
    ctx.globalAlpha = 0.9 * appear * pulse;
    ctx.fillStyle = "#8f0a1e";
    const head = game.layout.cell * (0.22 + 0.02 * Math.sin(now / 240));
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(to.x - Math.cos(angle - 0.62) * head, to.y - Math.sin(angle - 0.62) * head);
    ctx.lineTo(to.x - Math.cos(angle + 0.62) * head, to.y - Math.sin(angle + 0.62) * head);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "#e2314f";
    ctx.lineWidth = Math.max(1.5, game.layout.cell * 0.02);
    ctx.stroke();
    ctx.restore();
  }

  function drawAmbientTwinkles(now) {
    if (!game.started) return;
    const { boardX, boardY, cell } = game.layout;
    if (!cell) return;
    ctx.save();
    for (let k = 0; k < 10; k += 1) {
      const period = 1300 + k * 217;
      const cycle = Math.floor(now / period + k * 0.5);
      const p = (now / period + k * 0.5) % 1;
      const s1 = Math.sin(cycle * 12.9898 + k * 78.233) * 43758.5453;
      const rand = s1 - Math.floor(s1);
      const s2 = Math.sin(cycle * 39.346 + k * 11.135) * 24634.6345;
      const rand2 = s2 - Math.floor(s2);
      const alpha = Math.sin(p * Math.PI) ** 2 * 0.5;
      if (alpha < 0.04) continue;
      const x = boardX + cell * 8 * ((rand * 13.37) % 1);
      const y = boardY + cell * 8 * ((rand2 * 7.91) % 1);
      const r = cell * (0.03 + 0.05 * rand2);
      ctx.globalAlpha = alpha * config.effectIntensity;
      ctx.strokeStyle = "#f2f8ff";
      ctx.lineWidth = Math.max(1, cell * 0.014);
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r);
      ctx.lineTo(x, y + r);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawPieces(now) {
    const hidden = new Set();
    for (const anim of game.animations) {
      hidden.add(anim.kind === "slide" ? anim.to : anim.square);
    }
    const board = game.chess.board();
    for (let rankRow = 0; rankRow < 8; rankRow += 1) {
      for (let file = 0; file < 8; file += 1) {
        const piece = board[rankRow][file];
        if (!piece) continue;
        const square = `${"abcdefgh"[file]}${8 - rankRow}`;
        if (game.drag?.from === square || hidden.has(square)) continue;
        drawPiece(piece, square, now, 1);
      }
    }
    drawMoveAnimations(now);
    if (game.drag) {
      const piece = game.chess.get(game.drag.from);
      if (piece) drawPieceAt(piece, game.drag.x, game.drag.y, game.layout.cell, now, 0.92);
    }
  }

  function drawPiece(piece, square, now, alpha) {
    // Pieces rest perfectly still and level on their squares.
    const { x, y } = squareCenter(square);
    let appear = 1;
    if (game.startedAt) {
      const delay = 420 + (fileIndex(square[0]) + Number(square[1])) * 36;
      appear = easeOutCubic(clamp((now - game.startedAt - delay) / 400, 0, 1));
    }
    if (appear <= 0) return;
    if (appear < 1) {
      drawEffect("legal_glint", square, game.layout.cell * (1.05 - 0.35 * appear), 0.55 * (1 - appear) * config.effectIntensity);
    }
    drawPieceAt(piece, x, y, game.layout.cell * (0.55 + 0.45 * appear), now, alpha * appear);
  }

  function drawPieceAt(piece, centerX, centerY, cell, now, alpha) {
    const img = piece.color === "w" ? game.images.whitePieces : game.images.blackPieces;
    const frames = piece.color === "w" ? game.frames.whitePieces : game.frames.blackPieces;
    const frame = frames?.[PIECE_NAMES[piece.type]];
    if (!img || !frame) return;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.shadowColor = piece.color === "w" ? "rgba(245, 255, 255, .5)" : "rgba(97, 194, 255, .45)";
    ctx.shadowBlur = cell * 0.08;
    drawFrameCentered(ctx, img, frame, centerX, centerY + cell * 0.02, cell * 0.76);
    ctx.restore();
  }

  function drawCoordinates(now) {
    const { boardX, boardY, boardSize, cell } = game.layout;
    ctx.save();
    const coordAppear = game.startedAt ? easeOutCubic(clamp((now - game.startedAt - 880) / 520, 0, 1)) : 1;
    ctx.fillStyle = "#dce8fa";
    ctx.globalAlpha = 0.9 * coordAppear;
    ctx.font = `700 ${clamp(cell * 0.2, 9, 15)}px ui-sans-serif, system-ui`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const files = game.orientation === "white" ? "abcdefgh" : "hgfedcba";
    const ranks = game.orientation === "white" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
    for (let i = 0; i < 8; i += 1) {
      ctx.fillText(files[i], boardX + cell * (i + 0.5), boardY - cell * 0.16);
      ctx.fillText(files[i], boardX + cell * (i + 0.5), boardY + boardSize + cell * 0.18);
      ctx.fillText(String(ranks[i]), boardX - cell * 0.16, boardY + cell * (i + 0.5));
      ctx.fillText(String(ranks[i]), boardX + boardSize + cell * 0.16, boardY + cell * (i + 0.5));
    }
    ctx.restore();
  }

  function drawBoardSparkles(now) {
    const { boardX, boardY, boardSize, cell } = game.layout;
    const points = [
      [boardX - cell * 0.08, boardY + boardSize + cell * 0.06],
      [boardX - cell * 0.05, boardY - cell * 0.08],
      [boardX + boardSize + cell * 0.04, boardY + boardSize * 0.98],
    ];
    ctx.save();
    ctx.strokeStyle = "rgba(236, 246, 255, .85)";
    ctx.lineWidth = 1.1;
    ctx.shadowColor = "rgba(214, 236, 255, .8)";
    ctx.shadowBlur = 8;
    for (const [x, y] of points) {
      const s = cell * (0.08 + Math.sin(now / 700 + x) * 0.015);
      ctx.beginPath();
      ctx.moveTo(x - s, y);
      ctx.lineTo(x + s, y);
      ctx.moveTo(x, y - s);
      ctx.lineTo(x, y + s);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawParticles(now) {
    game.particles = game.particles.filter((particle) => now - particle.at < particle.life);
    for (const particle of game.particles) {
      if (now < particle.at) continue;
      const t = (now - particle.at) / particle.life;
      const x = particle.x + particle.vx * t;
      const y = particle.y + particle.vy * t + t * t * 16;
      ctx.globalAlpha = (1 - t) * config.effectIntensity;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(x, y, particle.size * (1 - t * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function queueMoveAnimations(move) {
    const now = performance.now();
    const from = squareCenter(move.from);
    const to = squareCenter(move.to);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const duration = clamp(150 + (distance / Math.max(1, game.layout.cell)) * 40, 170, 320);
    game.animations.push({
      kind: "slide",
      piece: { type: move.promotion || move.piece, color: move.color },
      from: move.from,
      to: move.to,
      start: now,
      duration,
    });
    if (move.captured) {
      const capturedSquare = move.flags.includes("e") ? `${move.to[0]}${move.from[1]}` : move.to;
      game.animations.push({
        kind: "fade",
        piece: { type: move.captured, color: move.color === "w" ? "b" : "w" },
        square: capturedSquare,
        start: now,
        duration: 190,
      });
      rippleAt(move.to, "196, 226, 255");
      softBurstAt(move.to, move.color === "w" ? "#f4f9ff" : "#9fe6ff");
    }
    if (move.flags.includes("k") || move.flags.includes("q")) {
      const rank = move.from[1];
      const rookFrom = move.flags.includes("k") ? `h${rank}` : `a${rank}`;
      const rookTo = move.flags.includes("k") ? `f${rank}` : `d${rank}`;
      game.animations.push({
        kind: "slide",
        piece: { type: "r", color: move.color },
        from: rookFrom,
        to: rookTo,
        start: now + 70,
        duration: 250,
      });
    }
    if (move.san.includes("+")) {
      const kingSquare = findKing(game.chess.turn());
      if (kingSquare) rippleAt(kingSquare, "255, 123, 138");
    }
  }

  function drawMoveAnimations(now) {
    if (game.animations.length === 0) return;
    game.animations = game.animations.filter((anim) => now - anim.start < anim.duration);
    for (const anim of game.animations) {
      const t = clamp((now - anim.start) / anim.duration, 0, 1);
      if (anim.kind === "fade") {
        const center = squareCenter(anim.square);
        drawPieceAt(anim.piece, center.x, center.y, game.layout.cell, now, 1 - easeOutCubic(t));
        continue;
      }
      const from = squareCenter(anim.from);
      const to = squareCenter(anim.to);
      const eased = easeInOutCubic(t);
      drawPieceAt(anim.piece, from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased, game.layout.cell, now, 1);
    }
  }

  function rippleAt(square, rgb) {
    const center = squareCenter(square);
    game.ripples.push({ x: center.x, y: center.y, start: performance.now(), duration: 520, rgb });
  }

  function drawRipples(now) {
    if (game.ripples.length === 0) return;
    game.ripples = game.ripples.filter((ripple) => now - ripple.start < ripple.duration);
    const { cell } = game.layout;
    for (const ripple of game.ripples) {
      const t = easeOutCubic(clamp((now - ripple.start) / ripple.duration, 0, 1));
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.strokeStyle = `rgba(${ripple.rgb}, ${(1 - t) * 0.5 * config.effectIntensity})`;
      ctx.lineWidth = Math.max(1.5, cell * 0.05 * (1 - t * 0.6));
      ctx.beginPath();
      ctx.arc(ripple.x, ripple.y, cell * (0.28 + t * 0.85), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function softBurstAt(square, color) {
    const center = squareCenter(square);
    for (let i = 0; i < 10; i += 1) {
      const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.4;
      const speed = game.layout.cell * (0.22 + Math.random() * 0.24);
      game.particles.push({
        x: center.x,
        y: center.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        at: performance.now(),
        life: 380 + Math.random() * 180,
        size: 1.4 + Math.random() * 1.8,
        color,
      });
    }
  }

  function celebrateWin() {
    if (game.victoryAt) return;
    game.victoryAt = performance.now();
    ui.statusCard?.classList.add("victory");
    const { boardX, boardY, boardSize } = game.layout;
    for (let i = 0; i < 26; i += 1) {
      game.particles.push({
        x: boardX + Math.random() * boardSize,
        y: boardY + boardSize * (0.7 + Math.random() * 0.28),
        vx: (Math.random() - 0.5) * boardSize * 0.05,
        vy: -boardSize * (0.1 + Math.random() * 0.13),
        at: performance.now() + Math.random() * 900,
        life: 1500 + Math.random() * 900,
        size: 1.5 + Math.random() * 2.1,
        color: i % 2 ? "#eaf4ff" : "#9be9ff",
      });
    }
  }

  function drawEffect(name, square, size, alpha) {
    const frame = game.frames.effects?.[name];
    const img = game.images.effects;
    if (!frame || !img) return;
    const center = squareCenter(square);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = Math.min(1, alpha);
    drawFrameCentered(ctx, img, frame, center.x, center.y, size);
    ctx.restore();
  }

  function fillSquare(square, color) {
    const rect = squareRect(square);
    ctx.fillStyle = color;
    ctx.fillRect(rect.x, rect.y, rect.size, rect.size);
  }

  function pointToSquare(x, y) {
    const { boardX, boardY, boardSize, cell } = game.layout;
    if (x < boardX || y < boardY || x > boardX + boardSize || y > boardY + boardSize) return null;
    const col = Math.min(7, Math.max(0, Math.floor((x - boardX) / cell)));
    const row = Math.min(7, Math.max(0, Math.floor((y - boardY) / cell)));
    return displayToSquare(row, col);
  }

  function displayToSquare(row, col) {
    const file = game.orientation === "white" ? col : 7 - col;
    const rank = game.orientation === "white" ? 8 - row : row + 1;
    return `${"abcdefgh"[file]}${rank}`;
  }

  function squareToDisplay(square) {
    const file = fileIndex(square[0]);
    const rank = Number(square[1]);
    return game.orientation === "white"
      ? { row: 8 - rank, col: file }
      : { row: rank - 1, col: 7 - file };
  }

  function squareRect(square) {
    const display = squareToDisplay(square);
    const { boardX, boardY, cell } = game.layout;
    return { x: boardX + display.col * cell, y: boardY + display.row * cell, size: cell };
  }

  function squareCenter(square) {
    const rect = squareRect(square);
    return { x: rect.x + rect.size / 2, y: rect.y + rect.size / 2 };
  }

  function pointerPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function findKing(color) {
    for (const file of "abcdefgh") {
      for (let rank = 1; rank <= 8; rank += 1) {
        const square = `${file}${rank}`;
        const piece = game.chess.get(square);
        if (piece?.type === "k" && piece.color === color) return square;
      }
    }
    return null;
  }

  function materialBalance() {
    const values = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    let total = 0;
    for (const row of game.chess.board()) {
      for (const piece of row) {
        if (!piece) continue;
        total += values[piece.type] * (piece.color === "w" ? 1 : -1);
      }
    }
    return total;
  }

  function materialText() {
    const balance = materialBalance();
    if (balance === 0) return "Material even";
    return `${balance > 0 ? "White" : "Black"} +${Math.abs(balance)}`;
  }

  function pulseHaptic(duration) {
    try {
      if (sdk?.device?.haptics?.isSupported?.()) sdk.device.haptics.vibrate(duration);
    } catch {
      // Optional tactile feedback should never interrupt a move.
    }
  }
}

class StockfishClient {
  constructor(onInfo) {
    this.onInfo = onInfo;
    this.current = null;
    this.ready = new Promise((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });

    try {
      this.worker = new Worker(STOCKFISH_WORKER);
      this.worker.addEventListener("message", (event) => this.handleMessage(event.data));
      this.worker.addEventListener("error", (error) => this.fail(error.message || "Stockfish worker error"));
      this.timeout = setTimeout(() => this.fail("Stockfish took too long to start"), 12000);
      this.post("uci");
    } catch (error) {
      this.fail(error instanceof Error ? error.message : String(error));
    }
  }

  handleMessage(data) {
    String(data)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .forEach((line) => this.handleLine(line));
  }

  handleLine(line) {
    if (line === "uciok") {
      this.post("setoption name UCI_LimitStrength value false");
      this.post("setoption name Skill Level value 20");
      this.post("isready");
      return;
    }
    if (line === "readyok") {
      clearTimeout(this.timeout);
      this.resolveReady?.();
      return;
    }
    if (line.startsWith("info ")) this.onInfo?.(line);
    if (line.startsWith("bestmove ") && this.current) {
      const move = line.split(/\s+/)[1];
      const current = this.current;
      this.current = null;
      clearTimeout(current.timeout);
      current.resolve(move);
    }
  }

  async bestMove(fen, { depth, moveMs }) {
    await this.ready;
    if (this.current) throw new Error("Engine already thinking");
    this.post("stop");
    this.post("position fen " + fen);
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.current = null;
        this.post("stop");
        reject(new Error("Stockfish search timed out"));
      }, Math.max(3000, moveMs + 9000));
      this.current = { resolve, reject, timeout };
      this.post(`go depth ${Math.round(depth)} movetime ${Math.round(moveMs)}`);
    });
  }

  stop() {
    this.post("stop");
    if (this.current) {
      clearTimeout(this.current.timeout);
      this.current.reject(new Error("Search stopped"));
      this.current = null;
    }
  }

  post(command) {
    this.worker?.postMessage(command);
  }

  fail(message) {
    clearTimeout(this.timeout);
    this.rejectReady?.(new Error(message));
  }

  destroy() {
    clearTimeout(this.timeout);
    if (this.current) clearTimeout(this.current.timeout);
    this.worker?.terminate();
  }
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load ${url}`));
    img.src = url;
  });
}

async function loadJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Failed to load ${url}`);
  return response.json();
}

function indexFrames(frames = []) {
  return Object.fromEntries(frames.map((frame) => [frame.name, frame]));
}

function drawFrameCentered(context, img, frame, centerX, centerY, targetSourceSize) {
  const source = frame.source;
  const crop = frame.content || source;
  const scale = targetSourceSize / source.w;
  const destX = centerX - (source.w * scale) / 2 + (crop.x - source.x) * scale;
  const destY = centerY - (source.h * scale) / 2 + (crop.y - source.y) * scale;
  context.drawImage(img, crop.x, crop.y, crop.w, crop.h, destX, destY, crop.w * scale, crop.h * scale);
}

function drawCoverImageOnContext(context, img, x, y, width, height) {
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
  const sw = width / scale;
  const sh = height / scale;
  const sx = (img.naturalWidth - sw) / 2;
  const sy = (img.naturalHeight - sh) / 2;
  context.drawImage(img, sx, sy, sw, sh, x, y, width, height);
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function clampNumber(value, fallback, min, max) {
  return clamp(Number.isFinite(Number(value)) ? Number(value) : fallback, min, max);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function fileIndex(file) {
  return file.charCodeAt(0) - 97;
}

function colorName(color) {
  return color === "w" ? "White" : "Black";
}

function roundRect(context, x, y, width, height, radius) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}
