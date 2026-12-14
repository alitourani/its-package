"""Custom domain exceptions for standalone ITS pipelines and API error mapping."""


class ITSPackageError(Exception):
    """Base exception for all its_package domain errors."""


class RoiRequiredError(ITSPackageError, ValueError):
    """Raised when a vehicle counting pipeline runs without any enabled polygon ROI."""

    code = "ROI_REQUIRED"


class ModelInitializationError(ITSPackageError, RuntimeError):
    """Raised when YOLOE weights cannot be downloaded, resolved, or initialized."""

    code = "MODEL_INIT_ERROR"


class InvalidClassFilterError(ITSPackageError, ValueError):
    """Raised when target vehicle classes from the UI or caller are empty or invalid."""

    code = "INVALID_CLASS_FILTER"


class VideoSourceError(ITSPackageError, RuntimeError):
    """Raised when a local video file or YouTube URL cannot be opened or decoded."""

    code = "VIDEO_SOURCE_ERROR"
