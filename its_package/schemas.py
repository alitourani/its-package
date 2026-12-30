"""Pydantic v2 data contracts shared by standalone Python functions and the REST API."""

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

VehicleClass = Literal[
    "car",
    "truck",
    "bus",
    "pedestrian",
]

YoloeModelVariant = Literal["yoloe-2026-n"]
RoiDirection = Literal["inbound", "outbound", "bidirectional"]


class CamelModel(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="ignore",
    )


class Point2D(CamelModel):
    x: float = Field(..., ge=0.0, le=1.0)
    y: float = Field(..., ge=0.0, le=1.0)


class RoiRegion(CamelModel):
    id: str
    name: str
    kind: Literal["polygon"] = "polygon"
    points: list[Point2D]
    direction: RoiDirection = "bidirectional"
    color: str = "#65a30d"
    enabled: bool = True


class VideoSourcePayload(CamelModel):
    type: Literal["upload", "mp4-link", "preset"]
    label: str
    url: str | None = None
    file_name: str | None = None


class TrafficCountConfig(CamelModel):
    model_variant: YoloeModelVariant = "yoloe-2026-n"
    confidence_threshold: float = Field(default=0.25, ge=0.05, le=0.99)
    iou_threshold: float = Field(default=0.50, ge=0.05, le=0.99)
    frame_stride: Literal[1, 2, 5] = 1
    target_classes: list[VehicleClass] = Field(
        default_factory=lambda: ["car", "truck", "bus", "pedestrian"]
    )
    rois: list[RoiRegion] = Field(default_factory=list)


class TrafficCountRequest(CamelModel):
    source: VideoSourcePayload
    config: TrafficCountConfig


class VehicleTrackingConfig(CamelModel):
    model_variant: YoloeModelVariant = "yoloe-2026-n"
    confidence_threshold: float = Field(default=0.25, ge=0.05, le=0.99)
    iou_threshold: float = Field(default=0.50, ge=0.05, le=0.99)
    frame_stride: Literal[1, 2, 5] = 1
    target_classes: list[VehicleClass] = Field(
        default_factory=lambda: ["car", "truck", "bus", "pedestrian"]
    )
    rois: list[RoiRegion] = Field(default_factory=list)
    max_age_frames: int = Field(default=15, ge=1, le=180)
    trail_length: int = Field(default=30, ge=2, le=200)
    draw_trajectories: bool = True
    mask_alpha: float = Field(default=0.45, ge=0.1, le=0.9)


class TrafficAnalysisConfig(VehicleTrackingConfig):
    """Configuration for the merged Vehicle Tracking and Traffic Analysis tool."""


class TrafficAnalysisRequest(CamelModel):
    source: VideoSourcePayload
    config: TrafficAnalysisConfig


class VehicleTrackingRequest(CamelModel):
    source: VideoSourcePayload
    config: VehicleTrackingConfig


class LicensePlateConfig(CamelModel):
    model_variant: YoloeModelVariant = "yoloe-2026-n"
    confidence_threshold: float = Field(default=0.25, ge=0.05, le=0.99)
    iou_threshold: float = Field(default=0.50, ge=0.05, le=0.99)
    frame_stride: Literal[1, 2, 5] = 1
    target_classes: list[VehicleClass] = Field(
        default_factory=lambda: ["car", "truck", "bus"]
    )
    rois: list[RoiRegion] = Field(default_factory=list)
    min_aspect_ratio: float = Field(default=1.6, ge=1.0, le=5.0)
    max_aspect_ratio: float = Field(default=5.5, ge=2.0, le=10.0)
    min_contrast: float = Field(default=35.0, ge=5.0, le=150.0)
    min_plate_width_px: int = Field(default=16, ge=8, le=120)


class LicensePlateRequest(CamelModel):
    source: VideoSourcePayload
    config: LicensePlateConfig


class LicensePlateDetection(CamelModel):
    id: str
    track_id: int
    vehicle_class: VehicleClass
    roi_name: str
    video_time_sec: float
    detected_at: str
    contrast_score: float
    plate_image_data_url: str


class TrackSummary(CamelModel):
    track_id: int
    vehicle_class: VehicleClass
    roi_name: str
    frames_tracked: int
    avg_confidence: float


class ClassCountBreakdown(CamelModel):
    vehicle_class: VehicleClass
    inbound: int = 0
    outbound: int = 0
    total: int = 0
    avg_confidence: float = 0.0


class RoiCountBreakdown(CamelModel):
    roi_id: str
    roi_name: str
    kind: Literal["polygon"] = "polygon"
    inbound: int = 0
    outbound: int = 0
    total: int = 0


class ToolReport(CamelModel):
    id: str
    tool_id: Literal["traffic-count", "vehicle-tracking", "traffic-analysis", "license-plate"] = "traffic-count"
    tool_name: str = "Traffic Count"
    created_at: str
    source_label: str
    source_type: Literal["upload", "mp4-link", "preset"]
    execution_mode: Literal["rest-api", "standalone"] = "rest-api"
    model_name: str
    processed_video_url: str | None = None
    avg_frame_time_ms: float = 0.0
    class_breakdown: list[ClassCountBreakdown]
    roi_breakdown: list[RoiCountBreakdown]
    track_summaries: list[TrackSummary] = Field(default_factory=list)
    license_plates: list[LicensePlateDetection] = Field(default_factory=list)
    notes: str | None = None


class HealthResponse(CamelModel):
    status: Literal["ok"] = "ok"
    engine: str = "YOLOE-2026"
    version: str = "0.1.0"
    python_version: str


class ApiErrorResponse(CamelModel):
    error: str
    detail: str
    result: None = None
