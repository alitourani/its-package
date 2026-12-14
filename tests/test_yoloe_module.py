import pytest

from its_package.exceptions import InvalidClassFilterError, ModelInitializationError
from its_package.models.yoloe import (
    filter_detections_by_classes,
    filter_model_classes,
    initialize_yoloe_model,
    resolve_weights_path,
)


class FakeYoloeTwoArg:
    def __init__(self, weights_path: str) -> None:
        self.weights_path = weights_path
        self.device: str | None = None
        self.classes: list[str] = []
        self.text_pe: list[str] | None = None

    def to(self, device: str) -> "FakeYoloeTwoArg":
        self.device = device
        return self

    def get_text_pe(self, names: list[str]) -> list[str]:
        return [f"pe:{n}" for n in names]

    def set_classes(self, names: list[str], pe: list[str]) -> None:
        self.classes = list(names)
        self.text_pe = list(pe)


class FakeYoloeOneArg:
    def __init__(self, weights_path: str) -> None:
        self.weights_path = weights_path
        self.classes: list[str] = []

    def set_classes(self, names: list[str]) -> None:
        self.classes = list(names)


def test_resolve_weights_path() -> None:
    assert resolve_weights_path("yoloe-2026-n") == "yoloe-26n-seg.pt"
    assert resolve_weights_path("yoloe-2026-s") == "yoloe-26s-seg.pt"
    assert resolve_weights_path("yoloe-2026-n", weights_dir="/models") == "/models/yoloe-26n-seg.pt"


def test_initialize_yoloe_model_standalone() -> None:
    model = initialize_yoloe_model(
        "yoloe-2026-n",
        device="cpu",
        model_loader=FakeYoloeTwoArg,
    )
    assert model.weights_path == "yoloe-26n-seg.pt"
    assert model.device == "cpu"


def test_initialize_yoloe_model_error() -> None:
    def failing_loader(_weights: str) -> None:
        raise OSError("missing weight file")

    with pytest.raises(ModelInitializationError):
        initialize_yoloe_model("yoloe-2026-s", model_loader=failing_loader)


def test_filter_model_classes_with_text_embeddings() -> None:
    model = FakeYoloeTwoArg("yoloe-26s-seg.pt")
    active = filter_model_classes(model, ["Car", "truck", "car", " bus "])
    assert active == ["car", "truck", "bus"]
    assert model.classes == ["car", "truck", "bus"]
    assert model.text_pe == ["pe:car", "pe:truck", "pe:bus"]


def test_filter_model_classes_one_arg_fallback() -> None:
    model = FakeYoloeOneArg("yoloe-26n-seg.pt")
    active = filter_model_classes(model, ["motorcycle", "car"])
    assert active == ["motorcycle", "car"]
    assert model.classes == ["motorcycle", "car"]


def test_filter_model_classes_rejects_empty() -> None:
    model = FakeYoloeTwoArg("yoloe-26s-seg.pt")
    with pytest.raises(InvalidClassFilterError):
        filter_model_classes(model, ["  ", ""])


def test_filter_detections_by_classes() -> None:
    raw = [
        {"class_name": "car", "confidence": 0.9},
        {"class_name": "pedestrian", "confidence": 0.8},
        {"class_name": "TRUCK", "confidence": 0.75},
    ]
    filtered = filter_detections_by_classes(raw, ["car", "truck", "bus"])
    assert [d["class_name"] for d in filtered] == ["car", "TRUCK"]
