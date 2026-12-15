# its-package

Vision-based Intelligent Transportation System (ITS) with a modular **Python 3.14** CV backend (**YOLOE 2026** + standalone library modules + **FastAPI** REST API) and a **TypeScript + React** web interface.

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
│   │   └── utils/            # Repository MP4 presets & .mp4 link parser
│   └── package.json
├── videos/                   # Sample roadway MP4 clips served as presets
├── its_package/              # Modular Python 3.14 package (standalone + REST API)
│   ├── models/yoloe.py       # initialize_yoloe_model(), filter_model_classes(), filter_detections_by_classes()
│   ├── geometry/roi.py       # validate_rois(), point_in_polygon(), scale_polygon_to_frame()
│   ├── video/source.py       # Local/repo MP4 & direct MP4 URL frame iterator
│   ├── pipelines/            # count_vehicles_in_roi() standalone pipeline
│   └── api/                  # FastAPI REST API (/api/v1/health, /models/initialize, /pipelines/traffic-count)
├── tests/                    # Pytest suite for standalone modules and REST API
└── pyproject.toml
```

## Standalone Python 3.14 Usage

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
```

Use the modular CV functions directly in Python without starting the web API:

```python
from its_package import initialize_yoloe_model, filter_model_classes, count_vehicles_in_roi
from its_package.schemas import Point2D, RoiRegion, TrafficCountConfig

model = initialize_yoloe_model("yoloe-2026-s")
filter_model_classes(model, ["car", "truck", "bus"])

config = TrafficCountConfig(
    model_variant="yoloe-2026-s",
    target_classes=["car", "truck", "bus"],
    rois=[
        RoiRegion(
            id="roi-1",
            name="Highway Zone",
            points=[
                Point2D(x=0.2, y=0.3),
                Point2D(x=0.8, y=0.3),
                Point2D(x=0.8, y=0.8),
                Point2D(x=0.2, y=0.8),
            ],
        )
    ],
)

# Raises RoiRequiredError if no enabled polygon ROI is defined (or returns None with raise_on_missing_roi=False)
report = count_vehicles_in_roi("videos/vid01.mp4", config, model=model)
print(report.total_vehicles)
```

## Running the REST API Backend

```bash
python -m its_package.api
# Server listens on http://0.0.0.0:8000 (Swagger docs at /docs)
```

In the web UI header, click **Mode: Demo Simulator**, switch to **Python REST API**, and click **Test /api/v1/health**.

## Running Tests

```bash
pytest -v
```

## Frontend Local Development & GitHub Pages

```bash
cd frontend
npm install
npm run dev
```

The workflow at `.github/workflows/deploy-pages.yml` automatically builds `frontend/` and publishes `frontend/dist` to GitHub Pages on pushes to `main`.

> **First-time repository setup:** In GitHub repository **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**.
