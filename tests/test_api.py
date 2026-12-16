import json
from pathlib import Path

import cv2
import numpy as np
from fastapi.testclient import TestClient

from its_package.api.app import create_app
from its_package.video.source import resolve_video_source


class StubApiModel:
    def __init__(self, variant: str) -> None:
        self.variant = variant
        self.classes: list[str] = []

    def get_text_pe(self, names: list[str]) -> list[str]:
        return list(names)

    def set_classes(self, names: list[str], _pe: list[str]) -> None:
        self.classes = list(names)

    def track(self, _frame, **_kwargs):
        return [
            {
                "track_id": 10,
                "class_name": "car",
                "confidence": 0.91,
                "bbox_xyxy": [120, 120, 200, 200],
            }
        ]


def _create_tiny_mp4(path: Path) -> None:
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(path), fourcc, 10.0, (320, 240))
    frame = np.zeros((240, 320, 3), dtype=np.uint8)
    for _ in range(3):
        writer.write(frame)
    writer.release()


def test_health_endpoint() -> None:
    app = create_app(model_getter=StubApiModel)
    client = TestClient(app)
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["engine"] == "YOLOE-2026"
    assert body["pythonVersion"].startswith("3.14")


def test_github_pages_private_network_preflight() -> None:
    app = create_app(model_getter=StubApiModel)
    client = TestClient(app)
    resp = client.options(
        "/api/v1/health",
        headers={
            "Origin": "https://alitourani.github.io",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "*"
    assert resp.headers.get("access-control-allow-private-network") == "true"


def test_initialize_model_endpoint() -> None:
    app = create_app(model_getter=StubApiModel)
    client = TestClient(app)
    resp = client.post(
        "/api/v1/models/initialize",
        json={"modelVariant": "yoloe-2026-n", "targetClasses": ["car", "truck"]},
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "initialized"
    assert body["weights"] == "yoloe-26n-seg.pt"
    assert body["activeClasses"] == ["car", "truck"]


def test_traffic_count_without_roi_returns_roi_required_error() -> None:
    app = create_app(model_getter=StubApiModel)
    client = TestClient(app)
    resp = client.post(
        "/api/v1/pipelines/traffic-count",
        json={
            "source": {
                "type": "preset",
                "label": "Preset 1 (videos/vid01.mp4)",
                "url": "/videos/vid01.mp4",
                "fileName": "videos/vid01.mp4",
            },
            "config": {
                "modelVariant": "yoloe-2026-n",
                "targetClasses": ["car", "truck"],
                "rois": [],
            },
        },
    )
    assert resp.status_code == 400
    body = resp.json()
    assert body["error"] == "ROI_REQUIRED"
    assert body["result"] is None
    assert "ROI" in body["detail"]


def test_resolve_repo_preset_mp4_and_run_pipeline(tmp_path: Path) -> None:
    resolved = resolve_video_source("videos/vid01.mp4")
    assert Path(resolved).exists()

    app = create_app(model_getter=StubApiModel, max_frames=2, output_dir=tmp_path)
    client = TestClient(app)
    resp = client.post(
        "/api/v1/pipelines/traffic-count",
        json={
            "source": {
                "type": "preset",
                "label": "Preset 1 (videos/vid01.mp4)",
                "url": "/its-package/videos/vid01.mp4",
                "fileName": "videos/vid01.mp4",
            },
            "config": {
                "modelVariant": "yoloe-2026-n",
                "targetClasses": ["car", "truck"],
                "rois": [
                    {
                        "id": "roi-1",
                        "name": "Zone 1",
                        "kind": "polygon",
                        "points": [
                            {"x": 0.05, "y": 0.05},
                            {"x": 0.95, "y": 0.05},
                            {"x": 0.95, "y": 0.95},
                            {"x": 0.05, "y": 0.95},
                        ],
                        "direction": "bidirectional",
                        "enabled": True,
                    }
                ],
            },
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["sourceType"] == "preset"
    assert body["roiBreakdown"][0]["total"] == 1
    assert body["processedVideoUrl"].endswith(f"/api/v1/outputs/{body['id']}/video")

    video_resp = client.get(f"/api/v1/outputs/{body['id']}/video")
    assert video_resp.status_code == 200
    assert video_resp.headers["content-type"] == "video/mp4"
    assert len(video_resp.content) > 100


def test_traffic_count_upload_with_roi(tmp_path: Path) -> None:
    video_path = tmp_path / "sample.mp4"
    _create_tiny_mp4(video_path)

    app = create_app(model_getter=StubApiModel)
    client = TestClient(app)

    config_payload = {
        "modelVariant": "yoloe-2026-n",
        "confidenceThreshold": 0.45,
        "iouThreshold": 0.5,
        "frameStride": 1,
        "targetClasses": ["car", "bus"],
        "rois": [
            {
                "id": "roi-1",
                "name": "Zone 1",
                "kind": "polygon",
                "points": [
                    {"x": 0.1, "y": 0.1},
                    {"x": 0.9, "y": 0.1},
                    {"x": 0.9, "y": 0.9},
                    {"x": 0.1, "y": 0.9},
                ],
                "direction": "bidirectional",
                "enabled": True,
            }
        ],
    }

    with video_path.open("rb") as fh:
        resp = client.post(
            "/api/v1/pipelines/traffic-count/upload",
            files={"file": ("sample.mp4", fh, "video/mp4")},
            data={"config_json": json.dumps(config_payload), "source_label": "sample.mp4"},
        )

    assert resp.status_code == 200
    report = resp.json()
    assert report["executionMode"] == "rest-api"
    assert report["roiBreakdown"][0]["total"] == 1
    assert report["roiBreakdown"][0]["roiName"] == "Zone 1"
    assert report["processedVideoUrl"].endswith(f"/api/v1/outputs/{report['id']}/video")
