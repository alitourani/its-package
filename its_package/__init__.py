"""Modular Vision-Based Intelligent Transportation System (its_package)."""

from its_package.exceptions import (
    InvalidClassFilterError,
    ITSPackageError,
    ModelInitializationError,
    RoiRequiredError,
    VideoSourceError,
)
from its_package.geometry import validate_rois
from its_package.models import (
    MODEL_WEIGHTS_MAP,
    filter_detections_by_classes,
    filter_model_classes,
    initialize_yoloe_model,
)
from its_package.pipelines import (
    analyze_traffic_and_track_in_roi,
    count_vehicles_in_roi,
    detect_license_plate_in_vehicle,
    detect_license_plates_in_roi,
    track_vehicles_in_roi,
)

__all__ = [
    "MODEL_WEIGHTS_MAP",
    "ITSPackageError",
    "InvalidClassFilterError",
    "ModelInitializationError",
    "RoiRequiredError",
    "VideoSourceError",
    "analyze_traffic_and_track_in_roi",
    "count_vehicles_in_roi",
    "detect_license_plate_in_vehicle",
    "detect_license_plates_in_roi",
    "filter_detections_by_classes",
    "filter_model_classes",
    "initialize_yoloe_model",
    "track_vehicles_in_roi",
    "validate_rois",
]
