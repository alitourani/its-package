"""FastAPI REST API wrapper over the standalone its_package CV pipelines."""

from __future__ import annotations

import json
import os
import platform
import re
import shutil
import tempfile
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import ValidationError

from its_package.exceptions import (
    InvalidClassFilterError,
    ModelInitializationError,
    RoiRequiredError,
    VideoSourceError,
)
from its_package.geometry.roi import validate_rois
from its_package.models.yoloe import (
    filter_model_classes,
    get_cached_yoloe_model,
    resolve_weights_path,
)
from its_package.pipelines.traffic_count import count_vehicles_in_roi
from its_package.pipelines.vehicle_tracking import track_vehicles_in_roi
from its_package.schemas import (
    ApiErrorResponse,
    CamelModel,
    HealthResponse,
    TrafficCountConfig,
    TrafficCountRequest,
    VehicleTrackingConfig,
    VehicleTrackingRequest,
    YoloeModelVariant,
)

_SAFE_ID_RE = re.compile(r"^[A-Za-z0-9_-]+$")


class ModelInitRequest(CamelModel):
    model_variant: YoloeModelVariant = "yoloe-2026-n"
    target_classes: list[str] | None = None


def create_app(
    *,
    model_getter: Callable[[str], Any] | None = None,
    max_frames: int | None = None,
    output_dir: str | Path | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application."""
    app = FastAPI(
        title="ITS Vision Suite API",
        version="0.1.0",
        description="REST API for modular YOLOE 2026 Intelligent Transportation System pipelines.",
    )

    cors_origins_env = os.getenv("ITS_CORS_ORIGINS", "*")
    allow_origins = (
        ["*"]
        if cors_origins_env.strip() == "*"
        else [o.strip() for o in cors_origins_env.split(",") if o.strip()]
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=allow_origins,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
        allow_private_network=True,
    )

    resolve_model = model_getter or (lambda variant: get_cached_yoloe_model(variant))
    env_max_frames = os.getenv("ITS_MAX_VIDEO_FRAMES")
    effective_max_frames = (
        max_frames
        if max_frames is not None
        else (int(env_max_frames) if env_max_frames else None)
    )
    outputs_root = (
        Path(output_dir)
        if output_dir is not None
        else Path(tempfile.gettempdir()) / "its_package_outputs"
    )
    outputs_root.mkdir(parents=True, exist_ok=True)

    @app.exception_handler(RoiRequiredError)
    async def handle_roi_required(_request: Any, exc: RoiRequiredError) -> JSONResponse:
        payload = ApiErrorResponse(error=exc.code, detail=str(exc), result=None)
        return JSONResponse(status_code=400, content=payload.model_dump(by_alias=True))

    @app.exception_handler(InvalidClassFilterError)
    async def handle_invalid_classes(
        _request: Any, exc: InvalidClassFilterError
    ) -> JSONResponse:
        payload = ApiErrorResponse(error=exc.code, detail=str(exc), result=None)
        return JSONResponse(status_code=400, content=payload.model_dump(by_alias=True))

    @app.exception_handler(VideoSourceError)
    async def handle_video_error(_request: Any, exc: VideoSourceError) -> JSONResponse:
        payload = ApiErrorResponse(error=exc.code, detail=str(exc), result=None)
        return JSONResponse(status_code=400, content=payload.model_dump(by_alias=True))

    @app.exception_handler(ModelInitializationError)
    async def handle_model_error(
        _request: Any, exc: ModelInitializationError
    ) -> JSONResponse:
        payload = ApiErrorResponse(error=exc.code, detail=str(exc), result=None)
        return JSONResponse(status_code=500, content=payload.model_dump(by_alias=True))

    @app.get("/api/v1/health", response_model=HealthResponse)
    def health_check() -> JSONResponse:
        data = HealthResponse(python_version=platform.python_version())
        return JSONResponse(content=data.model_dump(by_alias=True))

    @app.post("/api/v1/models/initialize")
    def initialize_model_endpoint(req: ModelInitRequest) -> JSONResponse:
        model = resolve_model(req.model_variant)
        active_classes: list[str] = []
        if req.target_classes:
            active_classes = filter_model_classes(model, req.target_classes)
        return JSONResponse(
            content={
                "status": "initialized",
                "modelVariant": req.model_variant,
                "weights": resolve_weights_path(req.model_variant),
                "activeClasses": active_classes,
            }
        )

    @app.get("/api/v1/outputs/{report_id}/video")
    def get_processed_video(report_id: str) -> FileResponse:
        if not _SAFE_ID_RE.match(report_id):
            raise HTTPException(status_code=400, detail="Invalid report ID.")
        video_path = outputs_root / f"{report_id}.mp4"
        if not video_path.exists():
            raise HTTPException(status_code=404, detail="Processed video not found.")
        return FileResponse(
            path=video_path,
            media_type="video/mp4",
            filename=f"processed-{report_id}.mp4",
        )

    @app.post("/api/v1/pipelines/traffic-count")
    def run_traffic_count_json(req: TrafficCountRequest, request: Request) -> JSONResponse:
        validate_rois(req.config.rois, raise_on_missing=True)

        source_ref = (
            (req.source.file_name if req.source.type == "preset" else req.source.url)
            or req.source.url
            or req.source.file_name
            or ""
        )
        if not source_ref:
            raise VideoSourceError(
                "A video URL or file path is required. For browser-local files, "
                "use /api/v1/pipelines/traffic-count/upload."
            )

        report_id = f"rpt-{int(time.time() * 1000)}"
        out_path = outputs_root / f"{report_id}.mp4"

        model = resolve_model(req.config.model_variant)
        report = count_vehicles_in_roi(
            source_ref,
            req.config,
            source_label=req.source.label,
            source_type=req.source.type,
            execution_mode="rest-api",
            model=model,
            max_frames=effective_max_frames,
            raise_on_missing_roi=True,
            output_video_path=out_path,
            report_id=report_id,
        )
        assert report is not None
        if out_path.exists() and out_path.stat().st_size > 0:
            base = str(request.base_url).rstrip("/")
            report.processed_video_url = f"{base}/api/v1/outputs/{report_id}/video"
        return JSONResponse(content=report.model_dump(by_alias=True))

    @app.post("/api/v1/pipelines/traffic-count/upload")
    async def run_traffic_count_upload(
        request: Request,
        file: UploadFile = File(...),
        config_json: str = Form(...),
        source_label: str | None = Form(None),
    ) -> JSONResponse:
        try:
            config = TrafficCountConfig.model_validate(json.loads(config_json))
        except (json.JSONDecodeError, ValidationError) as exc:
            raise HTTPException(status_code=422, detail=f"Invalid config_json: {exc}") from exc

        validate_rois(config.rois, raise_on_missing=True)

        suffix = Path(file.filename or "upload.mp4").suffix or ".mp4"
        tmp_path: Path | None = None
        report_id = f"rpt-{int(time.time() * 1000)}"
        out_path = outputs_root / f"{report_id}.mp4"

        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                shutil.copyfileobj(file.file, tmp)
                tmp_path = Path(tmp.name)

            model = resolve_model(config.model_variant)
            report = count_vehicles_in_roi(
                tmp_path,
                config,
                source_label=source_label or file.filename or "Uploaded Video",
                source_type="upload",
                execution_mode="rest-api",
                model=model,
                max_frames=effective_max_frames,
                raise_on_missing_roi=True,
                output_video_path=out_path,
                report_id=report_id,
            )
            assert report is not None
            if out_path.exists() and out_path.stat().st_size > 0:
                base = str(request.base_url).rstrip("/")
                report.processed_video_url = f"{base}/api/v1/outputs/{report_id}/video"
            return JSONResponse(content=report.model_dump(by_alias=True))
        finally:
            await file.close()
            if tmp_path is not None and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

    @app.post("/api/v1/pipelines/vehicle-tracking")
    def run_vehicle_tracking_json(req: VehicleTrackingRequest, request: Request) -> JSONResponse:
        validate_rois(req.config.rois, raise_on_missing=True)

        source_ref = (
            (req.source.file_name if req.source.type == "preset" else req.source.url)
            or req.source.url
            or req.source.file_name
            or ""
        )
        if not source_ref:
            raise VideoSourceError(
                "A video URL or file path is required. For browser-local files, "
                "use /api/v1/pipelines/vehicle-tracking/upload."
            )

        report_id = f"rpt-{int(time.time() * 1000)}"
        out_path = outputs_root / f"{report_id}.mp4"

        model = resolve_model(req.config.model_variant)
        report = track_vehicles_in_roi(
            source_ref,
            req.config,
            source_label=req.source.label,
            source_type=req.source.type,
            execution_mode="rest-api",
            model=model,
            max_frames=effective_max_frames,
            raise_on_missing_roi=True,
            output_video_path=out_path,
            report_id=report_id,
        )
        assert report is not None
        if out_path.exists() and out_path.stat().st_size > 0:
            base = str(request.base_url).rstrip("/")
            report.processed_video_url = f"{base}/api/v1/outputs/{report_id}/video"
        return JSONResponse(content=report.model_dump(by_alias=True))

    @app.post("/api/v1/pipelines/vehicle-tracking/upload")
    async def run_vehicle_tracking_upload(
        request: Request,
        file: UploadFile = File(...),
        config_json: str = Form(...),
        source_label: str | None = Form(None),
    ) -> JSONResponse:
        try:
            config = VehicleTrackingConfig.model_validate(json.loads(config_json))
        except (json.JSONDecodeError, ValidationError) as exc:
            raise HTTPException(status_code=422, detail=f"Invalid config_json: {exc}") from exc

        validate_rois(config.rois, raise_on_missing=True)

        suffix = Path(file.filename or "upload.mp4").suffix or ".mp4"
        tmp_path: Path | None = None
        report_id = f"rpt-{int(time.time() * 1000)}"
        out_path = outputs_root / f"{report_id}.mp4"

        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                shutil.copyfileobj(file.file, tmp)
                tmp_path = Path(tmp.name)

            model = resolve_model(config.model_variant)
            report = track_vehicles_in_roi(
                tmp_path,
                config,
                source_label=source_label or file.filename or "Uploaded Video",
                source_type="upload",
                execution_mode="rest-api",
                model=model,
                max_frames=effective_max_frames,
                raise_on_missing_roi=True,
                output_video_path=out_path,
                report_id=report_id,
            )
            assert report is not None
            if out_path.exists() and out_path.stat().st_size > 0:
                base = str(request.base_url).rstrip("/")
                report.processed_video_url = f"{base}/api/v1/outputs/{report_id}/video"
            return JSONResponse(content=report.model_dump(by_alias=True))
        finally:
            await file.close()
            if tmp_path is not None and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

    return app


app = create_app()
