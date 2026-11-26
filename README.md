# Gestão Financeira ERP — Moçambique (PGC-NIRF)

Multi-company corporate financial management and QuickBooks-style accounting system built for **Primeway Invest e Logística** and **Edunova Moçambique**, using **Meticais (MZN)**, **PGC-NIRF** double-entry bookkeeping, AP/AR invoicing, bank reconciliation, and official **DRE / Balancete / Invoice PDF & CSV** exports with Company Name & NUIT headers.

---

## Tech Stack
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite
- **Backend**: Node.js, Express, TypeScript (`tsx`)
- **Database**: PostgreSQL (**Supabase** ready) with Drizzle ORM (`NUMERIC(19,4)` precision)

---

## 1. Upload to GitHub

After downloading and unzipping the project on your computer:

```bash
git init
git add .
git commit -m "Initial commit: Mozambique PGC-NIRF Financial ERP"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

> `.gitignore` is already configured to keep `.env`, `node_modules/`, `dist/`, and `firebase-applet-config.json` out of your repository so no credentials are exposed.

---

## 2. Connect to Supabase (PostgreSQL)

1. Go to [Supabase](https://supabase.com) and create a new project.
2. In your Supabase project, click **Connect** (or go to **Project Settings → Database → Connection String → URI**).
3. Copy the **Transaction pooler** (port `6543`) or **Session pooler / Direct** (port `5432`) connection URI and replace `[YOUR-PASSWORD]` with your database password.
4. Copy `.env.example` to `.env` in your project root and paste your Supabase URI:

```bash
cp .env.example .env
```

Edit `.env`:
```env
DATABASE_URL="postgresql://postgres.<PROJECT_REF>:<YOUR_DB_PASSWORD>@aws-0-eu-west-2.pooler.supabase.com:6543/postgres"
DB_SSL="true"
PORT="3000"
```

---

## 3. Create the Database Tables in Supabase

Choose **either** method:

### Option A — Supabase SQL Editor (Fastest)
1. Open your Supabase Dashboard → **SQL Editor** → **New query**.
2. Paste the contents of [`supabase/schema.sql`](./supabase/schema.sql) and click **Run**.

### Option B — Drizzle CLI
```bash
npm install
npm run db:push
```

> On first app launch, the server automatically seeds the **structural PGC-NIRF Chart of Accounts**, **Cost Centers**, **Accounting Periods**, and **Bank Account templates** (with **zero** balances and **zero** demo transactions).

---

## 4. Run Locally

```bash
npm install
npm run dev
```

Open **http://localhost:3000** in your browser.  
Verify your Supabase connection at **http://localhost:3000/api/health** (should return `{"status":"ok","database":"connected"}`).

Run unit tests:
```bash
npm test
```

---

## 5. Deploy to Production (Render / Railway / Fly.io / Cloud Run)

Because this app serves both the Express API and the React frontend from `server.ts`:

- **Build command**: `npm install && npm run build`
- **Start command**: `npm start`
- **Environment variables**:
  - `DATABASE_URL` = your Supabase PostgreSQL URI
  - `DB_SSL` = `true`
  - `NODE_ENV` = `production`
  - *(Optional)* `FIREBASE_PROJECT_ID` & `VITE_FIREBASE_*` if you want Google Sign-In enabled.
