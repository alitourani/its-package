# its-package

Vision-based Intelligent Transportation System (ITS) with a modular Python CV backend (planned with **YOLOE 2026** + standalone library modules + REST API) and a **TypeScript + React** web interface.

## Project Structure

```text
its-package/
├── .github/workflows/
│   └── deploy-pages.yml      # Builds frontend/ and deploys to GitHub Pages
├── frontend/                 # TypeScript + React (Vite) GUI
│   ├── src/
│   │   ├── components/       # VideoPlayerSection, RoiOverlay, ToolsSection, ReportSection
│   │   ├── services/         # REST API client, client demo simulator, JSON/CSV/MD exporters
│   │   ├── styles/           # Roboto typography, white canvas, orange & lime green palette
│   │   ├── types/            # Shared TypeScript interfaces for pipelines & reports
│   │   └── utils/            # YouTube URL parser & embed builder
│   └── package.json
└── (upcoming) its_package/   # Modular standalone Python CV pipelines + FastAPI REST wrapper
```

## Frontend Capabilities (Step 1)

1. **Roadway Video Player & Source Selector**: Upload local video files (`.mp4`, `.webm`, `.mov`), load YouTube links, or launch the built-in 4-lane Demo Roadway stream, with an interactive SVG Region of Interest (ROI) and Counting Line drawer overlaid on the player.
2. **Tabbed Processing Tools & Configurations**:
   - **Traffic Count (v1)**: Configure YOLOE 2026 model variant, confidence/IoU thresholds, frame stride, target vehicle classes, and directional ROIs.
   - **Vehicle Tracking (v2 slot)**: ByteTrack / BoT-SORT / DeepOC-SORT configuration schema.
   - **License Plate Detection (v2 slot)**: YOLOE-2026-LP + OCR configuration schema.
3. **Report & Export Section**: Stores run outputs with KPIs, directional class distribution bars, ROI tables, and JSON / CSV / Markdown export.

## Local Development

```bash
cd frontend
npm install
npm run dev
```

To build for production:

```bash
cd frontend
npm run build
```

## GitHub Pages Deployment

The workflow at `.github/workflows/deploy-pages.yml` automatically builds `frontend/` and publishes `frontend/dist` to GitHub Pages on pushes to `main`.

> **First-time repository setup:** The workflow enables GitHub Pages with **GitHub Actions** on its first run. If automatic setup is unavailable, set **Source** to **GitHub Actions** in repository **Settings → Pages → Build and deployment**.
