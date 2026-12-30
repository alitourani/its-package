from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient

from its_package.api.app import create_app
from its_package.exceptions import RoiRequiredError
from its_package.pipelines.traffic_analysis import analyze_traffic_and_track_in_roi
from its_package.schemas import Point2D, RoiRegion, TrafficAnalysisConfig


class FakeMergedPredictModel:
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


def _roi() -> RoiRegion:
    return RoiRegion(
        id="roi-merged",
        name="Main Corridor",
        kind="polygon",
        points=[
            Point2D(x=0.25, y=0.25),
            Point2D(x=0.75, y=0.25),
            Point2D(x=0.75, y=0.75),
            Point2D(x=0.25, y=0.75),
        ],
        direction="bidirectional",
        enabled=True,
    )


def test_traffic_analysis_requires_roi() -> None:
    cfg = TrafficAnalysisConfig(target_classes=["car", "truck"], rois=[])
    assert (
        analyze_traffic_and_track_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeMergedPredictModel([]),
            frame_iterator=[],
            raise_on_missing_roi=False,
        )
        is None
    )
    with pytest.raises(RoiRequiredError):
        analyze_traffic_and_track_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeMergedPredictModel([]),
            frame_iterator=[],
            raise_on_missing_roi=True,
        )


def test_traffic_analysis_segments_outside_orange_and_tracks_inside_green(
    tmp_path: Path,
) -> None:
    frame_dets = [
        [
            # Inside ROI [160..480, 120..360] on 640x480
            {
                "class_name": "car",
                "confidence": 0.72,
                "bbox_xyxy": [220, 160, 280, 210],
                "mask_polygon": [[220, 165], [280, 165], [275, 210], [225, 210]],
            },
            # Outside ROI (x=15..65) -> segmented in orange, excluded from ROI counts & track_summaries
            {
                "class_name": "truck",
                "confidence": 0.80,
                "bbox_xyxy": [15, 160, 65, 220],
                "mask_polygon": [[15, 165], [65, 165], [65, 220], [15, 220]],
            },
        ],
        [
            {
                "class_name": "car",
                "confidence": 0.74,
                "bbox_xyxy": [226, 175, 286, 225],
                "mask_polygon": [[226, 180], [286, 180], [281, 225], [231, 225]],
            },
        ],
        [
            {
                "class_name": "car",
                "confidence": 0.76,
                "bbox_xyxy": [232, 190, 292, 240],
                "mask_polygon": [[232, 195], [292, 195], [287, 240], [237, 240]],
            },
        ],
    ]

    blank = np.zeros((480, 640, 3), dtype=np.uint8)
    fake_frames = [(i, blank.copy(), 640, 480, 15.0) for i in range(3)]
    out_mp4 = tmp_path / "merged_out.mp4"

    cfg = TrafficAnalysisConfig(
        target_classes=["car", "truck", "bus", "pedestrian"],
        rois=[_roi()],
    )
    report = analyze_traffic_and_track_in_roi(
        "roadway.mp4",
        cfg,
        model=FakeMergedPredictModel(frame_dets),
        frame_iterator=fake_frames,
        output_video_path=out_mp4,
    )

    assert report is not None
    assert report.tool_id == "traffic-analysis"
    assert report.tool_name == "Vehicle Tracking and Traffic Analysis"
    assert len(report.track_summaries) == 1
    assert report.track_summaries[0].vehicle_class == "car"
    assert report.track_summaries[0].frames_tracked == 3
    counts_by_class = {r.vehicle_class: r.total for r in report.class_breakdown}
    assert counts_by_class == {"car": 1, "truck": 0, "bus": 0, "pedestrian": 0}
    assert report.roi_breakdown[0].total == 1
    assert isinstance(report.avg_frame_time_ms, float)
    assert report.avg_frame_time_ms >= 0.0
    assert out_mp4.exists() and out_mp4.stat().st_size > 100


def test_traffic_analysis_api_endpoint(tmp_path: Path) -> None:
    stub = FakeMergedPredictModel(
        [
            [
                {
                    "class_name": "car",
                    "confidence": 0.65,
                    "bbox_xyxy": [320, 200, 400, 260],
                    "mask_polygon": [[320, 205], [400, 205], [395, 260], [325, 260]],
                }
            ]
        ]
    )
    app = create_app(model_getter=lambda _v: stub, max_frames=2, output_dir=tmp_path)
    client = TestClient(app)

    err_resp = client.post(
        "/api/v1/pipelines/traffic-analysis",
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

    ok_resp = client.post(
        "/api/v1/pipelines/traffic-analysis",
        json={
            "source": {
                "type": "preset",
                "label": "Preset 1 (videos/vid01.mp4)",
                "url": "/its-package/videos/vid01.mp4",
                "fileName": "videos/vid01.mp4",
            },
            "config": {
                "modelVariant": "yoloe-2026-n",
                "targetClasses": ["car", "truck", "bus", "pedestrian"],
                "rois": [_roi().model_dump()],
            },
        },
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["toolId"] == "traffic-analysis"
    assert isinstance(body["avgFrameTimeMs"], (int, float))
    assert body["avgFrameTimeMs"] >= 0.0
    assert len(body["trackSummaries"]) == 1
    assert body["processedVideoUrl"].endswith(f"/api/v1/outputs/{body['id']}/video")
