"""FastAPI REST API wrapper over the standalone its_package CV pipelines."""

from __future__ import annotations

import json
import os
import platform
import shutil
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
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
from its_package.schemas import (
    ApiErrorResponse,
    CamelModel,
    HealthResponse,
    TrafficCountConfig,
    TrafficCountRequest,
    YoloeModelVariant,
)


class ModelInitRequest(CamelModel):
    model_variant: YoloeModelVariant = "yoloe-2026-s"
    target_classes: list[str] | None = None


def create_app(
    *,
    model_getter: Callable[[str], Any] | None = None,
    max_frames: int | None = None,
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
    )

    resolve_model = model_getter or (lambda variant: get_cached_yoloe_model(variant))
    env_max_frames = os.getenv("ITS_MAX_VIDEO_FRAMES")
    effective_max_frames = (
        max_frames
        if max_frames is not None
        else (int(env_max_frames) if env_max_frames else None)
    )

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

    @app.post("/api/v1/pipelines/traffic-count")
    def run_traffic_count_json(req: TrafficCountRequest) -> JSONResponse:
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
        )
        assert report is not None
        return JSONResponse(content=report.model_dump(by_alias=True))

    @app.post("/api/v1/pipelines/traffic-count/upload")
    async def run_traffic_count_upload(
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
            )
            assert report is not None
            return JSONResponse(content=report.model_dump(by_alias=True))
        finally:
            await file.close()
            if tmp_path is not None and tmp_path.exists():
                tmp_path.unlink(missing_ok=True)

    return app


app = create_app()
