# 🏆 Squad Auction Pro

Squad Auction Pro is a modern **squad builder for sports tournaments**, built with **React 18, TypeScript and Vite**. It works for any team sport (football, cricket, basketball, volleyball and more) and for any community, club, school or office league.  
It gives organisers a single place to configure a tournament, manage teams and the player pool, and then run either a **live points auction** or a **turn-based draft**, with a full-screen projector display for the audience and, in a draft, captains picking from their own phones. Everything runs in the browser: there is no database and no accounts, and the tournament stays on the organiser's computer.

It was built as part of a **community project**, where it has run a local league's live player draft, and it is shared so that any community can run its own.

🔗 **Live app:** [squad-auction-pro.vercel.app](https://squad-auction-pro.vercel.app)

---

## ✨ Features

- ⚙️ **Tournament Wizard** – Set up name, logo, mode (Auction or Draft), team count, squad size, budget and player categories in three steps, and adjust the settings later from the header.
- 👥 **Teams & Player Pool** – Manage teams (name, colour, logo, captain and optional player-card artwork) and players (name, category, base price, photo) with image upload.
- 📥 **CSV Import** – Bulk-add players and teams from a spreadsheet with downloadable templates, validation and a confirm-before-apply summary.
- 🔨 **Live Auction** – Real-time bid caps, tiered bid increments, SOLD confirmation, unsold/demotion handling, undo bid and undo last sale.
- 🔄 **Fair Draft** – Seeded captain draw, seeded order shuffle, snake/balanced pick schedule with a fairness table, open rounds for player pools that do not divide evenly, an on-the-clock pick board with undo and a finalized read-only result.
- 📱 **Captain Phones** – In a draft, each captain gets a private link and makes their own team's picks from a phone. The organiser's screen checks every pick and can always pick by hand.
- 📺 **Live Projector Display** – A second-window viewer that mirrors bidding, sold/unsold scenes, team-branded player cards, the draft board and squads via `BroadcastChannel`.
- 📋 **Squads** – Roster overview per team, with sale correction and return to pool.
- 📜 **Your Own Rules** – Type your tournament rules or upload them (`.docx`, `.txt`, `.md`); they appear in the app's theme next to the optional built-in auction/draft rules and download as a formatted PDF.
- 💾 **Auto-Save & Backup** – Every change persists to `localStorage`; full tournament backup/restore as JSON, and auction or draft results export as CSV/JSON.
- 🎨 **Responsive Dark UI** – CSS Modules with design tokens, keyboard-accessible dialogs and ARIA-labelled controls.

---

## 🧰 Tech Stack

- **Framework:** React 18 (functional components + hooks)
- **Language:** TypeScript 5 (strict mode)
- **Build Tool:** Vite 5
- **Styling:** CSS Modules with CSS custom-property design tokens
- **State & Persistence:** React state in `App.tsx`, synced to `localStorage`
- **Live Viewer:** Browser `BroadcastChannel` API
- **Captain Phones:** Supabase Realtime Broadcast as a message relay (optional, nothing is stored); without it, `BroadcastChannel`
- **PDF Export:** jsPDF (lazy-loaded)
- **Testing & Linting:** Vitest, ESLint

---

## 📁 Project Structure

- **src/components** – One folder per UI component (`.tsx` + `.module.css`): ConfigScreen, SetupTab, AuctionTab, DraftTab, SquadsTab, RulesTab, Header, the live viewer screens, the captain screen, PlayerCard and shared UI
- **src/utils** – Pure logic: auction bid math and validation, draft engine, captain-device rules and transport, rules text and Word-file reader, CSV import, export, backup, formatting and image helpers
- **src/hooks** – `useLocalStorage`, `useToast`, `useBroadcast`, `useLiveViewer`, `useCaptainHost`, `useCaptainClient`, `useFocusTrap` and smaller UI hooks
- **src/constants** – Business constants, storage keys and the balanced draft grid
- **src/types** – Domain, draft, rules, live-viewer and captain-device message types
- **src/context** – Read-only tournament config context
- **src/styles** – Global design tokens and resets
- **src/App.tsx** – Root component holding all application state
- **src/main.tsx** – Entry point; `?mode=live` mounts the projector viewer and `?mode=captain` the captain screen instead of the admin app

---

## 💡 Getting Started

1. Clone the repository
2. Install dependencies with `npm install`
3. Start the development server with `npm run dev`
4. Open `http://localhost:5173` in your browser

Optional: to let captains pick from their own phones over the internet, copy `.env.example` to `.env.local` and add your Supabase project URL and publishable (anon) key. Without them everything still works, and captain links open only in the same browser on the same computer.

Other useful scripts:

- `npm run build` – Type-check and create a production build
- `npm run preview` – Serve the production build locally
- `npm run lint` – Run ESLint
- `npm test` – Run the unit tests

---

## 🎬 How to Use

1. Complete the setup wizard and choose **Auction** or **Draft** mode.
2. In the **Setup** tab, add teams and players manually or via CSV import.
3. In the **Rules** tab, click **Edit Rules** to type or upload your tournament's rules (optional).
4. Click **Open Live Viewer** in the header and move that window to the projector.
5. Run the auction from the **Auction** tab, or the draft from the **Draft** tab. In a draft, turn on **Captain devices** to give each captain their own link.
6. Review rosters in the **Squads** tab and export the auction results as CSV or JSON from there (draft results export from the finished draft screen); save a full backup from the header.

---

## 📌 Note

- The tournament is saved in the organiser's browser (`localStorage`). Export a backup before clearing browser data or moving to another computer.
- The live viewer works on the same device and browser as the admin window: open it there and move the window to the projector or TV.
- Captain links work across devices only when the Supabase keys are set (see Getting Started). The relay only passes messages between the screens.

---

## 📄 License

Released under the [MIT License](LICENSE): free to use, change and share.

---

## 📬 Contact

For queries, please reach out to:  
📧 [faaiz12rahim@gmail.com](mailto:faaiz12rahim@gmail.com)  
🔗 [LinkedIn: faaiz-kadiwal](https://www.linkedin.com/in/faaiz-kadiwal-a872942b9/)

---
