# Reviewer Guide

**Military Asset Management System (MAMS)** - a simple guide to run the project on your own laptop and test it, even if you are not from a programming background.

You do not need to understand the code to follow this guide. Kindly read it once from top to bottom, then follow the steps in order.

---

## 1. What is this project?

MAMS is a web application for managing military equipment across multiple bases. It keeps track of:

- how much equipment is available at each base,
- what has been purchased,
- what is being transferred from one base to another,
- what is given to personnel and returned,
- what has been used up (expenditure),
- and who did what, with a full audit history.

There are three types of users:

| Role | What they can do |
|---|---|
| Admin | Everything, including user management and corrections |
| Base Commander | All operations for the base(s) assigned to them |
| Logistics Officer | Purchases and transfers, but cannot assign or expend equipment |

The application runs on your computer (localhost). Nothing is sent to the internet.

---

## 2. What you need

Please make sure you have:

1. A laptop or desktop with Windows, macOS or Linux.
2. About 10 minutes.
3. Internet connection for the first-time installation only.

You do **not** need to know Git, Docker or databases.

---

## 3. Step-by-step setup

### Step 1 - Install Node.js

Node.js is the engine that runs the application.

1. Go to <https://nodejs.org>.
2. Download the **LTS** installer (version 26 or above).
3. Run the installer and click **Next** / **Continue** with the default options.
4. After installation, **restart your computer** (or at least close and reopen the terminal).

To check it worked, open a terminal and type:

```bash
node --version
```

You should see something like `v26.x.x`. Do not worry about the exact last digits.

> **How to open a terminal?**
> - Windows: press `Start`, type `PowerShell`, and open **Windows PowerShell**.
> - macOS: press `Cmd + Space`, type `Terminal`, and press Enter.

### Step 2 - Install pnpm

`pnpm` is the tool that installs the project's libraries.

```bash
npm install -g pnpm
```

Check it:

```bash
pnpm --version
```

You should see a version number like `12.x.x`.

### Step 3 - Open the project folder

The project folder is the one containing `package.json` and this guide.

**Windows** (adjust the path if your folder is elsewhere):

```powershell
cd D:\Codes\MAS_MAN
```

**macOS / Linux**:

```bash
cd /path/to/MAS_MAN
```

> Tip: you can type `cd ` (with a space), then drag the folder into the terminal window, and press Enter.

### Step 4 - Install the project libraries

```bash
pnpm install
```

This may take a few minutes. You may see some warnings in yellow or red about "peer dependencies" - kindly ignore them, they are not errors.

### Step 5 - Create the settings file

The application needs a small settings file named `.env`.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

**macOS / Linux:**

```bash
cp .env.example .env
```

Now open `.env` in any text editor (for example Notepad on Windows, TextEdit on macOS) and fill the secret.

Generate a secret key by running this command in the terminal:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Copy the long text it prints and paste it after `BETTER_AUTH_SECRET=` in the `.env` file. Save the file.

Your `.env` should look like this (with your own secret):

```text
DATABASE_PATH=./data/dev.db
BETTER_AUTH_SECRET=paste-the-generated-secret-here
BETTER_AUTH_URL=http://localhost:3000
```

> Keep the quotes out. Just paste the value directly after the `=` sign.

### Step 6 - Prepare the database

A database is simply the file where all the records are stored. Create it with:

```bash
pnpm db:migrate
```

Then fill it with sample data:

```bash
pnpm seed
```

You should see messages about bases, equipment, demo accounts and a sample dataset being created.

### Step 7 - Start the application

```bash
pnpm dev
```

Wait until you see a message like `Ready` with `http://localhost:3000`.

Now open your browser and go to:

**<http://localhost:3000>**

You will see the MAMS sign-in page.

> To stop the application later, press `Ctrl + C` in the terminal.

---

## 4. Login details for testing

All three demo accounts use the same development password:

| Role | Email | Password | Base access |
|---|---|---|---|
| Admin | `admin@mams.local` | `DevPassword!2026` | All bases |
| Base Commander | `commander@mams.local` | `DevPassword!2026` | Alpha only |
| Logistics Officer | `logistics@mams.local` | `DevPassword!2026` | Alpha and Bravo |

> These are development accounts only. Never use them in a real deployment.

---

## 5. What to test (checklist)

Kindly test the following, sign in as the role mentioned for each item, and tick as you go.

### A. Sign-in and dashboard

