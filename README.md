# Brilliant Chess Engine

A browser-based crystal chess experience with live **Stockfish 18** analysis, diamond-themed visuals, and smooth two-player local play.

![Brilliant Chess Engine](docs/brilliant-chess-engine-cover.png)

## How to run on your laptop

This game does **not** run from GitHub’s file viewer. Download it to your computer, host it locally, then play.

### 1. Download

```bash
git clone https://github.com/urrra39/brilliant-chess-engine.git
cd brilliant-chess-engine
```

Or download the ZIP from GitHub (**Code → Download ZIP**), extract it, and open the folder on your laptop.

### 2. Install [Node.js](https://nodejs.org/) (LTS)

You need Node.js 20+ on your machine.

### 3. Install dependencies

```bash
npm install
```

### 4. Host and play

**Development (live reload):**

```bash
npm run dev
```

**Production build (recommended):**

```bash
npm run build
npm run preview
```

After the server starts, use the local address shown in your terminal (your laptop hosts the game — nothing is deployed online for you automatically).

**Requirements:** run these commands on your own laptop. The chess engine (Stockfish WASM) needs a local web server; opening `index.html` directly from the folder will not work.

## Features

- Local two-player chess on a crystal-themed board
- Stockfish 18 best-move hints in real time
- Undo, flip board, and new game controls
- Crystal capture effects and velvet backdrop art
- Progress saved in your browser (best score)

## Tech stack

- [Vite](https://vitejs.dev/)
- [chess.js](https://github.com/jhlywa/chess.js)
- [Stockfish](https://stockfishchess.org/) (WASM, in-browser)
- HTML Canvas rendering

## My journey building this

I did not plan to spend five months on a chess game. I started with a simple idea: make chess feel beautiful again — not another flat board in a tab, but something you actually want to sit with.

The first weeks were deceptively easy. Rules worked. Pieces moved. Then reality showed up.

**Month 1–2:** I fought the engine integration. Stockfish in the browser is powerful and picky. Workers, WASM paths, timing, and move validation all had to agree before a single “best move” line felt trustworthy.

**Month 3:** The visuals nearly beat me. I wanted a diamond aesthetic without killing performance — sprite sheets, frame maps, glow effects, and a board that still reads clearly on a phone. Many late nights ended with “almost there” screenshots and a list of bugs for tomorrow.

**Month 4:** UX polish. Drag-and-drop that feels fair. Advice that helps without shouting. Loading states that do not feel broken. Small details — flip, undo, score — that separate a demo from something you would show a friend.

**Month 5:** I stripped everything that did not belong. No platform branding. No dead dependencies. Just the game, the engine, and the art direction I cared about from day one.

Today, **Brilliant Chess Engine** is the result: a project I am proud to ship publicly. It is not perfect — no serious project ever is — but it is mine, it works, and it survived every reason I had to quit along the way.

If you have ever abandoned a side project at week three, I wrote this for you. The win is not only the release. The win is still being here after month five.

## License

MIT — see [LICENSE](LICENSE).

## Author

**Sardorbek** ([@urrra39](https://github.com/urrra39))
