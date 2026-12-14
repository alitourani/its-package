"""ROI validation and polygon geometry helpers."""

from collections.abc import Sequence

from its_package.exceptions import RoiRequiredError
from its_package.schemas import Point2D, RoiRegion


def get_valid_enabled_rois(rois: Sequence[RoiRegion] | None) -> list[RoiRegion]:
    """Return enabled polygon ROIs that contain at least 3 vertices."""
    if not rois:
        return []
    return [roi for roi in rois if roi.enabled and len(roi.points) >= 3]


def validate_rois(
    rois: Sequence[RoiRegion] | None,
    *,
    raise_on_missing: bool = True,
) -> list[RoiRegion] | None:
    """Validate that at least one enabled polygon ROI is defined.

    Args:
        rois: Candidate ROI regions from the UI or standalone caller.
        raise_on_missing: When True (default), raises RoiRequiredError if no valid ROI exists.
            When False, returns None so callers can handle missing ROIs as null.

    Returns:
        List of valid enabled RoiRegion objects, or None when raise_on_missing=False
        and no valid ROI is present.
    """
    valid = get_valid_enabled_rois(rois)
    if not valid:
        if raise_on_missing:
            raise RoiRequiredError(
                "No enabled polygon Region of Interest (ROI) is defined. "
                "Please draw at least one polygon ROI on the video before counting vehicles."
            )
        return None
    return valid


def scale_polygon_to_frame(
    points: Sequence[Point2D],
    frame_width: int,
    frame_height: int,
) -> list[tuple[float, float]]:
    """Convert normalized [0, 1] ROI coordinates into pixel coordinates for a video frame."""
    return [(pt.x * frame_width, pt.y * frame_height) for pt in points]


def point_in_polygon(
    x: float,
    y: float,
    polygon: Sequence[tuple[float, float]],
) -> bool:
    """Ray-casting point-in-polygon test in pixel or normalized coordinate space."""
    n = len(polygon)
    if n < 3:
        return False

    inside = False
    px1, py1 = polygon[0]
    for i in range(1, n + 1):
        px2, py2 = polygon[i % n]
        if y > min(py1, py2):
            if y <= max(py1, py2):
                if x <= max(px1, px2):
                    if py1 != py2:
                        x_inters = (y - py1) * (px2 - px1) / (py2 - py1) + px1
                    else:
                        x_inters = px1
                    if px1 == px2 or x <= x_inters:
                        inside = not inside
        px1, py1 = px2, py2
    return inside
