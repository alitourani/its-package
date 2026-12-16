import pytest

from its_package.exceptions import RoiRequiredError
from its_package.geometry.roi import validate_rois
from its_package.pipelines.traffic_count import count_vehicles_in_roi
from its_package.schemas import Point2D, RoiRegion, TrafficCountConfig


class FakeTrackerModel:
    """Simulates YOLOE model.track() returning tracked vehicles across frames."""

    def __init__(self, frame_detections: list[list[dict]]) -> None:
        self._frame_detections = frame_detections
        self._idx = 0
        self.configured_classes: list[str] = []

    def get_text_pe(self, names: list[str]) -> list[str]:
        return list(names)

    def set_classes(self, names: list[str], _pe: list[str]) -> None:
        self.configured_classes = list(names)

    def track(self, _frame, **_kwargs):
        dets = self._frame_detections[self._idx]
        self._idx += 1
        return dets


def _sample_roi(*, enabled: bool = True) -> RoiRegion:
    # Covers center square [0.25..0.75, 0.25..0.75] -> on 1000x1000 frame: [250..750, 250..750]
    return RoiRegion(
        id="roi-center",
        name="Highway Center Zone",
        kind="polygon",
        points=[
            Point2D(x=0.25, y=0.25),
            Point2D(x=0.75, y=0.25),
            Point2D(x=0.75, y=0.75),
            Point2D(x=0.25, y=0.75),
        ],
        direction="bidirectional",
        enabled=enabled,
    )


def test_missing_roi_raises_or_returns_null() -> None:
    cfg = TrafficCountConfig(target_classes=["car", "truck"], rois=[])

    assert validate_rois(cfg.rois, raise_on_missing=False) is None
    with pytest.raises(RoiRequiredError):
        validate_rois(cfg.rois, raise_on_missing=True)

    result_null = count_vehicles_in_roi(
        "dummy.mp4",
        cfg,
        model=FakeTrackerModel([]),
        frame_iterator=[],
        raise_on_missing_roi=False,
    )
    assert result_null is None

    with pytest.raises(RoiRequiredError):
        count_vehicles_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeTrackerModel([]),
            frame_iterator=[],
            raise_on_missing_roi=True,
        )


def test_disabled_roi_also_rejected() -> None:
    cfg = TrafficCountConfig(target_classes=["car"], rois=[_sample_roi(enabled=False)])
    with pytest.raises(RoiRequiredError):
        count_vehicles_in_roi(
            "dummy.mp4",
            cfg,
            model=FakeTrackerModel([]),
            frame_iterator=[],
        )


def test_count_vehicles_filters_classes_and_counts_unique_tracks_in_roi() -> None:
    # Frame size 1000x1000; ROI is [250..750, 250..750]
    frame_dets = [
        [
            # Inside ROI, allowed class 'car', track 1
            {"track_id": 1, "class_name": "car", "confidence": 0.90, "bbox_xyxy": [400, 400, 500, 500]},
            # Outside ROI (x=50..100), should NOT be counted
            {"track_id": 2, "class_name": "car", "confidence": 0.92, "bbox_xyxy": [50, 400, 100, 500]},
            # Inside ROI, disallowed class 'pedestrian', should be filtered out
            {"track_id": 3, "class_name": "pedestrian", "confidence": 0.85, "bbox_xyxy": [420, 420, 460, 490]},
        ],
        [
            # Same track 1 still inside ROI moving downward -> must NOT double count
            {"track_id": 1, "class_name": "car", "confidence": 0.88, "bbox_xyxy": [400, 430, 500, 530]},
            # New track 4 'truck' enters ROI -> counted once
            {"track_id": 4, "class_name": "truck", "confidence": 0.82, "bbox_xyxy": [550, 500, 680, 620]},
        ],
    ]

    model = FakeTrackerModel(frame_dets)
    cfg = TrafficCountConfig(
        model_variant="yoloe-2026-n",
        target_classes=["car", "truck", "bus"],
        rois=[_sample_roi(enabled=True)],
    )
    fake_frames = [
        (0, None, 1000, 1000, 30.0),
        (1, None, 1000, 1000, 30.0),
    ]

    report = count_vehicles_in_roi(
        "roadway.mp4",
        cfg,
        model=model,
        frame_iterator=fake_frames,
    )

    assert report is not None
    assert model.configured_classes == ["car", "truck", "bus"]
    counts_by_class = {row.vehicle_class: row.total for row in report.class_breakdown}
    assert counts_by_class == {"car": 1, "truck": 1, "bus": 0}
    assert report.roi_breakdown[0].total == 2


class FakePredictOnlyModel:
    """Simulates YOLOE model.predict() returning detections without track IDs."""

    def __init__(self, frame_detections: list[list[dict]]) -> None:
        self._frame_detections = frame_detections
        self._idx = 0

    def get_text_pe(self, names: list[str]) -> list[str]:
        return list(names)

    def set_classes(self, names: list[str], _pe: list[str]) -> None:
        pass

    def predict(self, _frame, **_kwargs):
        dets = self._frame_detections[self._idx]
        self._idx += 1
        return dets


def test_predict_only_model_tracks_moving_vehicle_once() -> None:
    frame_dets = [
        [{"class_name": "car", "confidence": 0.31, "bbox_xyxy": [400, 400, 500, 500]}],
        [{"class_name": "car", "confidence": 0.34, "bbox_xyxy": [408, 412, 508, 512]}],
        [{"class_name": "car", "confidence": 0.36, "bbox_xyxy": [415, 425, 515, 525]}],
    ]
    cfg = TrafficCountConfig(
        model_variant="yoloe-2026-s",
        confidence_threshold=0.25,
        target_classes=["car", "truck"],
        rois=[_sample_roi(enabled=True)],
    )
    fake_frames = [
        (0, None, 1000, 1000, 30.0),
        (1, None, 1000, 1000, 30.0),
        (2, None, 1000, 1000, 30.0),
    ]
    report = count_vehicles_in_roi(
        "roadway.mp4",
        cfg,
        model=FakePredictOnlyModel(frame_dets),
        frame_iterator=fake_frames,
    )
    assert report is not None
    assert report.roi_breakdown[0].total == 1
    assert report.class_breakdown[0].vehicle_class == "car"
    assert report.class_breakdown[0].total == 1
