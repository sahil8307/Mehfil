# 🎊 Mehfil — Smart Wedding Seating Planner

<p align="center">
  <strong>Every Guest. Their Perfect Place.</strong>
  <br/>
  An intelligent seating planner designed for large Indian winter weddings.
</p>

<p align="center">
  <a href="https://preview-6mqz--mehfil-gpquzh.amplify.app">🚀 Live Demo</a> •
  <a href="#features">Features</a> •
  <a href="#how-it-works">How It Works</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#getting-started">Getting Started</a>
</p>

---

## 📖 Overview

Planning seating for a large Indian wedding is more complicated than assigning guests to tables.

You need to consider family relationships, personal preferences, accessibility, comfort, and even family rivalries — while making room for unexpected last-minute RSVPs.

**Mehfil** solves this problem by combining intelligent seating optimization, image recognition, voice input, and interactive venue mapping into one platform.

Designed to handle **400+ guests across 40+ tables**, Mehfil helps wedding organizers create comfortable, accessible, and conflict-aware seating arrangements in seconds.

### ✨ At a Glance

| | Details |
|---|---|
| 🎯 Target | Large Indian winter weddings |
| 👥 Capacity | 400 guests |
| 🪑 Seating | 40 tables × 10 seats |
| 📸 Input | Hall photos and handwritten guest diaries |
| 🎙️ Voice | Indian English (`en-IN`) |
| 🧠 Intelligence | AI-assisted extraction + deterministic seating solver |
| ☁️ Cloud | AWS Amplify, Lambda, Bedrock and Step Functions |

---

## 🚀 Features

Mehfil brings together four major stages of wedding seating management.

```mermaid
flowchart LR
    A["🏛️ Venue Studio"] --> B["👥 Guest Management"]
    B --> C["🪑 Smart Seating"]
    C --> D["⚡ Live Adjustments"]

    style A fill:#E8EAF6,stroke:#5C6BC0,color:#222
    style B fill:#E0F2F1,stroke:#00897B,color:#222
    style C fill:#FFF3E0,stroke:#FB8C00,color:#222
    style D fill:#FCE4EC,stroke:#D81B60,color:#222
```

### 1. 🏛️ Snap-to-Map Venue Studio

Turn an ordinary wedding hall photograph or rough sketch into an interactive seating map.

- Upload hall images in PNG, JPG, WEBP or AVIF formats.
- Detect important venue locations using AI.
- Identify the main entrance, heaters, stage/DJ, washrooms, ramps and buffet.
- Drag and reposition detected markers to correct their locations.
- Update venue zones interactively.

**Why it matters:** Wedding organizers don't need a professionally designed CAD floor plan to get started.

### 2. 👥 Guest & VIP Management

Add hundreds of guests without manually entering every detail.

- Scan handwritten guest diaries using image recognition.
- Add guests through live Indian-English voice input.
- Load predefined guest lists for quick demonstrations.
- Organize guests into VIP tiers:
  - Tier 1: Immediate family
  - Tier 2: Extended family
  - Tier 3: Friends
- Track elderly and wheelchair-accessibility requirements.
- Represent family relationships and rivalries using guest connections.

**Why it matters:** Managing 400 guest records becomes significantly easier.

### 3. 🪑 Intelligent Seating Solver

Generate a seating arrangement while considering guest relationships, venue conditions and special requirements.

| Seating Rule | What Mehfil Does |
|---|---|
| Elderly comfort | Prioritizes warm, quiet and convenient locations |
| Accessibility | Respects wheelchair spaces and accessible aisles |
| Family relationships | Keeps connected family members together |
| Large families | Splits oversized families across adjacent tables |
| Rivalries | Keeps guests with known conflicts separated |
| Venue conditions | Considers heaters, entrances and noisy areas |

The seating hall provides:

- Interactive 40-table floor plan.
- Guest initials and table assignments.
- Warmth, accessibility, quiet and zero-drama scores.
- A **Why This Seat?** explanation for seating decisions.

### 4. ⚡ Live Chaos Management

Wedding plans can change at any moment. Mehfil provides tools to handle unexpected situations without unnecessarily rebuilding the entire seating plan.

