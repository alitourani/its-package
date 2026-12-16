"""Standalone YOLOE 2026 weight resolution, initialization, and class filtering."""

from __future__ import annotations

import inspect
from collections.abc import Callable, Sequence
from pathlib import Path
from threading import Lock
from typing import Any

from its_package.exceptions import InvalidClassFilterError, ModelInitializationError

MODEL_WEIGHTS_MAP: dict[str, str] = {
    "yoloe-2026-n": "yoloe-26n-seg.pt",
}

_MODEL_CACHE: dict[tuple[str, str | None], Any] = {}
_CACHE_LOCK = Lock()


def resolve_weights_path(
    model_variant: str = "yoloe-2026-n",
    weights_dir: str | Path | None = None,
) -> str:
    """Resolve a UI model variant key (or explicit .pt path) to a YOLOE weights reference."""
    weight_name = MODEL_WEIGHTS_MAP.get(model_variant, model_variant)
    if weights_dir is not None and not Path(weight_name).is_absolute():
        return str(Path(weights_dir) / weight_name)
    return weight_name


def initialize_yoloe_model(
    model_variant: str = "yoloe-2026-n",
    *,
    weights_dir: str | Path | None = None,
    device: str | None = None,
    model_loader: Callable[[str], Any] | None = None,
) -> Any:
    """Fetch/resolve YOLOE 2026 weights and initialize the detector instance.

    Can be invoked standalone in Python scripts without FastAPI.
    Ultralytics automatically downloads missing weights (``yoloe-26n-seg.pt``)
    on first initialization.
    """
    weights_ref = resolve_weights_path(model_variant, weights_dir=weights_dir)

    loader = model_loader
    if loader is None:
        try:
            from ultralytics import YOLOE
        except ImportError as exc:
            raise ModelInitializationError(
                "The 'ultralytics' package is required to initialize YOLOE 2026 weights. "
                "Install it with: pip install ultralytics"
            ) from exc
        loader = YOLOE

    try:
        model = loader(weights_ref)
        if device and hasattr(model, "to"):
            model.to(device)
        return model
    except Exception as exc:
        raise ModelInitializationError(
            f"Failed to initialize YOLOE model '{model_variant}' ({weights_ref}): {exc}"
        ) from exc


def get_cached_yoloe_model(
    model_variant: str = "yoloe-2026-n",
    *,
    weights_dir: str | Path | None = None,
    device: str | None = None,
) -> Any:
    """Thread-safe cached wrapper around ``initialize_yoloe_model`` for REST API reuse."""
    weights_ref = resolve_weights_path(model_variant, weights_dir=weights_dir)
    cache_key = (weights_ref, device)
    with _CACHE_LOCK:
        if cache_key not in _MODEL_CACHE:
            _MODEL_CACHE[cache_key] = initialize_yoloe_model(
                model_variant,
                weights_dir=weights_dir,
                device=device,
            )
        return _MODEL_CACHE[cache_key]


def normalize_target_classes(target_classes: Sequence[str]) -> list[str]:
    """Normalize and deduplicate class names coming from the UI feed."""
    normalized: list[str] = []
    seen: set[str] = set()
    for raw in target_classes:
        cleaned = raw.strip().lower()
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            normalized.append(cleaned)
    if not normalized:
        raise InvalidClassFilterError(
            "At least one target vehicle class (e.g. 'car', 'truck', 'bus') must be selected."
        )
    return normalized


def filter_model_classes(
    model: Any,
    target_classes: Sequence[str],
) -> list[str]:
    """Configure YOLOE open-vocabulary prompts to detect only the selected UI classes.

    Calls ``model.set_classes(classes, model.get_text_pe(classes))`` when supported by the
    installed Ultralytics YOLOE version, falling back to ``model.set_classes(classes)``.
    Caches the last configured class list on the model instance to avoid recomputing
    CLIP text embeddings on repeated API requests with identical classes.
    """
    classes = normalize_target_classes(target_classes)

    if getattr(model, "_its_configured_classes", None) == classes:
        return classes

    set_classes_fn = getattr(model, "set_classes", None)
    if callable(set_classes_fn):
        get_text_pe_fn = getattr(model, "get_text_pe", None)
        sig = inspect.signature(set_classes_fn)
        accepts_embeddings = len(sig.parameters) >= 2 and callable(get_text_pe_fn)

        if accepts_embeddings:
            text_pe = get_text_pe_fn(classes)
            set_classes_fn(classes, text_pe)
        else:
            set_classes_fn(classes)

    try:
        setattr(model, "_its_configured_classes", list(classes))
    except Exception:
        pass

    return classes


def filter_detections_by_classes(
    detections: Sequence[dict[str, Any]],
    target_classes: Sequence[str],
) -> list[dict[str, Any]]:
    """Filter raw detection records so only classes in ``target_classes`` remain."""
    allowed = set(normalize_target_classes(target_classes))
    return [
        det
        for det in detections
        if str(det.get("class_name", "")).strip().lower() in allowed
    ]


def export_yoloe_onnx(
    model_variant: str = "yoloe-2026-n",
    *,
    target_classes: Sequence[str] = (
        "car",
        "truck",
        "bus",
        "motorcycle",
        "bicycle",
        "pedestrian",
    ),
    imgsz: int = 960,
    output_dir: str | Path = "models",
    model: Any | None = None,
) -> Path:
    """Export YOLOE Nano with baked-in vehicle classes to ONNX for browser inference."""
    active_model = model or initialize_yoloe_model(model_variant)
    filter_model_classes(active_model, target_classes)
    exported_path = Path(
        active_model.export(format="onnx", imgsz=imgsz, simplify=False, opset=17)
    )
    target_dir = Path(output_dir)
    target_dir.mkdir(parents=True, exist_ok=True)
    dest_path = target_dir / exported_path.name
    if exported_path.resolve() != dest_path.resolve():
        exported_path.replace(dest_path)
    return dest_path
