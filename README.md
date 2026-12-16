# its-package

Vision-based Intelligent Transportation System (ITS) featuring an **end-to-end GitHub Pages web app** powered by **YOLOE-26 Nano (ONNX Web)** in TypeScript/React, alongside a modular **Python 3.14** package and **FastAPI** REST API for local runs and testing.

## Project Structure

```text
its-package/
├── .github/workflows/
│   └── deploy-pages.yml      # Builds frontend/ (with videos/, models/, ort/) and deploys to GitHub Pages
├── frontend/                 # TypeScript + React (Vite) GUI + onnxruntime-web inference
│   ├── src/
│   │   ├── components/       # VideoPlayerSection, RoiOverlay, ToolsSection, ReportSection
│   │   ├── services/         # browserOnnxPipeline (YOLOE-26n ONNX), REST API client, exporters
│   │   ├── styles/           # Roboto typography, white canvas, orange & lime green palette
│   │   ├── types/            # Shared TypeScript interfaces for pipelines & reports
│   │   └── utils/            # Repository MP4 presets & .mp4 link parser
│   └── package.json
├── models/
│   └── yoloe-26n-seg.onnx    # Exported YOLOE-26 Nano ONNX model bundled for browser inference
├── videos/                   # Sample roadway MP4 clips served as presets
├── its_package/              # Modular Python 3.14 package (standalone + REST API)
│   ├── models/yoloe.py       # initialize_yoloe_model(), filter_model_classes(), export_yoloe_onnx()
│   ├── geometry/roi.py       # validate_rois(), point_in_polygon(), scale_polygon_to_frame()
│   ├── video/source.py       # Local/repo MP4 & direct MP4 URL frame iterator
│   ├── video/annotator.py    # Bounding-box + ROI annotation and H.264 MP4 writer
│   ├── pipelines/            # count_vehicles_in_roi() standalone pipeline
│   └── api/                  # FastAPI REST API (/api/v1/health, /models/initialize, /pipelines/traffic-count)
├── tests/                    # Pytest suite for standalone modules and REST API
└── pyproject.toml
```

## Two Ways to Run

1. **GitHub Pages (Browser ONNX Mode — Default):**
   - Runs **YOLOE-26 Nano** directly in the browser via `onnxruntime-web` (WebGPU / WebAssembly), tracks vehicles across polygon ROIs, records an annotated WebM proof video with bounding boxes, and exports JSON/CSV/Markdown reports.
2. **Local Python 3.14 Mode (Standalone & REST API):**
   - Run standalone CV functions directly in Python or start the FastAPI server (`python -m its_package.api`). When running locally, the frontend detects `http://localhost:8000` automatically and lets you switch to **Python REST API** mode for CUDA acceleration and H.264 MP4 rendering.

## Standalone Python 3.14 Usage

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
```

```python
from its_package import initialize_yoloe_model, filter_model_classes, count_vehicles_in_roi
from its_package.schemas import Point2D, RoiRegion, TrafficCountConfig

model = initialize_yoloe_model("yoloe-2026-n")
filter_model_classes(model, ["car", "truck", "bus"])

config = TrafficCountConfig(
    model_variant="yoloe-2026-n",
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
report = count_vehicles_in_roi("videos/vid01.mp4", config, model=model, output_video_path="out.mp4")
print(report.roi_breakdown)
```

## Running the Local REST API & Tests

```bash
python -m its_package.api
# Server listens on http://0.0.0.0:8000 (Swagger docs at /docs)

pytest -v
```

## Frontend Local Development & GitHub Pages

```bash
cd frontend
npm install
npm run dev
```

The workflow at `.github/workflows/deploy-pages.yml` automatically builds `frontend/` and publishes `frontend/dist` (including `videos/`, `models/`, and `ort/` WASM runtime assets) to GitHub Pages on pushes to `main`.