| Feature | Function |
|---|---|
| **RSVP Diff Mode** | Accommodates late RSVPs and highlights only affected tables and guests. |
| **Drama Radar** | Detects seating conflicts when guests are moved near rivals and suggests safer alternatives. |
| **Can I Shift? Advisor** | Evaluates table-change requests and provides private host explanations and polite guest replies. |

#### RSVP Diff Mode

Add a new family after the seating arrangement has already been generated.

Mehfil:
1. Keeps protected VIP tables intact.
2. Recalculates the seating arrangement.
3. Highlights newly assigned and moved guests.
4. Displays the impact before applying changes.

#### Drama Radar

When a guest is dragged onto a conflicting table or an adjacent table, Mehfil:

- Highlights the conflict visually.
- Explains which seating rule was violated.
- Suggests a safe alternative.
- Provides a one-click move option.

#### Can I Shift? Advisor

When someone requests an unavailable or unsuitable table, Mehfil provides:

- **Private Host Note:** Explains the actual reason the request cannot be accommodated.
- **Polite Guest Reply:** Generates a copy-ready, diplomatic response.
- **Alternative Seating:** Suggests another suitable table.

---

## 🧭 How It Works

The complete workflow is designed around four simple steps.

```mermaid
flowchart TD
    A["🏛️ STEP 1: VENUE SETUP"]
    A1["Upload hall photo or sketch"]
    A2["Detect venue zones and adjust markers"]

    B["👥 STEP 2: ADD GUESTS"]
    B1["Scan handwritten diary"]
    B2["Use voice input or guest presets"]
    B3["Extract preferences and relationships"]

    C["🪑 STEP 3: GENERATE SEATING"]
    C1["Apply seating constraints"]
    C2["Run deterministic solver"]
    C3["Display interactive seating chart"]

    D["⚡ STEP 4: HANDLE CHANGES"]
    D1["Add late RSVPs"]
    D2["Detect conflicts and recalculate"]
    D3["Review and apply updated seating"]

    A --> A1 --> A2 --> B
    B --> B1
    B --> B2
    B --> B3
    B1 --> C
    B2 --> C
    B3 --> C
    C --> C1 --> C2 --> C3 --> D
    D --> D1 --> D2 --> D3
```

---

## 🏗️ Architecture

Mehfil uses AWS services for image processing, guest extraction, seating operations and application hosting.

### System Architecture

```mermaid
flowchart TD
    U["👤 User"]
    UI["React + Vite Frontend<br/>Interactive SVG Seating Planner"]

    U --> UI

    UI -->|"Hall Photo"| H["Scan Hall Lambda"]
    UI -->|"Diary Photo / Voice"| G["Parse Guests Lambda"]
    UI -->|"Seating / RSVP / Shift"| S["Solve Seating Lambda"]

    H --> B["Amazon Bedrock<br/>Nova Lite"]
    G --> B

    S --> R["Shared Deterministic<br/>Seating Solver"]

    SF["AWS Step Functions<br/>Batch Pipeline"]
    SF --> H
    SF --> G
    H --> SF
    G --> SF
    SF --> S

    S --> UI
    H --> UI
    G --> UI

    UI --- A["AWS Amplify Hosting"]

    style UI fill:#E8EAF6,stroke:#5C6BC0,color:#222
    style B fill:#FFF3E0,stroke:#FB8C00,color:#222
    style R fill:#E0F2F1,stroke:#00897B,color:#222
```

### AWS Services

| Service | Component | Responsibility |
|---|---|---|
| AWS Amplify Gen 3 | Frontend Hosting | Hosts the React + Vite application over HTTPS. |
| Amazon Bedrock | Nova Lite | Extracts venue information and guest details from images and text. |
| AWS Lambda | `scan-hall` | Processes wedding hall images. |
| AWS Lambda | `parse-guests` | Extracts guest information from diary images and voice input. |
| AWS Lambda | `solve-seating` | Handles seating generation, RSVP updates and table-change operations. |
| AWS Step Functions | Batch Pipeline | Coordinates the processing workflow. |
| AWS CloudFormation | Infrastructure | Defines and deploys backend resources. |
| Amazon S3 | Deployment Bucket | Stores deployment artifacts. |

