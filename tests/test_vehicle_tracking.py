from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from its_package.api.app import create_app
from its_package.exceptions import RoiRequiredError
from its_package.pipelines.vehicle_tracking import track_vehicles_in_roi
from its_package.schemas import Point2D, RoiRegion, VehicleTrackingConfig


class FakeSegPredictModel:
    """Simulates YOLOE predict() returning segmentation polygons across frames."""

    def __init__(self, frame_detections: list[list[dict]]) -> None:
        self._frame_detections = frame_detections
        self._idx = 0

    def get_text_pe(self, names: list[str]) -> list[str]:
        return list(names)

    def set_classes(self, names: list[str], _pe: list[str]) -> None:
        pass

    def predict(self, _frame, **_kwargs):
        dets = self._frame_detections[min(self._idx, len(self._frame_detections) - 1)]
        self._idx += 1
        return dets


def _center_roi(*, enabled: bool = True) -> RoiRegion:
    return RoiRegion(
        id="roi-track",
        name="Tracking Zone",
        kind="polygon",
        points=[
            Point2D(x=0.2, y=0.2),
            Point2D(x=0.8, y=0.2),
            Point2D(x=0.8, y=0.8),
            Point2D(x=0.2, y=0.8),
        ],
        direction="bidirectional",
        enabled=enabled,
    )


def test_vehicle_tracking_requires_roi() -> None:
    cfg = VehicleTrackingConfig(target_classes=["car", "truck"], rois=[])

    assert (
        track_vehicles_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeSegPredictModel([]),
            frame_iterator=[],
            raise_on_missing_roi=False,
        )
        is None
    )

    with pytest.raises(RoiRequiredError):
        track_vehicles_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeSegPredictModel([]),
            frame_iterator=[],
            raise_on_missing_roi=True,
        )


def test_vehicle_tracking_segments_and_tracks_only_inside_roi(tmp_path: Path) -> None:
    frame_dets = [
        [
            # Inside ROI [128..512, 96..384] on 640x480
            {
                "class_name": "car",
                "confidence": 0.62,
                "bbox_xyxy": [200, 150, 260, 200],
                "mask_polygon": [[200, 160], [260, 160], [255, 200], [205, 200]],
            },
            # Outside ROI (x=20..60) -> must be ignored
            {
                "class_name": "car",
                "confidence": 0.70,
                "bbox_xyxy": [20, 150, 60, 200],
                "mask_polygon": [[20, 155], [60, 155], [60, 200], [20, 200]],
            },
        ],
        [
            {
                "class_name": "car",
                "confidence": 0.65,
                "bbox_xyxy": [206, 165, 266, 215],
                "mask_polygon": [[206, 170], [266, 170], [260, 215], [210, 215]],
            },
        ],
        [
            {
                "class_name": "car",
                "confidence": 0.68,
                "bbox_xyxy": [212, 180, 272, 230],
                "mask_polygon": [[212, 185], [272, 185], [268, 230], [218, 230]],
            },
        ],
    ]

    blank = np.zeros((480, 640, 3), dtype=np.uint8)
    fake_frames = [(i, blank.copy(), 640, 480, 15.0) for i in range(3)]
    out_mp4 = tmp_path / "tracked.mp4"

    cfg = VehicleTrackingConfig(
        target_classes=["car", "truck", "bus"],
        rois=[_center_roi()],
    )
    report = track_vehicles_in_roi(
        "roadway.mp4",
        cfg,
        model=FakeSegPredictModel(frame_dets),
        frame_iterator=fake_frames,
        output_video_path=out_mp4,
    )

    assert report is not None
    assert report.tool_id == "vehicle-tracking"
    assert len(report.track_summaries) == 1
    summary = report.track_summaries[0]
    assert summary.track_id == 1
    assert summary.vehicle_class == "car"
    assert summary.frames_tracked == 3
    assert summary.roi_name == "Tracking Zone"
    assert out_mp4.exists() and out_mp4.stat().st_size > 100


def test_vehicle_tracking_api_roi_error_and_success(tmp_path: Path) -> None:
    stub = FakeSegPredictModel(
        [
            [
                {
                    "class_name": "car",
                    "confidence": 0.55,
                    "bbox_xyxy": [300, 200, 380, 260],
                    "mask_polygon": [[300, 205], [380, 205], [375, 260], [305, 260]],
                }
            ]
        ]
    )
    app = create_app(model_getter=lambda _v: stub, max_frames=2, output_dir=tmp_path)
    client = TestClient(app)

    # 1. Missing ROI -> 400 ROI_REQUIRED
    err_resp = client.post(
        "/api/v1/pipelines/vehicle-tracking",
        json={
            "source": {
                "type": "preset",
                "label": "Preset 1 (videos/vid01.mp4)",
                "url": "/its-package/videos/vid01.mp4",
                "fileName": "videos/vid01.mp4",
            },
            "config": {"modelVariant": "yoloe-2026-n", "targetClasses": ["car"], "rois": []},
        },
    )
    assert err_resp.status_code == 400
    assert err_resp.json()["error"] == "ROI_REQUIRED"

    # 2. Valid ROI -> 200 with trackSummaries and processedVideoUrl
    ok_resp = client.post(
        "/api/v1/pipelines/vehicle-tracking",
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
                "rois": [_center_roi().model_dump()],
            },
        },
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["toolId"] == "vehicle-tracking"
    assert len(body["trackSummaries"]) == 1
    assert body["processedVideoUrl"].endswith(f"/api/v1/outputs/{body['id']}/video")

    video_resp = client.get(f"/api/v1/outputs/{body['id']}/video")
    assert video_resp.status_code == 200
    assert video_resp.headers["content-type"] == "video/mp4"