- [ ] Sign in as **Admin**.
- [ ] Open **Dashboard**. You should see the opening balance, closing balance, net movement, assigned assets and expended assets.
- [ ] Change the date range or the base filter. The figures and the list should update.
- [ ] The net movement breakdown (purchases, transfers in, transfers out) should be visible on the same page.

### B. Inventory

- [ ] Open **Inventory**. A table of balances per base and equipment type should appear, with on-hand, assigned and available columns.
- [ ] Open **Ledger** (movement history). Every row should show a date, a movement type and a quantity.
- [ ] As Admin, try an **Adjustment** (for example +5 ammunition) and confirm it. The balance should increase and the action should appear in the ledger.

### C. Purchases

- [ ] Sign in as **Logistics Officer**.
- [ ] Open **Purchases** and click **Record purchase**.
- [ ] Choose a base, a date and one or two equipment lines, then submit.
- [ ] The new purchase should appear in the list, and the inventory of that base should increase.

### D. Transfers

- [ ] As **Logistics Officer**, open **Transfers** and create a new transfer from Alpha to Bravo (for example 10 units of ammunition).
- [ ] Open the transfer. The status should be **Draft**.
- [ ] Click **Dispatch**. The status becomes **Dispatched**, and the stock leaves Alpha.
- [ ] Sign in as Admin (or stay as Logistics, who has both bases) and click **Receive**. The status becomes **Received**, and the stock arrives at Bravo.
- [ ] Confirm that you cannot receive the same transfer twice.

### E. Assignments and expenditures

- [ ] Sign in as **Base Commander**.
- [ ] Open **Assignments** and assign some equipment to a person (name, service number, rank, unit).
- [ ] Open the assignment and return a part of the quantity. The status should become **Partially returned**, and after the full return, **Returned**.
- [ ] Open **Expenditures** and record a small expenditure with a reason. The stock should reduce.

### F. Role restrictions

- [ ] As **Logistics Officer**, open **Assignments**. You should be able to read them, but the assign/return buttons should not be available.
- [ ] As **Base Commander** (Alpha only), try to open a Bravo record directly. You should get a "not found" page - this is correct and intentional, since the system must not reveal other bases' data.
- [ ] As **Logistics Officer**, open **Audit**. You should be denied, because audit is only for Admin and Base Commander.

### G. Administration and audit

- [ ] Sign in as **Admin**.
- [ ] Open **Admin → Users**, create a new user with a role and a base.
- [ ] Open **Admin → Bases** and **Admin → Equipment** to see the master data.
- [ ] Open **Audit**. You should see one entry for every action you performed above, with the user, time and details.

---

## 6. Troubleshooting

| Problem | What to do |
|---|---|
| `node` or `pnpm` is not recognised | Close and reopen the terminal. If it still fails, reinstall Node.js / pnpm and restart the computer. |
| `Port 3000 is already in use` | Another application is using the same port. Close it, or stop any old MAMS terminal with `Ctrl + C`, then run `pnpm dev` again. |
| `Invalid environment configuration` | The `.env` file is missing or incomplete. Repeat Step 5 and make sure `BETTER_AUTH_SECRET` is filled. |
| `DATABASE_PATH: Must be an absolute path in production` | You ran `pnpm start`, which runs in production mode. For local review use `pnpm dev`. If you really want `pnpm start`, set `DATABASE_PATH` in `.env` to the full path of the database file (for example `D:\Codes\MAS_MAN\data\dev.db`). |
| `Cannot find module` | Run `pnpm install` again. |
| The database looks wrong or you forgot the password | Stop the server (`Ctrl + C`), delete the files `data/dev.db`, `data/dev.db-shm` and `data/dev.db-wal`, then run `pnpm db:migrate` and `pnpm seed` again. |
| The page does not open | Check the terminal: the server must still be running. Open <http://localhost:3000> exactly. |
| A command shows a long red error | Do not panic. Read the last 3-4 lines, match it with this table, or share it with the developer. |

---

## 7. Useful notes

- Everything runs on your machine; you can switch off the internet after the first install.
- You can sign out from the account menu in the top-right corner.
- To stop the server, press `Ctrl + C`.
- To restart later: open the terminal, `cd` into the project folder, and run `pnpm dev` again. There is no need to repeat the setup steps.
- More technical details are in `README.md` and `docs/database.md`.

Thank you for reviewing the project. In case anything is unclear, please note the exact step number and the message you saw, and share the same with the developer.