**Important design decision:** Bedrock is used for understanding and extracting information. Actual seating assignments are handled by the deterministic solver, ensuring that seating rules are enforced independently of AI-generated responses.

**AWS Region:** `ap-southeast-2`

---

## 🛠️ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React 18, Vite |
| Styling | Tailwind CSS |
| Visualization | SVG, Interactive Floor Plan |
| Language | TypeScript, JavaScript |
| AI / Image Understanding | Amazon Bedrock, Nova Lite |
| Backend | Node.js 20, AWS Lambda |
| Workflow Orchestration | AWS Step Functions |
| Hosting | AWS Amplify Gen 3 |
| Infrastructure | AWS CloudFormation, Amazon S3 |

---

## 📁 Project Structure

```text
mehfil/
│
├── frontend/
│   └── React + Vite application
│       ├── Components
│       ├── Pages
│       └── Interactive seating interface
│
├── shared/
│   ├── schema.ts
│   ├── solver.ts
│   ├── voiceParser.ts
│   └── seedData.ts
│
├── backend/
│   ├── handlers/
│   │   ├── scan-hall
│   │   ├── parse-guests
│   │   └── solve-seating
│   ├── devServer.ts
│   ├── bundle-lambdas.mjs
│   ├── template.yaml
│   └── step-function.asl.json
│
├── scripts/
│   └── verify-solver.mjs
│
└── README.md
```

### Folder Responsibilities

| Directory | Purpose |
|---|---|
| `frontend/` | User interface, guest management and interactive venue planner. |
| `shared/` | Shared data models, seating logic, voice parser and sample data. |
| `backend/` | AWS Lambda handlers, local API server and deployment configuration. |
| `scripts/` | Automated verification of seating solver invariants. |

---

## 💻 Getting Started

Follow these steps to run Mehfil locally.

### Prerequisites

Make sure you have:

- Node.js 20 or later.
- npm.
- AWS CLI (for cloud deployment).
- AWS credentials with appropriate permissions (for cloud services).

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/mehfil-ai.git
cd mehfil-ai
```

### 2. Install Dependencies

Install the frontend and backend packages separately.

```bash
npm --prefix backend install
npm --prefix frontend install
```

### 3. Start the Backend

```bash
npm --prefix backend run dev:api
```

### 4. Start the Frontend

Open another terminal:

```bash
npm --prefix frontend run dev
```

Open the local URL displayed by Vite in your browser.

### 5. Verify the Seating Solver

Run the automated solver verification script:

```bash
node scripts/verify-solver.mjs
```

This checks the seating solver against the configured 400-guest seating invariants.

---

## ☁️ AWS Deployment

Mehfil's backend and frontend can be deployed independently.

### Backend Deployment

First, configure your AWS credentials and deployment bucket.

Then bundle the Lambda functions:

```bash
node backend/bundle-lambdas.mjs
```

Deploy the CloudFormation stack:

```bash
aws cloudformation deploy \
  --template-file backend/template.yaml \
  --stack-name mehfil-backend \
  --parameter-overrides ArtifactBucket=<bucket> \
  --capabilities CAPABILITY_IAM \
  --profile mehfil \
  --region ap-southeast-2
```

### Frontend Deployment

```bash
aws amplifygen3 deploy \
  --app mehfil \
  --profile mehfil \
  --region ap-southeast-2
```

---

## 🎯 Why Mehfil?

Traditional seating arrangements often require organizers to manually balance guest preferences, family relationships and venue limitations.

Mehfil brings these considerations into one intelligent workflow.

- **Less manual work:** Add guests through images and voice.
- **Better comfort:** Consider temperature, noise and accessibility.
- **Smarter arrangements:** Handle family groupings and seating restrictions.
- **Less disruption:** Manage last-minute changes with minimal unnecessary movement.
- **Better communication:** Explain seating decisions and provide diplomatic guest responses.

**Mehfil isn't just about finding an empty chair. It's about finding the right place for every guest.**

---

<p align="center">
  <strong>🎊 Mehfil — Every Guest. Their Perfect Place.</strong>
  <br/><br/>
  <a href="https://preview-6mqz--mehfil-gpquzh.amplify.app">🚀 Try the Live Application</a>
</p>