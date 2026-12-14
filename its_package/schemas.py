"""Pydantic v2 data contracts shared by standalone Python functions and the REST API."""

from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

VehicleClass = Literal[
    "car",
    "truck",
    "bus",
    "motorcycle",
    "bicycle",
    "pedestrian",
]

YoloeModelVariant = Literal["yoloe-2026-n", "yoloe-2026-s"]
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
    type: Literal["upload", "youtube"]
    label: str
    url: str | None = None
    youtube_id: str | None = None
    file_name: str | None = None


class TrafficCountConfig(CamelModel):
    model_variant: YoloeModelVariant = "yoloe-2026-s"
    confidence_threshold: float = Field(default=0.45, ge=0.05, le=0.99)
    iou_threshold: float = Field(default=0.50, ge=0.05, le=0.99)
    frame_stride: Literal[1, 2, 5] = 1
    target_classes: list[VehicleClass] = Field(
        default_factory=lambda: ["car", "truck", "bus", "motorcycle"]
    )
    rois: list[RoiRegion] = Field(default_factory=list)


class TrafficCountRequest(CamelModel):
    source: VideoSourcePayload
    config: TrafficCountConfig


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
    tool_id: Literal["traffic-count"] = "traffic-count"
    tool_name: str = "Traffic Count"
    created_at: str
    source_label: str
    source_type: Literal["upload", "youtube"]
    execution_mode: Literal["rest-api", "standalone"] = "rest-api"
    model_name: str
    processing_duration_sec: float
    avg_fps: float
    total_vehicles: int
    peak_flow_per_min: int
    class_breakdown: list[ClassCountBreakdown]
    roi_breakdown: list[RoiCountBreakdown]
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
